/* Sauvegarde automatique : instantané pris, purge au-delà de la rétention,
 * et absence de plantage sans configuration Airtable. */
import { test, assert, assertEqual, resumer } from './helpers.mjs';
import { installer, base } from './airtable-simule.mjs';

process.env.AIRTABLE_TOKEN = 'pat-test';
process.env.AIRTABLE_BASE_ID = 'appTEST';
installer();
base.Clients.push({ id: 'recC1', fields: { Nom: 'Nexity' } });
base.Utilisateurs.push({ id: 'recU1', fields: { Identifiant: 'julie.lefevre' } });
base.Dossiers.push({ id: 'recD1', fields: { Référence: 'FC-01-2611-AAAA' } });

const stockage = await import('../netlify/functions/lib/stockage.js');
const m = stockage.magasinMemoire();
stockage.definirStockageTest('sauvegardes', m);

const { executerSauvegarde } = await import('../netlify/functions/sauvegarde.js');

await test('Un instantané est pris avec le bon décompte de lignes', async () => {
  const r = await executerSauvegarde(new Date('2026-11-14T03:00:00Z'));
  assert(r.ok, JSON.stringify(r));
  assertEqual(r.compte, { clients: 1, utilisateurs: 1, dossiers: 1 });
  const lu = await m.getJSON('sauvegarde-2026-11-14.json');
  assertEqual(lu.compte, { clients: 1, utilisateurs: 1, dossiers: 1 });
});

await test('Au-delà de 30 instantanés, les plus anciens sont purgés', async () => {
  const depart = new Date('2026-01-01T03:00:00Z').getTime();
  for (let i = 0; i < 35; i++) {
    await executerSauvegarde(new Date(depart + i * 86400000));
  }
  const { blobs } = await m.list();
  const cles = blobs.map((b) => b.key).filter((k) => k.startsWith('sauvegarde-'));
  assert(cles.length <= 30, `${cles.length} instantanés conservés, attendu ≤ 30`);
});

await test("Sans Airtable configuré, retour explicite plutôt qu'une exception", async () => {
  delete process.env.AIRTABLE_TOKEN;
  const r = await executerSauvegarde();
  assertEqual(r, { ok: false, raison: 'configuration' });
  process.env.AIRTABLE_TOKEN = 'pat-test';
});

resumer();
