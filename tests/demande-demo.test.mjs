/* Formulaire de contact public : SIREN facultatif mais contrôlé, repris dans le mail interne. */
import { test, assertEqual, assert, resumer } from './helpers.mjs';
import { installer } from './airtable-simule.mjs';

process.env.AIRTABLE_TOKEN = 'pat-test';
process.env.AIRTABLE_BASE_ID = 'appTEST';
process.env.MAIL_MODE = 'journal';
process.env.FORMALYS_EMAIL_NOTIF = 'equipe@formalys.test';
installer();
globalThis.__mailsEnvoyes = [];
const demande = (await import('../netlify/functions/demande-demo.js')).default;
const envoyer = (corps) => demande(new Request('https://portail.test/api/demande-demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }));

await test('Sans SIREN : la demande est acceptée (champ facultatif)', async () => {
  assertEqual((await envoyer({ nom: 'Léa Martin', email: 'lea@example.fr', besoin: 'Devenir partenaire (expert-comptable / notaire)' })).status, 200);
});
await test('SIREN invalide refusé ; SIREN valide repris dans le mail interne', async () => {
  assertEqual((await envoyer({ nom: 'Léa', email: 'lea@example.fr', siren: '123456789' })).status, 400, 'clé de contrôle fausse');
  globalThis.__mailsEnvoyes = [];
  assertEqual((await envoyer({ nom: 'Léa', email: 'lea@example.fr', siren: '444 346 795', societe: 'Nexity' })).status, 200);
  const m = globalThis.__mailsEnvoyes.find((x) => /444346795/.test(x.text || x.html || ''));
  assert(m, 'le SIREN figure dans le mail envoyé à l\'équipe');
});
resumer();
