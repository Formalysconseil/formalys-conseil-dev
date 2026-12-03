/* Souscription en ligne : contrôle serveur, tarif imposé par le catalogue, acceptation par clic
 * + confirmation par e-mail (double clic), journal de preuve, repli manuel, devis, anti-abus. */
import { test, assertEqual, assert, resumer } from './helpers.mjs';
import { definirStockageTest, magasinMemoire } from '../netlify/functions/lib/stockage.js';
import { definirMoteurTest } from '../netlify/functions/lib/airtable.js';

process.env.MAIL_MODE = 'journal';
process.env.FORMALYS_EMAIL_NOTIF = 'equipe@formalys.test';
process.env.SESSION_SECRET = 'secret-de-test-assez-long-pour-session-0123456789';
process.env.SITE_URL = 'https://portail.test';
definirStockageTest('souscription-limite', magasinMemoire());
const preuves = magasinMemoire();
definirStockageTest('souscription-preuves', preuves);

let appels = [];                                // appels réseau sortants (aucun attendu : tout est local)
const fiches = new Map();                       // table Prospects
const clients = new Map(), utilisateurs = new Map();
const tables = { Prospects: fiches, Clients: clients, Utilisateurs: utilisateurs };
definirMoteurTest({
  async tous(t) { return [...(tables[t] || new Map()).values()]; },
  async un(t, id) { return (tables[t] || new Map()).get(id) || null; },
  async poser(t, rec) { (tables[t] || (tables[t] = new Map())).set(rec.id, rec); },
  async retirer(t, id) { return (tables[t] || new Map()).delete(id); }
});
definirStockageTest('documents-dossiers', magasinMemoire());
globalThis.fetch = async (entree) => { appels.push(String(entree)); throw new Error('appel réseau inattendu : ' + entree); };

const souscription = (await import('../netlify/functions/souscription.js')).default;
const convention = (await import('../netlify/functions/convention.js')).default;
const demande = (corps, ip = '203.0.113.9') => souscription(new Request('http://localhost/api/souscription', { method: 'POST', headers: { 'x-nf-client-connection-ip': ip }, body: JSON.stringify(corps) }));
const valide = (extra = {}) => ({ formalite: '03b', prenom: 'Léa', nom: 'Dupont', email: 'lea@example.fr', societe: 'Atelier Test', forme: 'SAS', siren: '123 456 789', qualite: 'dirigeant', cgu: true, pro: true, ...extra });
const reset = () => { appels = []; fiches.clear(); clients.clear(); utilisateurs.clear(); globalThis.__mailsEnvoyes = []; };

await test('Plusieurs personnes : un compte par adresse e-mail, identifiant prénom.nom, invitation personnelle à chacune', async () => {
  reset();
  const mailClient = (a) => globalThis.__mailsEnvoyes.find((m) => m.to === a);
  const r = await demande(valide({ email: 'chef@example.fr', collegues: [
    { prenom: 'Éric', nom: 'Le Gall', email: 'Eric@Example.fr' }, { prenom: 'Awa', nom: 'Diop', email: 'awa@example.fr' }] }), '203.0.113.40');
  assertEqual(r.status, 200);
  assertEqual([...fiches.values()][0].fields['Nb comptes'], '3', 'nombre déduit des personnes saisies');
  const comptes = [...utilisateurs.values()].map((u) => u.fields);
  assertEqual(comptes.length, 3);
  assertEqual(comptes.map((c) => c.Identifiant).sort(), ['awa.diop', 'eric.legall', 'lea.dupont']);
  assertEqual(comptes.find((c) => c.Email === 'eric@example.fr')['Rôle'], 'salarie');
  assertEqual(comptes.find((c) => c.Email === 'chef@example.fr')['Rôle'], 'referent');
  assertEqual(new Set(comptes.map((c) => c['Client ID'])).size, 1, 'même société');
  const mailEric = mailClient('eric@example.fr');
  assert(mailEric && /connexion\.html\?reinit=.+&creation=1/.test(mailEric.text) && /eric\.legall/.test(mailEric.text), 'invitation personnelle avec lien');
  assert(!mailEric.text.includes('chef@example.fr'), 'ne révèle pas l\'adresse du référent');
  assert(mailClient('awa@example.fr'));
  assert(/Les autres personnes ont reçu/.test(mailClient('chef@example.fr').html));
});

await test('Une adresse e-mail ne sert qu\'à un compte : doublons et saisies incomplètes refusés', async () => {
  reset();
  assertEqual((await demande(valide({ email: 'a@example.fr', collegues: [{ prenom: 'B', nom: 'C', email: 'a@example.fr' }] }), '203.0.113.41')).status, 400);
  assertEqual((await demande(valide({ email: 'a2@example.fr', collegues: [{ prenom: 'B', nom: 'C', email: 'b@example.fr' }, { prenom: 'D', nom: 'E', email: 'B@example.fr' }] }), '203.0.113.41')).status, 400);
  assertEqual((await demande(valide({ email: 'a3@example.fr', collegues: [{ prenom: 'B', nom: '', email: 'b@example.fr' }] }), '203.0.113.41')).status, 400);
  assertEqual(utilisateurs.size, 0);
});

await test('Collègue ayant déjà un compte : pas de doublon, signalé à l\'équipe', async () => {
  reset();
  await demande(valide({ email: 'deja@example.fr', siren: '987654321', societe: 'Autre' }), '203.0.113.42');
  const avant = utilisateurs.size;
  await demande(valide({ email: 'chef2@example.fr', collegues: [{ prenom: 'X', nom: 'Y', email: 'deja@example.fr' }] }), '203.0.113.43');
  assertEqual(utilisateurs.size, avant + 1, 'seul le référent est créé');
  const interne = globalThis.__mailsEnvoyes.filter((m) => m.to === 'equipe@formalys.test').pop();
  assert(/compte déjà existant/.test(interne.html || interne.text));
});

await test('Formalité inconnue : refusée', async () => { reset(); const r = await demande(valide({ formalite: 'ZZ' })); assertEqual(r.status, 400); });

await test('Consentements manquants : refusés (hors devis), y compris la déclaration d\'activité professionnelle', async () => {
  reset();
  assertEqual((await demande(valide({ pro: false }), '203.0.113.10')).status, 400);
  assertEqual((await demande(valide({ cgu: false }), '203.0.113.10')).status, 400);
  assertEqual(appels.length, 0);
});

await test('SIREN invalide : refusé', async () => { reset(); const r = await demande(valide({ siren: '123' }), '203.0.113.11'); assertEqual(r.status, 400); });

const mailClient = (adresse = 'ok1@example.fr') => globalThis.__mailsEnvoyes.find((m) => m.to === adresse);

await test('Souscription : convention conclue au clic, PDF joint, espace créé, journal de preuve, lien « Créer mon espace »', async () => {
  reset();
  const r = await demande(valide({ honoraires: 1, email: 'ok1@example.fr' }), '203.0.113.12');
  assertEqual(r.status, 200);
  const c = await r.json();
  assertEqual(c.mode, 'conclue'); assertEqual(c.espace, 'cree');
  const fiche = [...fiches.values()][0].fields;
  assertEqual(fiche['Honoraires HT'], 130, 'le prix vient du catalogue, pas du navigateur');
  assertEqual(fiche.Statut, 'Convention conclue');
  assert(/^[0-9a-f]{64}$/.test(fiche['Empreinte contrat']), 'empreinte SHA-256 du PDF');
  const mail = mailClient();
  assert(mail.attachments && mail.attachments[0].contentType === 'application/pdf', 'PDF joint');
  assertEqual(Buffer.from(mail.attachments[0].base64, 'base64').subarray(0, 5).toString(), '%PDF-');
  assert(/connexion\.html\?reinit=.+&creation=1/.test(mail.text), 'lien de création de l\'espace');
  assert(/Créer mon espace/.test(mail.html));
  assertEqual(globalThis.__mailsEnvoyes.length, 2, 'un mail client, un mail interne');
  assert(globalThis.__mailsEnvoyes.find((m) => m.to === 'equipe@formalys.test').attachments, 'PDF aussi pour l\'équipe');
  const preuve = await preuves.get(c.reference, { type: 'json' });
  assertEqual(preuve.version, 'v2'); assertEqual(preuve.statut, 'convention conclue');
  assertEqual(preuve.acceptation.ip, '203.0.113.12');
  // Société et compte référent créés ; le mot de passe n'est jamais envoyé.
  const soc = [...clients.values()][0].fields; assertEqual(soc.Nom, 'Atelier Test'); assertEqual(soc.SIREN, '123456789');
  const u = [...utilisateurs.values()][0].fields;
  assertEqual(u['Rôle'], 'referent'); assertEqual(u.Email, 'ok1@example.fr'); assertEqual(u.Identifiant, 'lea.dupont');
  assert(u['Mot de passe (hash)'] && !mail.text.includes(u['Mot de passe (hash)']));
});

await test('Le lien « Créer mon espace » permet de choisir son mot de passe, une seule fois', async () => {
  reset();
  await demande(valide({ email: 'pw@example.fr' }), '203.0.113.17');
  const jeton = decodeURIComponent(mailClient('pw@example.fr').text.match(/reinit=([^&\s]+)/)[1]);
  const compte = (await import('../netlify/functions/compte.js')).default;
  const post = () => compte(new Request('http://localhost/api/mot-de-passe-reinitialiser', { method: 'POST', body: JSON.stringify({ jeton, nouveau: 'mot-de-passe-solide-123' }) }));
  const b = await (await compte(new Request('http://localhost/api/bienvenue?jeton=' + encodeURIComponent(jeton)))).json();
  assertEqual(b.valide, true); assertEqual(b.prenom, 'Léa'); assertEqual(b.societe, 'Atelier Test'); assert(!('hash' in b) && !JSON.stringify(b).includes('hash'));
  assertEqual((await (await compte(new Request('http://localhost/api/bienvenue?jeton=nimporte'))).json()).valide, false);
  const r1 = await post(); assertEqual(r1.status, 200);
  assert(/formalys_session=/.test(r1.headers.get('set-cookie') || ''), 'session ouverte');
  assertEqual((await post()).status, 400, 'lien à usage unique');
  assertEqual((await (await compte(new Request('http://localhost/api/bienvenue?jeton=' + encodeURIComponent(jeton)))).json()).valide, false, 'lien utilisé : accueil refusé');
});

await test('Adresse déjà connue : pas de doublon de compte, lien de connexion', async () => {
  reset();
  await demande(valide({ email: 'dup@example.fr' }), '203.0.113.19');
  globalThis.__mailsEnvoyes = [];
  const r = await demande(valide({ email: 'dup@example.fr' }), '203.0.113.20');
  assertEqual((await r.json()).espace, 'existant');
  assertEqual(utilisateurs.size, 1);
  assert(/connexion\.html(?!\?)/.test(mailClient('dup@example.fr').text) && /Me connecter/.test(mailClient('dup@example.fr').html));
});

await test('Espace impossible à créer (configuration) : convention conclue quand même, équipe alertée', async () => {
  reset(); const cle = process.env.SESSION_SECRET; delete process.env.SESSION_SECRET;
  try {
    const r = await demande(valide({ email: 'ok5@example.fr' }), '203.0.113.21');
    const c = await r.json(); assertEqual(r.status, 200); assertEqual(c.mode, 'conclue'); assertEqual(c.espace, 'manuel');
    assert(globalThis.__mailsEnvoyes.some((m) => /À traiter/.test(m.subject)), 'l\'équipe est alertée');
    assertEqual(utilisateurs.size, 0);
  } finally { process.env.SESSION_SECRET = cle; }
});

await test('Convention consultable avant commande : PDF modèle public', async () => {
  const r = await convention(new Request('http://localhost/api/convention'));
  assertEqual(r.status, 200); assertEqual(r.headers.get('content-type'), 'application/pdf');
  assertEqual(Buffer.from(await r.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
});

await test('E-mail de confirmation impossible à envoyer : repli manuel, équipe alertée', async () => {
  reset(); const m = process.env.MAIL_MODE; process.env.MAIL_MODE = 'smtp-absent';
  const u = process.env.SMTP_USER; delete process.env.SMTP_USER;
  try {
    const r = await demande(valide({ email: 'ok2@example.fr' }), '203.0.113.13');
    assertEqual(r.status, 200); assertEqual((await r.json()).mode, 'manuel');
    assertEqual([...fiches.values()][0].fields.Statut, 'À traiter — e-mail au client non envoyé');
  } finally { process.env.MAIL_MODE = m; if (u) process.env.SMTP_USER = u; }
});

await test('Opération sur devis (AUTRE) : pas de contrat, pas de consentements exigés', async () => {
  reset();
  const r = await demande(valide({ formalite: 'AUTRE', cgu: false, pro: false, email: 'ok4@example.fr' }), '203.0.113.15');
  assertEqual(r.status, 200); assertEqual((await r.json()).mode, 'devis');
  assertEqual([...fiches.values()][0].fields.Statut, 'Demande de devis');
});

await test('Piège à robots : rempli = rien n\'est enregistré ni envoyé', async () => {
  reset(); const r = await demande(valide({ site: 'http://spam' }), '203.0.113.16');
  assertEqual(r.status, 200); assertEqual(appels.length, 0); assertEqual(globalThis.__mailsEnvoyes.length, 0);
});

await test('Anti-abus : 4e demande pour la même adresse e-mail dans l\'heure = 429', async () => {
  reset();
  const codes = [];
  for (let i = 0; i < 4; i++) codes.push((await demande(valide({ email: 'abus@example.fr' }), '198.51.100.' + (20 + i))).status);
  assertEqual(codes, [200, 200, 200, 429]);
});

resumer();
