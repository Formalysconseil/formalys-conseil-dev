/* Journal des accès (traçabilité RGPD) : les événements sensibles sont
 * consignés (connexion, échec, RGPD, actions admin, téléchargement),
 * plafonnés à 500 entrées, et consultables par l'équipe FORMALYS uniquement. */
import { test, assertEqual, assert, resumer } from './helpers.mjs';
import { installer, base } from './airtable-simule.mjs';

process.env.AIRTABLE_TOKEN = 'pat-test';
process.env.AIRTABLE_BASE_ID = 'appTEST';
process.env.SESSION_SECRET = 'secret-de-test-suffisamment-long-0123456789';
process.env.ADMIN_IDENTIFIANT = 'admin';
process.env.ADMIN_PASSWORD = 'MotDePasseAdmin!2026';
process.env.MAIL_MODE = 'journal';
installer();
globalThis.__mailsEnvoyes = [];
const stockage = await import('../netlify/functions/lib/stockage.js');
stockage.definirStockageTest(stockage.magasinMemoire());
stockage.definirStockageTest('connexion-throttle', stockage.magasinMemoire());
stockage.definirStockageTest('assistant-quota', stockage.magasinMemoire());
stockage.definirStockageTest('journal-acces', stockage.magasinMemoire());

const { journaliser, lireJournal } = await import('../netlify/functions/lib/journal.js');
const compte = (await import('../netlify/functions/compte.js')).default;
const journalFn = (await import('../netlify/functions/journal-acces.js')).default;
const { hacherMotDePasse } = await import('../netlify/lib/session.js');

base.Clients.push({ id: 'recCLI0000000001', fields: { Nom: 'Nexity', Actif: true } });
base.Utilisateurs.push({ id: 'recUSR0000000001', fields: {
  'Prénom': 'Julie', Nom: 'Lefèvre', Identifiant: 'julie.lefevre', Email: 'julie.lefevre@nexity.fr',
  'Client ID': 'recCLI0000000001', Client: 'Nexity', 'Rôle': 'salarie', Actif: true,
  'Mot de passe (hash)': await hacherMotDePasse('MotDePasseJulie!2026')
} });

const H = 'https://portail.formalys.test';
function req(chemin, { methode = 'GET', corps, cookie } = {}) {
  return new Request(H + chemin, {
    method: methode,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: corps ? JSON.stringify(corps) : undefined
  });
}
async function appel(fn, chemin, opts) {
  const r = await fn(req(chemin, opts));
  return { statut: r.status, corps: await r.json(), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}

await test('Une connexion réussie est journalisée', async () => {
  const r = await appel(compte, '/api/connexion', { methode: 'POST', corps: { identifiant: 'julie.lefevre', motDePasse: 'MotDePasseJulie!2026' } });
  assertEqual(r.statut, 200);
  const entrees = await lireJournal();
  assertEqual(entrees[0].evenement, 'connexion');
  assertEqual(entrees[0].cible, 'recUSR0000000001');
});

await test('Un échec de connexion est journalisé', async () => {
  await appel(compte, '/api/connexion', { methode: 'POST', corps: { identifiant: 'julie.lefevre', motDePasse: 'faux' } });
  const entrees = await lireJournal();
  assertEqual(entrees[0].evenement, 'connexion-echec');
  assertEqual(entrees[0].cible, 'julie.lefevre');
});

await test('La liste est plafonnée à 500 entrées', async () => {
  for (let i = 0; i < 505; i++) await journaliser('test', { cible: 'x' + i });
  const toutes = await lireJournal({ limite: 999 });
  assertEqual(toutes.length, 500);
  assertEqual(toutes[0].cible, 'x504'); // la plus récente en tête
});

await test('Route /api/journal-acces : refusée sans session admin', async () => {
  const r = await appel(journalFn, '/api/journal-acces');
  assertEqual(r.statut, 401);
});

await test('Route /api/journal-acces : accessible à FORMALYS', async () => {
  const admin = await appel(compte, '/api/connexion', { methode: 'POST', corps: { identifiant: 'admin', motDePasse: process.env.ADMIN_PASSWORD } });
  const r = await appel(journalFn, '/api/journal-acces?limite=5', { cookie: admin.cookie });
  assertEqual(r.statut, 200);
  assertEqual(r.corps.entrees.length, 5);
});

await test('Une panne de journalisation ne bloque jamais l’action en cours', async () => {
  const mAvant = stockage.magasinMemoire;
  stockage.definirStockageTest('journal-acces', { getJSON: async () => { throw new Error('panne'); }, setJSON: async () => { throw new Error('panne'); } });
  const r = await appel(compte, '/api/connexion', { methode: 'POST', corps: { identifiant: 'julie.lefevre', motDePasse: 'MotDePasseJulie!2026' } });
  assertEqual(r.statut, 200, 'la connexion réussit malgré la panne du journal');
  stockage.definirStockageTest('journal-acces', stockage.magasinMemoire());
});

await test('Panne de lecture du journal : liste vide plutôt qu\'une erreur 502', async () => {
  stockage.definirStockageTest('journal-acces', { getJSON: async () => { throw new Error('panne lecture'); }, setJSON: async () => { throw new Error('panne'); } });
  const admin = await appel(compte, '/api/connexion', { methode: 'POST', corps: { identifiant: 'admin', motDePasse: process.env.ADMIN_PASSWORD } });
  const r = await appel(journalFn, '/api/journal-acces', { cookie: admin.cookie });
  assertEqual(r.statut, 200);
  assertEqual(r.corps.entrees.length, 0);
  stockage.definirStockageTest('journal-acces', stockage.magasinMemoire());
});

resumer();
