/* Demande de provision automatique : instructions de virement dans le mail de dépôt,
   relances à J+3 et J+7, arrêt dès réception. */
import { test, assertEqual, assert, resumer } from './helpers.mjs';
import { installer, base } from './airtable-simule.mjs';
process.env.AIRTABLE_TOKEN = 'pat-test'; process.env.AIRTABLE_BASE_ID = 'appTEST';
process.env.SESSION_SECRET = 'secret-de-test-suffisamment-long-0123456789';
process.env.MAIL_MODE = 'journal'; process.env.FORMALYS_EMAIL_NOTIF = 'dossiers@formalys.test';
process.env.SITE_URL = 'https://portail.formalys.test';
process.env.FORMALYS_IBAN = 'FR76 1234 5678 9012 3456 7890 123'; process.env.FORMALYS_BIC = 'TESTFRPP';
process.env.FORMALYS_PROVISION = 'oui';
installer();
globalThis.__mailsEnvoyes = [];
const stockage = await import('../netlify/functions/lib/stockage.js');
stockage.definirStockageTest(stockage.magasinMemoire());
const { mailConfirmationDepot, mailRelanceProvision } = await import('../netlify/functions/lib/mails.js');
const { executerRelances } = await import('../netlify/functions/relances.js');

const d = { reference: 'FC-T-1', formalite: 'Modification du siège', denomination: 'Soc', deposantPrenom: 'Julie', deposantEmail: 'julie@client.test', honoraires: 150, provisionEstimee: 285, provisionRecueLe: '', pieces: [{ type: 'PV' }], deposeLe: '2026-11-20T10:00:00Z' };

await test('Mail de dépôt : provision, IBAN, BIC et référence', async () => {
  const m = mailConfirmationDepot(d);
  for (const x of ['285,00 €', 'FR76 1234 5678 9012 3456 7890 123', 'TESTFRPP', 'FC-T-1']) assert(m.text.includes(x) && m.html.includes(x), 'manque ' + x);
});
await test('Provision déjà reçue : aucun bloc de provision', async () => {
  const m = mailConfirmationDepot({ ...d, provisionRecueLe: '2026-11-21' });
  assert(!m.text.includes('PROVISION POUR FRAIS OFFICIELS'));
});
await test('Mail de relance de provision', async () => {
  const m = mailRelanceProvision(d, 2);
  assert(m.subject.startsWith('Rappel') && m.text.includes('FR76') && m.html.includes('TESTFRPP'));
});
await test('Relances à J+3 puis J+7, deux au plus, et stop dès réception', async () => {
  const J = 86400000, t0 = Date.parse('2026-11-20T10:00:00Z');
  base.Dossiers.length = 0;
  base.Dossiers.push({ id: 'recP1', createdTime: '2026-11-20T10:00:00Z', fields: { 'Référence': 'FC-T-1', 'Dénomination': 'Soc', 'Statut': 'Dossier reçu', 'Formalité': 'Modification du siège', 'Code formalité': '03', 'Honoraires HT': 150, 'Déposé le': '2026-11-20T10:00:00Z', 'Provision demandée le': '2026-11-20T10:00:00Z', 'Email déposant': 'julie@client.test', 'Déposant': 'Julie Test' } });
  assertEqual((await executerRelances(t0 + 1 * J)).relancesProvision, 0, 'trop tôt');
  assertEqual((await executerRelances(t0 + 4 * J)).relancesProvision, 1, 'J+3');
  assertEqual((await executerRelances(t0 + 5 * J)).relancesProvision, 0, 'pas deux fois');
  assertEqual((await executerRelances(t0 + 8 * J)).relancesProvision, 1, 'J+7');
  assertEqual((await executerRelances(t0 + 30 * J)).relancesProvision, 0, 'deux au plus');
  base.Dossiers[0].fields['Relances provision'] = 0; base.Dossiers[0].fields['Provision reçue le'] = '2026-11-25';
  assertEqual((await executerRelances(t0 + 40 * J)).relancesProvision, 0, 'reçue : plus de relance');
});
resumer();
