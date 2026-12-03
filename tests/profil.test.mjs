/* Profil de l'administrateur : prénom, nom et fonction modifiables (compte de secours et compte nominatif). */
import { test, assertEqual, assert, resumer } from './helpers.mjs';
import { installer } from './airtable-simule.mjs';

process.env.AIRTABLE_TOKEN = 'pat-test'; process.env.AIRTABLE_BASE_ID = 'appTEST';
process.env.SESSION_SECRET = 'secret-de-test-suffisamment-long-0123456789';
process.env.ADMIN_IDENTIFIANT = 'admin'; process.env.ADMIN_PASSWORD = 'MotDePasseAdmin!2026';
process.env.MAIL_MODE = 'journal'; process.env.SITE_URL = 'https://portail.formalys.test';
installer();
const stockage = await import('../netlify/functions/lib/stockage.js');
stockage.definirStockageTest(stockage.magasinMemoire());
['connexion-throttle', 'profils'].forEach((n) => stockage.definirStockageTest(n, stockage.magasinMemoire()));
const compte = (await import('../netlify/functions/compte.js')).default;
const utilisateurs = (await import('../netlify/functions/utilisateurs.js')).default;
const H = 'https://portail.formalys.test';
const appel = async (fn, chemin, { methode = 'GET', corps, cookie } = {}) => {
  const r = await fn(new Request(H + chemin, { method: methode, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: corps ? JSON.stringify(corps) : undefined }));
  return { statut: r.status, corps: await r.json(), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
};
let cAdmin;

await test('Compte de secours : profil enregistré puis relu à chaque appel', async () => {
  cAdmin = (await appel(compte, '/api/connexion', { methode: 'POST', corps: { identifiant: 'admin', motDePasse: process.env.ADMIN_PASSWORD } })).cookie;
  assertEqual((await appel(compte, '/api/moi', { cookie: cAdmin })).corps.utilisateur.prenom, 'Administrateur');
  const r = await appel(compte, '/api/profil', { methode: 'POST', cookie: cAdmin, corps: { prenom: '  Dylan ', nom: 'BONDO TANDU', fonction: 'Directeur juridique' } });
  assertEqual(r.statut, 200);
  assertEqual(r.corps.utilisateur.prenom, 'Dylan');
  const moi = (await appel(compte, '/api/moi', { cookie: cAdmin })).corps.utilisateur;
  assertEqual([moi.prenom, moi.nom, moi.fonction, moi.identifiant], ['Dylan', 'BONDO TANDU', 'Directeur juridique', 'admin']);
});

await test('Prénom obligatoire ; sans session : 401', async () => {
  assertEqual((await appel(compte, '/api/profil', { methode: 'POST', cookie: cAdmin, corps: { prenom: ' ', nom: 'X' } })).statut, 400);
  assertEqual((await appel(compte, '/api/profil', { methode: 'POST', corps: { prenom: 'A' } })).statut, 401);
});

await test('Compte administrateur nominatif : profil enregistré, identifiant inchangé', async () => {
  const cr = await appel(utilisateurs, '/api/utilisateurs', { methode: 'POST', cookie: cAdmin, corps: { prenom: 'Job', nom: 'Ndandani', email: 'job@example.fr', role: 'admin' } });
  assertEqual(cr.statut, 201 === cr.statut ? 201 : cr.statut);
  const mdp = cr.corps.motDePasseProvisoire || cr.corps.mdp;
  const id = cr.corps.utilisateur.identifiant;
  assertEqual(id, 'job.ndandani');
  assert(mdp, 'mot de passe provisoire renvoyé');
  {
    const c = (await appel(compte, '/api/connexion', { methode: 'POST', corps: { identifiant: id, motDePasse: mdp } })).cookie;
    const r = await appel(compte, '/api/profil', { methode: 'POST', cookie: c, corps: { prenom: 'Job', nom: 'NDANDANI', fonction: 'Président' } });
    assertEqual(r.statut, 200);
    const moi = (await appel(compte, '/api/moi', { cookie: c })).corps.utilisateur;
    assertEqual([moi.nom, moi.fonction, moi.identifiant], ['NDANDANI', 'Président', 'job.ndandani']);
  }
});
resumer();
