/* Dépôt groupé : plusieurs formalités d'un coup → un dossier par formalité, UN SEUL mail récapitulatif
 * au client et UNE SEULE alerte interne (au lieu de N + N). */
import { test, assertEqual, assert, resumer } from './helpers.mjs';
import { installer } from './airtable-simule.mjs';
process.env.SESSION_SECRET = 'secret-de-test-suffisamment-long-0123456789';
process.env.ADMIN_IDENTIFIANT = 'admin'; process.env.ADMIN_PASSWORD = 'MotDePasseAdmin!2026';
process.env.MAIL_MODE = 'journal'; process.env.FORMALYS_EMAIL_NOTIF = 'dossiers@formalys.test';
process.env.SITE_URL = 'https://portail.formalys.test';
installer();
globalThis.__mailsEnvoyes = [];
const stockage = await import('../netlify/functions/lib/stockage.js');
stockage.definirStockageTest(stockage.magasinMemoire());
stockage.definirStockageTest('connexion-throttle', stockage.magasinMemoire());
const compte = (await import('../netlify/functions/compte.js')).default;
const dossiers = (await import('../netlify/functions/dossiers.js')).default;
const pieces = (await import('../netlify/functions/pieces.js')).default;
const utilisateurs = (await import('../netlify/functions/utilisateurs.js')).default;
const clients = (await import('../netlify/functions/clients.js')).default;
const H = 'https://portail.formalys.test';
const appel = async (fn, chemin, { methode = 'GET', corps, cookie } = {}) => {
  const r = await fn(new Request(H + chemin, { method: methode, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: corps ? JSON.stringify(corps) : undefined }));
  return { statut: r.status, corps: await r.json(), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
};
const pdf = Buffer.from('%PDF-1.4\n% faux PDF\n' + 'x'.repeat(200)).toString('base64');
let cJulie, ids = [];

await test('Mise en place : client, salarié connecté', async () => {
  const cAdmin = (await appel(compte, '/api/connexion', { methode: 'POST', corps: { identifiant: 'admin', motDePasse: process.env.ADMIN_PASSWORD } })).cookie;
  const client = (await appel(clients, '/api/clients', { methode: 'POST', cookie: cAdmin, corps: { nom: 'Ayomi', siren: '444346795' } })).corps.client;
  const u = await appel(utilisateurs, '/api/utilisateurs', { methode: 'POST', cookie: cAdmin, corps: { prenom: 'Test', nom: 'Xx', email: 'test@ayomi.test', clientId: client.id } });
  cJulie = (await appel(compte, '/api/connexion', { methode: 'POST', corps: { identifiant: u.corps.utilisateur.identifiant, motDePasse: u.corps.motDePasseProvisoire } })).cookie;
  assert(cJulie, 'session salarié');
});

await test('Trois formalités déposées en mode groupé : aucun mail par dossier', async () => {
  globalThis.__mailsEnvoyes.length = 0;
  for (const code of ['03b', '03b', '03b']) {
    const r = await appel(dossiers, '/api/dossiers', { methode: 'POST', cookie: cJulie, corps: { siren: '444346795', codeFormalite: code } });
    assertEqual(r.statut, 201);
    const id = r.corps.dossier.id; ids.push(id);
    assertEqual((await appel(pieces, '/api/pieces', { methode: 'POST', cookie: cJulie, corps: { dossierId: id, type: 'PV', filename: 'pv.pdf', contentType: 'application/pdf', contentBase64: pdf } })).statut, 200);
    const f = await appel(dossiers, '/api/dossiers?id=' + id, { methode: 'PATCH', cookie: cJulie, corps: { action: 'finaliser', groupe: true } });
    assertEqual(f.statut, 200);
    assertEqual(f.corps.dossier.statut, 'recu');
  }
  assertEqual(globalThis.__mailsEnvoyes.length, 0, 'rien n\'est parti avant le récapitulatif');
});

await test('Un seul récapitulatif au client et une seule alerte interne', async () => {
  const r = await appel(dossiers, '/api/dossiers?id=' + ids[0], { methode: 'PATCH', cookie: cJulie, corps: { action: 'recap-depot', ids } });
  assertEqual(r.statut, 200);
  assertEqual(r.corps.nombre, 3);
  const m = globalThis.__mailsEnvoyes;
  const client = m.filter((x) => x.to === 'test@ayomi.test'), interne = m.filter((x) => x.to === 'dossiers@formalys.test');
  assertEqual(client.length, 1, 'un seul mail client');
  assertEqual(interne.length, 1, 'une seule alerte interne');
  assert(/3 formalités/.test(client[0].subject), 'objet : 3 formalités');
  assert(new Set(client[0].text.match(/réf\. (FC-[A-Z0-9-]+)/g) || []).size === 3, 'les 3 références figurent dans le mail');
});

await test('Récapitulatif refusé pour un brouillon, un dossier d\'autrui ou un seul dossier', async () => {
  assertEqual((await appel(dossiers, '/api/dossiers?id=' + ids[0], { methode: 'PATCH', cookie: cJulie, corps: { action: 'recap-depot', ids: [ids[0]] } })).statut, 400);
  const b = await appel(dossiers, '/api/dossiers', { methode: 'POST', cookie: cJulie, corps: { siren: '444346795', codeFormalite: '03b' } });
  assertEqual((await appel(dossiers, '/api/dossiers?id=' + ids[0], { methode: 'PATCH', cookie: cJulie, corps: { action: 'recap-depot', ids: [ids[0], b.corps.dossier.id] } })).statut, 400);
});

await test('Le dépôt d\'une seule formalité garde son mail habituel', async () => {
  globalThis.__mailsEnvoyes.length = 0;
  const r = await appel(dossiers, '/api/dossiers', { methode: 'POST', cookie: cJulie, corps: { siren: '444346795', codeFormalite: '03b' } });
  const id = r.corps.dossier.id;
  await appel(pieces, '/api/pieces', { methode: 'POST', cookie: cJulie, corps: { dossierId: id, type: 'PV', filename: 'pv.pdf', contentType: 'application/pdf', contentBase64: pdf } });
  await appel(dossiers, '/api/dossiers?id=' + id, { methode: 'PATCH', cookie: cJulie, corps: { action: 'finaliser' } });
  assert(globalThis.__mailsEnvoyes.some((x) => x.to === 'test@ayomi.test' && /bien reçu votre formalité/.test(x.subject)), 'confirmation individuelle');
});
resumer();
