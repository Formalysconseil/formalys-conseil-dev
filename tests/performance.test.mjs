/* Garde-fou de performance sur la liste des dossiers côté FORMALYS : même
 * sans filtre, la réponse ne doit jamais charger un nombre illimité de
 * dossiers (voir dossiers.js : PLAFOND_DOSSIERS). */
import { test, assertEqual, assert, resumer } from './helpers.mjs';
import { installer, base } from './airtable-simule.mjs';

process.env.AIRTABLE_TOKEN = 'pat-test';
process.env.AIRTABLE_BASE_ID = 'appTEST';
process.env.SESSION_SECRET = 'secret-de-test-suffisamment-long-0123456789';
process.env.ADMIN_IDENTIFIANT = 'admin';
process.env.ADMIN_PASSWORD = 'MotDePasseAdmin!2026';
process.env.MAIL_MODE = 'journal';
process.env.FORMALYS_EMAIL_NOTIF = 'dossiers@formalys.test';
process.env.SITE_URL = 'https://portail.formalys.test';
installer();
const stockage = await import('../netlify/functions/lib/stockage.js');
stockage.definirStockageTest(stockage.magasinMemoire());
stockage.definirStockageTest('connexion-throttle', stockage.magasinMemoire());
stockage.definirStockageTest('assistant-quota', stockage.magasinMemoire());

const compte = (await import('../netlify/functions/compte.js')).default;
const dossiers = (await import('../netlify/functions/dossiers.js')).default;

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

let cAdmin;
await test('Connexion admin', async () => {
  const r = await appel(compte, '/api/connexion', { methode: 'POST', corps: { identifiant: 'admin', motDePasse: process.env.ADMIN_PASSWORD } });
  assertEqual(r.statut, 200);
  cAdmin = r.cookie;
});

function dossierMinimal(i) {
  return { id: 'recDOS' + i, createdTime: new Date().toISOString(), fields: { 'Référence': 'FC-TEST-' + i, 'Dénomination': 'Société ' + i, 'Statut': 'Dossier reçu' } };
}

await test('Sous le plafond : la liste complète est renvoyée, sans avertissement', async () => {
  base.Dossiers.length = 0;
  for (let i = 0; i < 50; i++) base.Dossiers.push(dossierMinimal(i));
  const r = await appel(dossiers, '/api/dossiers', { cookie: cAdmin });
  assertEqual(r.statut, 200);
  assertEqual(r.corps.dossiers.length, 50);
  assert(!r.corps.limite, 'pas de drapeau "limite" sous le plafond');
});

await test('Au-delà du plafond (3000) : la liste est bornée et le drapeau "limite" est posé', async () => {
  base.Dossiers.length = 0;
  for (let i = 0; i < 3005; i++) base.Dossiers.push(dossierMinimal(i));
  const r = await appel(dossiers, '/api/dossiers', { cookie: cAdmin });
  assertEqual(r.statut, 200);
  assertEqual(r.corps.dossiers.length, 3000);
  assertEqual(r.corps.limite, true);
});

await test('Alerte de volume : aucune sous 500, « attention » dès 500, « critique » dès 1500', async () => {
  const lire = async (n) => { base.Dossiers.length = 0; for (let i = 0; i < n; i++) base.Dossiers.push(dossierMinimal(i)); return (await appel(dossiers, '/api/dossiers', { cookie: cAdmin })).corps; };
  assert(!(await lire(499)).alerte, 'pas d\'alerte à 499');
  const a = await lire(500); assertEqual(a.alerte, 'attention'); assertEqual(a.volume, 500);
  assertEqual((await lire(1500)).alerte, 'critique');
});

resumer();
