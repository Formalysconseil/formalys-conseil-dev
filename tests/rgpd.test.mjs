/* RGPD : export des données personnelles (portabilité) et demande
 * d'exercice d'un droit (envoi au DPO, sans suppression automatique). */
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
globalThis.__mailsEnvoyes = [];
const stockage = await import('../netlify/functions/lib/stockage.js');
stockage.definirStockageTest(stockage.magasinMemoire());
stockage.definirStockageTest('connexion-throttle', stockage.magasinMemoire());
stockage.definirStockageTest('assistant-quota', stockage.magasinMemoire());

const compte = (await import('../netlify/functions/compte.js')).default;
const { hacherMotDePasse } = await import('../netlify/lib/session.js');

base.Clients.push({ id: 'recCLI0000000001', fields: { Nom: 'Nexity', Actif: true } });
base.Utilisateurs.push({ id: 'recUSR0000000001', fields: {
  'Prénom': 'Julie', Nom: 'Lefèvre', Identifiant: 'julie.lefevre', Email: 'julie.lefevre@nexity.fr',
  'Client ID': 'recCLI0000000001', Client: 'Nexity', 'Rôle': 'salarie', Actif: true,
  'Mot de passe (hash)': await hacherMotDePasse('MotDePasseJulie!2026')
} });
base.Dossiers.push({ id: 'recDOS0000000001', fields: {
  'Référence': 'FC-IMM-2611-ABCD', 'Déposant ID': 'recUSR0000000001', 'Client ID': 'recCLI0000000001',
  'Dénomination': 'Nexity Immobilier', 'Statut': 'Dossier reçu', 'Créé le': '2026-11-01T10:00:00.000Z'
} });
base.Dossiers.push({ id: 'recDOS0000000002', fields: {
  'Référence': 'FC-IMM-2611-WXYZ', 'Déposant ID': 'recUSR0000000099', 'Client ID': 'recCLI0000000001',
  'Dénomination': 'Autre dossier (pas le mien)', 'Statut': 'Dossier reçu', 'Créé le': '2026-11-02T10:00:00.000Z'
} });

const H = 'https://portail.formalys.test';
function req(chemin, { methode = 'GET', corps, cookie } = {}) {
  return new Request(H + chemin, {
    method: methode,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: corps ? JSON.stringify(corps) : undefined
  });
}
async function appel(chemin, opts) {
  const r = await compte(req(chemin, opts));
  return { statut: r.status, corps: await r.json() };
}
async function connecter(identifiant, motDePasse) {
  const r = await appel('/api/connexion', { methode: 'POST', corps: { identifiant, motDePasse } });
  return (r.corps && r.corps.deuxFaRequise) ? null : r;
}

let cJulie;

await test('Sans session, l’export des données est refusé', async () => {
  const r = await appel('/api/mes-donnees');
  assertEqual(r.statut, 401);
});

await test('Connexion de Julie', async () => {
  const r = await compte(req('/api/connexion', { methode: 'POST', corps: { identifiant: 'julie.lefevre', motDePasse: 'MotDePasseJulie!2026' } }));
  assertEqual(r.status, 200);
  cJulie = (r.headers.get('set-cookie') || '').split(';')[0];
});

await test('Export : contient son propre dossier, jamais celui d’un autre déposant', async () => {
  const r = await appel('/api/mes-donnees', { cookie: cJulie });
  assertEqual(r.statut, 200);
  assertEqual(r.corps.compte.identifiant, 'julie.lefevre');
  assertEqual(r.corps.dossiersDeposesParMoi.length, 1);
  assertEqual(r.corps.dossiersDeposesParMoi[0].reference, 'FC-IMM-2611-ABCD');
});

await test('Export : ne renvoie jamais le hash du mot de passe ni le secret 2FA', async () => {
  const r = await appel('/api/mes-donnees', { cookie: cJulie });
  const texte = JSON.stringify(r.corps);
  assert(!texte.includes('_hash'));
  assert(!texte.includes('_deuxFaSecret'));
});

await test('Demande de suppression : réponse de confirmation, e-mail transmis au DPO', async () => {
  globalThis.__mailsEnvoyes = [];
  const r = await appel('/api/droits-rgpd', { methode: 'POST', cookie: cJulie, corps: { type: 'suppression' } });
  assertEqual(r.statut, 200);
  assert(/un mois/.test(r.corps.message));
  assertEqual(globalThis.__mailsEnvoyes.length, 1);
  assertEqual(globalThis.__mailsEnvoyes[0].to, 'dossiers@formalys.test');
  assert(globalThis.__mailsEnvoyes[0].subject.includes('RGPD'));
});

await test('Type de demande inconnu traité comme "autre", sans erreur', async () => {
  globalThis.__mailsEnvoyes = [];
  const r = await appel('/api/droits-rgpd', { methode: 'POST', cookie: cJulie, corps: { type: "n'importe quoi" } });
  assertEqual(r.statut, 200);
  assert(globalThis.__mailsEnvoyes[0].subject.includes('Autre demande'));
});

resumer();
