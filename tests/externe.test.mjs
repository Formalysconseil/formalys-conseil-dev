/* Intégrations : API de lecture pour un système tiers (clé d'API fixe, pas
 * de session utilisateur). Désactivée par défaut, filtrable par société,
 * statut et date, jamais les pièces jointes ni les coordonnées du déposant. */
import { test, assertEqual, assert, resumer } from './helpers.mjs';
import { installer, base } from './airtable-simule.mjs';

process.env.AIRTABLE_TOKEN = 'pat-test';
process.env.AIRTABLE_BASE_ID = 'appTEST';
process.env.SESSION_SECRET = 'secret-de-test-suffisamment-long-0123456789';
installer();

base.Dossiers.push({ id: 'recDOS0000000001', fields: {
  'Référence': 'FC-IMM-2611-ABCD', 'Client ID': 'recCLI0000000001', 'Client': 'Nexity',
  'Dénomination': 'Nexity Immobilier', 'Statut': 'Dossier reçu', 'Créé le': '2026-11-01T10:00:00.000Z',
  'Mis à jour le': '2026-11-05T10:00:00.000Z', 'Déposant': 'Julie Lefèvre', 'Email déposant': 'julie.lefevre@nexity.fr'
} });
base.Dossiers.push({ id: 'recDOS0000000002', fields: {
  'Référence': 'FC-CHG-2611-WXYZ', 'Client ID': 'recCLI0000000002', 'Client': 'Autre société',
  'Dénomination': 'Autre société SAS', 'Statut': 'Dépôt en cours', 'Créé le': '2026-11-10T10:00:00.000Z'
} });

const H = 'https://portail.formalys.test';
async function appel(chemin, entetes) {
  const externe = (await import('../netlify/functions/externe.js?t=' + Date.now())).default;
  const r = await externe(new Request(H + chemin, { headers: entetes || {} }));
  return { statut: r.status, corps: await r.json() };
}

await test('Sans FORMALYS_API_EXTERNE_CLE, la route est désactivée (404)', async () => {
  delete process.env.FORMALYS_API_EXTERNE_CLE;
  const r = await appel('/api/externe/dossiers');
  assertEqual(r.statut, 404);
});

await test('Configurée, mais sans clé fournie : refusé', async () => {
  process.env.FORMALYS_API_EXTERNE_CLE = 'cle-secrete-de-test';
  const r = await appel('/api/externe/dossiers');
  assertEqual(r.statut, 401);
});

await test('Clé invalide : refusé', async () => {
  const r = await appel('/api/externe/dossiers', { 'X-Api-Key': 'mauvaise-cle' });
  assertEqual(r.statut, 401);
});

await test('Clé correcte : liste des dossiers, sans données personnelles du déposant', async () => {
  const r = await appel('/api/externe/dossiers', { 'X-Api-Key': 'cle-secrete-de-test' });
  assertEqual(r.statut, 200);
  assertEqual(r.corps.dossiers.length, 2);
  const d = r.corps.dossiers.find((x) => x.reference === 'FC-IMM-2611-ABCD');
  assert(d, 'dossier attendu présent');
  assertEqual(d.clientNom, 'Nexity');
  assert(!('deposantNom' in d), 'jamais le nom du déposant');
  assert(!('deposantEmail' in d), 'jamais l’e-mail du déposant');
  assert(!('pieces' in d), 'jamais les pièces jointes');
});

await test('Filtre par société (client)', async () => {
  const r = await appel('/api/externe/dossiers?client=recCLI0000000001', { 'X-Api-Key': 'cle-secrete-de-test' });
  assertEqual(r.corps.dossiers.length, 1);
  assertEqual(r.corps.dossiers[0].reference, 'FC-IMM-2611-ABCD');
});

await test('Filtre par date (depuis)', async () => {
  const r = await appel('/api/externe/dossiers?depuis=2026-11-08T00:00:00.000Z', { 'X-Api-Key': 'cle-secrete-de-test' });
  assertEqual(r.corps.dossiers.length, 1);
  assertEqual(r.corps.dossiers[0].reference, 'FC-CHG-2611-WXYZ');
});

await test('Route inconnue sous /api/externe : 404', async () => {
  const r = await appel('/api/externe/autre-chose', { 'X-Api-Key': 'cle-secrete-de-test' });
  assertEqual(r.statut, 404);
});

resumer();
