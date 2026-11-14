/* Double authentification (TOTP) : activation -> confirmation -> connexion
 * en deux temps -> code de secours à usage unique -> désactivation. */
import { test, assertEqual, assert, resumer } from './helpers.mjs';
import { installer, base } from './airtable-simule.mjs';
import { calculerCodeTotp } from '../netlify/lib/totp.js';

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
const utilisateurs = (await import('../netlify/functions/utilisateurs.js')).default;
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
async function appel(chemin, opts, fn = compte) {
  const r = await fn(req(chemin, opts));
  return { statut: r.status, corps: await r.json(), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}
async function connecter(identifiant, motDePasse) {
  return appel('/api/connexion', { methode: 'POST', corps: { identifiant, motDePasse } });
}

const codeActuel = (secretBase32) => calculerCodeTotp(secretBase32);

let cJulie, cAdmin, secret, jeton2fa, codesSecours;

await test('Connexion normale tant que la 2FA n’est pas activée', async () => {
  const r = await connecter('julie.lefevre', 'MotDePasseJulie!2026');
  assertEqual(r.statut, 200);
  assert(r.cookie.startsWith('formalys_session='));
  cJulie = r.cookie;
});

await test('Activation : un secret et une URL otpauth sont renvoyés', async () => {
  const r = await appel('/api/2fa', { methode: 'POST', cookie: cJulie, corps: { action: 'activer' } });
  assertEqual(r.statut, 200);
  assert(/^[A-Z2-7]+$/.test(r.corps.secret));
  assert(r.corps.otpauthUrl.startsWith('otpauth://totp/'));
  secret = r.corps.secret;
});

await test('Confirmation avec un mauvais code refusée', async () => {
  const r = await appel('/api/2fa', { methode: 'POST', cookie: cJulie, corps: { action: 'confirmer', code: '000000' } });
  assertEqual(r.statut, 400);
});

await test('Confirmation avec le bon code : active la 2FA et renvoie 8 codes de secours', async () => {
  const code = await codeActuel(secret);
  const r = await appel('/api/2fa', { methode: 'POST', cookie: cJulie, corps: { action: 'confirmer', code } });
  assertEqual(r.statut, 200);
  assertEqual(r.corps.codesSecours.length, 8);
  codesSecours = r.corps.codesSecours;
});

await test('Une fois active, la connexion par mot de passe seul ne suffit plus', async () => {
  const r = await connecter('julie.lefevre', 'MotDePasseJulie!2026');
  assertEqual(r.statut, 200);
  assert(r.corps.deuxFaRequise, JSON.stringify(r.corps));
  assert(r.corps.jeton2fa);
  assertEqual(r.cookie, ''); // pas de session tant que le second facteur n'est pas validé
  jeton2fa = r.corps.jeton2fa;
});

await test('Mauvais code à l’étape 2 refusé, aucune session ouverte', async () => {
  const r = await appel('/api/connexion', { methode: 'POST', corps: { jeton2fa, codeTotp: '000000' } });
  assertEqual(r.statut, 401);
  assertEqual(r.cookie, '');
});

await test('Bon code TOTP à l’étape 2 : session ouverte', async () => {
  const code = await codeActuel(secret);
  const r = await appel('/api/connexion', { methode: 'POST', corps: { jeton2fa, codeTotp: code } });
  assertEqual(r.statut, 200);
  assert(r.cookie.startsWith('formalys_session='));
  cJulie = r.cookie;
});

await test('Un code de secours fonctionne une seule fois', async () => {
  const r1 = await connecter('julie.lefevre', 'MotDePasseJulie!2026');
  const code = codesSecours[0];
  const r2 = await appel('/api/connexion', { methode: 'POST', corps: { jeton2fa: r1.corps.jeton2fa, codeSecours: code } });
  assertEqual(r2.statut, 200);
  assert(r2.cookie.startsWith('formalys_session='));

  // Deuxième utilisation du même code : refusée.
  const r3 = await connecter('julie.lefevre', 'MotDePasseJulie!2026');
  const r4 = await appel('/api/connexion', { methode: 'POST', corps: { jeton2fa: r3.corps.jeton2fa, codeSecours: code } });
  assertEqual(r4.statut, 401);
});

await test('Désactivation : mot de passe requis, puis connexion simple redevenue suffisante', async () => {
  const mauvais = await appel('/api/2fa', { methode: 'POST', cookie: cJulie, corps: { action: 'desactiver', motDePasse: 'faux' } });
  assertEqual(mauvais.statut, 400);
  const bon = await appel('/api/2fa', { methode: 'POST', cookie: cJulie, corps: { action: 'desactiver', motDePasse: 'MotDePasseJulie!2026' } });
  assertEqual(bon.statut, 200);
  const r = await connecter('julie.lefevre', 'MotDePasseJulie!2026');
  assertEqual(r.statut, 200);
  assert(r.cookie.startsWith('formalys_session='));
});

await test('2FA perdue (téléphone + codes de secours) : réinitialisation admin', async () => {
  // Julie réactive sa 2FA pour ce scénario.
  const r1 = await appel('/api/2fa', { methode: 'POST', cookie: cJulie, corps: { action: 'activer' } });
  const code = await codeActuel(r1.corps.secret);
  await appel('/api/2fa', { methode: 'POST', cookie: cJulie, corps: { action: 'confirmer', code } });

  const admin = await connecter('admin', process.env.ADMIN_PASSWORD);
  cAdmin = admin.cookie;

  // Sans l'action explicite, la double authentification reste active.
  const avant = await connecter('julie.lefevre', 'MotDePasseJulie!2026');
  assert(avant.corps.deuxFaRequise, 'la 2FA est toujours exigée avant la réinitialisation admin');

  const reset = await appel('/api/utilisateurs?id=recUSR0000000001', { methode: 'PATCH', cookie: cAdmin, corps: { reinitialiser2fa: true } }, utilisateurs);
  assertEqual(reset.statut, 200);

  // Julie peut désormais se reconnecter avec son seul mot de passe.
  const apres = await connecter('julie.lefevre', 'MotDePasseJulie!2026');
  assertEqual(apres.statut, 200);
  assert(apres.cookie.startsWith('formalys_session='));
  assert(!apres.corps.deuxFaRequise);
});

resumer();
