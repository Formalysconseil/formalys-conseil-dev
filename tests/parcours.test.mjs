/* Parcours complet, de bout en bout, sur un Airtable simulé :
 * FORMALYS crée la société Nexity et un compte salarié -> le salarié se
 * connecte, dépose une formalité (SIREN + formalité + pièces) -> mail de
 * confirmation -> FORMALYS fait avancer le dossier -> le salarié suit.
 * Plus les garde-fous : cloisonnement entre salariés et entre clients,
 * compte désactivé, mot de passe changé, SIREN invalide, fichier trop gros…
 */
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
process.env.INPI_USERNAME = 'inpi-test';
process.env.INPI_PASSWORD = 'inpi-test';
installer();
globalThis.__mailsEnvoyes = [];
const stockage = await import('../netlify/functions/lib/stockage.js');
const memoire = stockage.magasinMemoire();
stockage.definirStockageTest(memoire);
stockage.definirStockageTest('connexion-throttle', stockage.magasinMemoire());
stockage.definirStockageTest('assistant-quota', stockage.magasinMemoire());

const compte = (await import('../netlify/functions/compte.js')).default;
const dossiers = (await import('../netlify/functions/dossiers.js')).default;
const pieces = (await import('../netlify/functions/pieces.js')).default;
const utilisateurs = (await import('../netlify/functions/utilisateurs.js')).default;
const clients = (await import('../netlify/functions/clients.js')).default;
const entreprise = (await import('../netlify/functions/entreprise.js')).default;
const portique = (await import('../netlify/edge-functions/portique.js')).default;
const fichier = (await import('../netlify/functions/fichier.js')).default;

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
async function connecter(identifiant, motDePasse) {
  const r = await appel(compte, '/api/connexion', { methode: 'POST', corps: { identifiant, motDePasse } });
  return r;
}
const mails = () => globalThis.__mailsEnvoyes;
const pdf = Buffer.from('%PDF-1.4\n% faux PDF de test\n' + 'x'.repeat(200)).toString('base64');

let cAdmin, cJulie, cMarc, cReferent, nexity, autreClient, julie, mdpJulie, dossierId;

await test('Connexion admin de secours (variables d\'environnement)', async () => {
  const r = await connecter('admin', process.env.ADMIN_PASSWORD);
  assertEqual(r.statut, 200);
  assertEqual(r.corps.utilisateur.role, 'admin');
  assert(r.cookie.startsWith('formalys_session='), 'cookie de session posé');
  cAdmin = r.cookie;
});

await test('Mauvais mot de passe refusé (401), sans cookie', async () => {
  const r = await connecter('admin', 'faux');
  assertEqual(r.statut, 401);
  assertEqual(r.cookie, '');
});

await test('FORMALYS crée la société cliente Nexity (accord-cadre)', async () => {
  const r = await appel(clients, '/api/clients', { methode: 'POST', cookie: cAdmin, corps: { nom: 'Nexity', siren: '444346795' } });
  assertEqual(r.statut, 201);
  nexity = r.corps.client;
  assert(nexity.conditions.startsWith('Accord-cadre'), 'conditions par défaut : accord-cadre');
  autreClient = (await appel(clients, '/api/clients', { methode: 'POST', cookie: cAdmin, corps: { nom: 'Autre Groupe' } })).corps.client;
});

await test('Création d\'un compte salarié : identifiant prenom.nom + mail avec mot de passe provisoire', async () => {
  const r = await appel(utilisateurs, '/api/utilisateurs', { methode: 'POST', cookie: cAdmin, corps: { prenom: 'Julie', nom: 'Lefèvre', email: 'julie.lefevre@nexity.test', clientId: nexity.id } });
  assertEqual(r.statut, 201);
  julie = r.corps.utilisateur;
  mdpJulie = r.corps.motDePasseProvisoire;
  assertEqual(julie.identifiant, 'julie.lefevre');
  assertEqual(julie.clientNom, 'Nexity');
  assert(!('_hash' in julie), "l'empreinte du mot de passe n'est jamais renvoyée");
  const m = mails().at(-1);
  assertEqual(m.to, 'julie.lefevre@nexity.test');
  assert(m.text.includes(mdpJulie) && m.text.includes('julie.lefevre'), 'le mail contient identifiant et mot de passe');
  const stocke = base.Utilisateurs.find((u) => u.id === julie.id).fields['Mot de passe (hash)'];
  assert(stocke.startsWith('pbkdf2$') && !stocke.includes(mdpJulie), 'seul un hachage est stocké');
});

await test('Doublon d\'e-mail refusé (409) et homonyme -> identifiant suffixé', async () => {
  const d = await appel(utilisateurs, '/api/utilisateurs', { methode: 'POST', cookie: cAdmin, corps: { prenom: 'J', nom: 'L', email: 'JULIE.LEFEVRE@nexity.test', clientId: nexity.id } });
  assertEqual(d.statut, 409);
  const h = await appel(utilisateurs, '/api/utilisateurs', { methode: 'POST', cookie: cAdmin, corps: { prenom: 'Julie', nom: 'Lefevre', email: 'j.lefevre2@nexity.test', clientId: nexity.id } });
  assertEqual(h.corps.utilisateur.identifiant, 'julie.lefevre2');
});

await test('Le salarié se connecte avec son identifiant OU son e-mail', async () => {
  const a = await connecter('julie.lefevre', mdpJulie);
  assertEqual(a.statut, 200);
  assertEqual(a.corps.utilisateur.motDePasseProvisoire, true);
  const b = await connecter('Julie.Lefevre@nexity.test', mdpJulie);
  assertEqual(b.statut, 200);
  cJulie = a.cookie;
});

await test('Un salarié n\'a pas accès à la gestion des comptes (403)', async () => {
  assertEqual((await appel(utilisateurs, '/api/utilisateurs', { cookie: cJulie })).statut, 403);
  assertEqual((await appel(clients, '/api/clients', { cookie: cJulie })).statut, 403);
});

await test('Recherche SIREN : dénomination, forme sociale, capital (INPI) et mandataires ; SIREN invalide refusé', async () => {
  const ok = await appel(entreprise, '/api/entreprise?siren=444 346 795', { cookie: cJulie });
  assertEqual(ok.corps.denomination, 'NEXITY');
  assertEqual(ok.corps.formeJuridique, "Société anonyme à conseil d'administration (SA)");
  assertEqual(ok.corps.capital, 280648620);
  assertEqual(ok.corps.mandataires, [
    { qualite: "Président du conseil d'administration", nom: 'Alexandre DURAND' },
    { qualite: 'Directeur général', nom: 'Claire MARTIN' }
  ], 'les commissaires aux comptes sont écartés');
  const ko = await appel(entreprise, '/api/entreprise?siren=123456789', { cookie: cJulie });
  assertEqual(ko.statut, 400);
});

await test('Dépôt : SIREN + formalité (menu) -> dossier « Dépôt en cours », dénomination et tarif renseignés', async () => {
  const r = await appel(dossiers, '/api/dossiers', { methode: 'POST', cookie: cJulie, corps: { siren: '444346795', codeFormalite: '03b', commentaire: 'Nouveau président : M. Durand' } });
  assertEqual(r.statut, 201);
  const d = r.corps.dossier;
  dossierId = d.id;
  assertEqual(d.statut, 'brouillon');
  assertEqual(d.denomination, 'NEXITY');
  assertEqual(d.honoraires, 130);
  assertEqual(d.clientNom, 'Nexity');
  assertEqual(d.formeSociale, "Société anonyme à conseil d'administration (SA)");
  assertEqual(d.capitalSocial, 280648620);
  assertEqual(d.mandataires, ["Président du conseil d'administration : Alexandre DURAND", 'Directeur général : Claire MARTIN']);
  assert(/^FC-[A-Z0-9]+-\d{4}-[A-Z2-9]{4}$/.test(d.reference), 'référence lisible : ' + d.reference);
});

await test('Remise partenaire : fixée par FORMALYS sur la fiche client, appliquée aux honoraires du nouveau dossier', async () => {
  assertEqual((await appel(clients, '/api/clients?id=' + nexity.id, { methode: 'PATCH', cookie: cAdmin, corps: { remisePourcent: 80 } })).statut, 400, 'remise > 50 % refusée');
  assertEqual((await appel(clients, '/api/clients?id=' + nexity.id, { methode: 'PATCH', cookie: cJulie, corps: { remisePourcent: 10 } })).statut, 403, 'un salarié ne peut pas se donner une remise');
  const maj = await appel(clients, '/api/clients?id=' + nexity.id, { methode: 'PATCH', cookie: cAdmin, corps: { remisePourcent: '10' } });
  assertEqual(maj.statut, 200);
  assertEqual(maj.corps.client.remisePourcent, 10);
  const r = await appel(dossiers, '/api/dossiers', { methode: 'POST', cookie: cJulie, corps: { siren: '444346795', codeFormalite: '03b' } });
  assertEqual(r.statut, 201);
  assertEqual(r.corps.dossier.honoraires, 117, '130 € - 10 %');
  assertEqual(r.corps.dossier.honorairesCatalogue, 130);
  assertEqual(r.corps.dossier.remisePourcent, 10);
  await appel(dossiers, '/api/dossiers?id=' + r.corps.dossier.id, { methode: 'DELETE', cookie: cAdmin });
  await appel(clients, '/api/clients?id=' + nexity.id, { methode: 'PATCH', cookie: cAdmin, corps: { remisePourcent: 0 } });
});

await test('Formalité inconnue ou SIREN invalide refusés ; immatriculation acceptée sans SIREN', async () => {
  assertEqual((await appel(dossiers, '/api/dossiers', { methode: 'POST', cookie: cJulie, corps: { siren: '444346795', codeFormalite: 'ZZ' } })).statut, 400);
  assertEqual((await appel(dossiers, '/api/dossiers', { methode: 'POST', cookie: cJulie, corps: { siren: '444346796', codeFormalite: '03b' } })).statut, 400);
  const c = await appel(dossiers, '/api/dossiers', { methode: 'POST', cookie: cJulie, corps: { codeFormalite: '01b', denomination: 'SCI Les Tilleuls' } });
  assertEqual(c.statut, 201);
  assertEqual(c.corps.dossier.denomination, 'SCI Les Tilleuls');
  // Brouillon supprimable par son auteur
  assertEqual((await appel(dossiers, '/api/dossiers?id=' + c.corps.dossier.id, { methode: 'DELETE', cookie: cJulie })).statut, 200);
});

await test('Finaliser sans pièce est refusé', async () => {
  const r = await appel(dossiers, '/api/dossiers?id=' + dossierId, { methode: 'PATCH', cookie: cJulie, corps: { action: 'finaliser' } });
  assertEqual(r.statut, 400);
});

await test('Pièces jointes : PV et statuts typés ; format et taille contrôlés', async () => {
  const a = await appel(pieces, '/api/pieces', { methode: 'POST', cookie: cJulie, corps: { dossierId, type: 'PV / décision', filename: 'PV AG 12-10-2026.pdf', contentType: 'application/pdf', contentBase64: pdf } });
  assertEqual(a.statut, 200);
  const b = await appel(pieces, '/api/pieces', { methode: 'POST', cookie: cJulie, corps: { dossierId, type: 'Statuts mis à jour (si le président y est nommé)', filename: 'statuts-maj.pdf', contentType: 'application/pdf', contentBase64: pdf } });
  assertEqual(b.corps.dossier.pieces.map((p) => p.type), ['PV / décision', 'Statuts mis à jour (si le président y est nommé)'], 'le libellé de la case est conservé');
  const crochets = await appel(pieces, '/api/pieces', { methode: 'POST', cookie: cJulie, corps: { dossierId, type: 'Pièce [piège]', filename: 'x.pdf', contentType: 'application/pdf', contentBase64: pdf } });
  assertEqual(crochets.corps.dossier.pieces.at(-1).type, 'Pièce piège', 'les crochets sont retirés du libellé');
  assertEqual(b.corps.dossier.pieces[0].nom, 'PV AG 12-10-2026.pdf');
  const exe = await appel(pieces, '/api/pieces', { methode: 'POST', cookie: cJulie, corps: { dossierId, type: 'Autre', filename: 'virus.exe', contentBase64: pdf } });
  assertEqual(exe.statut, 400);
  const gros = await appel(pieces, '/api/pieces', { methode: 'POST', cookie: cJulie, corps: { dossierId, type: 'Autre', filename: 'gros.pdf', contentBase64: pdf, envoiId: 'abcdefgh12', partie: 0, parties: 9, taille: 25 * 1024 * 1024 } });
  assertEqual(gros.statut, 413, 'plus de 20 Mo refusé');
  const fin = await appel(pieces, '/api/pieces', { methode: 'POST', cookie: cJulie, corps: { dossierId, cible: 'final', filename: 'kbis.pdf', contentBase64: pdf } });
  assertEqual(fin.statut, 403, 'un salarié ne peut pas déposer de document final');
});

await test('Gros fichier (7 Mo) envoyé en 3 morceaux, réassemblé, téléchargeable par le déposant seulement', async () => {
  const octets = Buffer.alloc(7 * 1024 * 1024, 7); octets.write('%PDF-1.4', 0);
  const morceau = 3 * 1024 * 1024; const parties = Math.ceil(octets.length / morceau);
  let r;
  for (let i = 0; i < parties; i++) {
    r = await appel(pieces, '/api/pieces', { methode: 'POST', cookie: cJulie, corps: { dossierId, type: 'Statuts mis à jour', filename: 'statuts scannés.pdf', contentType: 'application/pdf',
      contentBase64: octets.subarray(i * morceau, (i + 1) * morceau).toString('base64'), envoiId: 'envoi7mo0001', partie: i, parties, taille: octets.length } });
    assertEqual(r.statut, 200, 'morceau ' + i);
  }
  const p = r.corps.dossier.pieces.find((x) => x.nom === 'statuts scannés.pdf');
  assert(p && p.taille === octets.length && p.url.startsWith('/api/fichier?'), 'pièce inscrite au dossier');
  assert(![...memoire._map.keys()].some((k) => k.startsWith('tmp/')), 'morceaux temporaires supprimés');
  const dl = await fichier(req(p.url, { cookie: cJulie }));
  assertEqual(dl.status, 200);
  assertEqual(Buffer.from(await dl.arrayBuffer()).equals(octets), true, 'fichier identique à l\'octet près');
  assertEqual((await fichier(req(p.url.replace(/cle=[^&]+/, 'cle=' + encodeURIComponent('pieces/autre/x')), { cookie: cJulie }))).status, 404);
});

await test('Finalisation -> « Dossier reçu » + mail de confirmation au salarié + alerte interne', async () => {
  const avant = mails().length;
  const r = await appel(dossiers, '/api/dossiers?id=' + dossierId, { methode: 'PATCH', cookie: cJulie, corps: { action: 'finaliser' } });
  assertEqual(r.statut, 200);
  assertEqual(r.corps.dossier.statut, 'recu');
  assertEqual(r.corps.mail.envoye, true);
  const nouveaux = mails().slice(avant);
  assertEqual(nouveaux.length, 2);
  const conf = nouveaux.find((m) => m.to === 'julie.lefevre@nexity.test');
  assert(conf.subject.startsWith('Nous avons bien reçu votre formalité — Changement de président — NEXITY (FC-'), conf.subject);
  assert(conf.text.includes('NEXITY') && conf.text.includes('Changement de président') && conf.text.includes('Statuts mis à jour') && !conf.text.includes('statuts-maj.pdf'), 'récapitulatif complet (type de pièce, sans le nom de fichier)');
  assert(conf.html.includes('Nous avons bien reçu votre formalité') && conf.text.includes('Bonjour Julie,') && conf.text.includes('LE TRAITEMENT DE VOTRE DOSSIER'), 'version HTML');
  const interne = nouveaux.find((m) => m.to === 'dossiers@formalys.test');
  assert(interne && interne.subject.startsWith('Nouvelle formalité reçue — Changement de président — NEXITY') && interne.html && interne.replyTo === 'julie.lefevre@nexity.test', 'FORMALYS est prévenu');
  // Une seconde finalisation ne renvoie pas de mail
  const n = mails().length;
  await appel(dossiers, '/api/dossiers?id=' + dossierId, { methode: 'PATCH', cookie: cJulie, corps: { action: 'finaliser' } });
  assertEqual(mails().length, n);
});

await test('Cloisonnement : un autre salarié ne voit ni ne modifie le dossier ; le référent Nexity le voit ; un autre client non', async () => {
  const marc = await appel(utilisateurs, '/api/utilisateurs', { methode: 'POST', cookie: cAdmin, corps: { prenom: 'Marc', nom: 'Petit', email: 'marc@nexity.test', clientId: nexity.id } });
  cMarc = (await connecter('marc.petit', marc.corps.motDePasseProvisoire)).cookie;
  assertEqual((await appel(dossiers, '/api/dossiers', { cookie: cMarc })).corps.dossiers.length, 0);
  assertEqual((await appel(pieces, '/api/pieces', { methode: 'POST', cookie: cMarc, corps: { dossierId, filename: 'a.pdf', contentBase64: pdf } })).statut, 404);

  const ref = await appel(utilisateurs, '/api/utilisateurs', { methode: 'POST', cookie: cAdmin, corps: { prenom: 'Sophie', nom: 'Martin', email: 'sophie@nexity.test', clientId: nexity.id, role: 'referent' } });
  cReferent = (await connecter('sophie.martin', ref.corps.motDePasseProvisoire)).cookie;
  const vus = (await appel(dossiers, '/api/dossiers', { cookie: cReferent })).corps.dossiers;
  assertEqual(vus.map((d) => d.id), [dossierId]);
  assert(!('noteInterne' in vus[0]), 'la note interne reste invisible côté client');

  const autre = await appel(utilisateurs, '/api/utilisateurs', { methode: 'POST', cookie: cAdmin, corps: { prenom: 'Paul', nom: 'Autre', email: 'paul@autre.test', clientId: autreClient.id, role: 'referent' } });
  const cAutre = (await connecter('paul.autre', autre.corps.motDePasseProvisoire)).cookie;
  assertEqual((await appel(dossiers, '/api/dossiers', { cookie: cAutre })).corps.dossiers.length, 0);
});

await test('Suivi : FORMALYS demande une pièce -> mail au salarié ; le salarié complète -> retour en vérification', async () => {
  const avant = mails().length;
  const r = await appel(dossiers, '/api/dossiers?id=' + dossierId, { methode: 'PATCH', cookie: cAdmin, corps: { action: 'mettre-a-jour', statut: 'attente', messageClient: 'Merci de joindre la déclaration de non-condamnation de M. Durand.', noteInterne: 'Relancer vendredi' } });
  assertEqual(r.corps.dossier.statut, 'attente');
  const m = mails().slice(avant)[0];
  assertEqual(m.to, 'julie.lefevre@nexity.test');
  assert(m.text.includes('non-condamnation'), 'le message figure dans le mail');

  const salarie = (await appel(dossiers, '/api/dossiers', { cookie: cJulie })).corps.dossiers[0];
  assertEqual(salarie.statut, 'attente');
  assertEqual(salarie.messageClient, 'Merci de joindre la déclaration de non-condamnation de M. Durand.');

  await appel(pieces, '/api/pieces', { methode: 'POST', cookie: cJulie, corps: { dossierId, type: 'Déclaration de non-condamnation', filename: 'dnc-durand.pdf', contentType: 'application/pdf', contentBase64: pdf } });
  const c = await appel(dossiers, '/api/dossiers?id=' + dossierId, { methode: 'PATCH', cookie: cJulie, corps: { action: 'complement', message: 'Voici la pièce.' } });
  assertEqual(c.corps.dossier.statut, 'analyse');
  assert(c.corps.dossier.historique.some((h) => h.texte.startsWith('Pièce ajoutée : Déclaration de non-condamnation')), 'historique tracé');
});

await test('Contrôle pièce par pièce : « à refaire » avec motif, visible du client et listé dans le mail', async () => {
  const d0 = (await appel(dossiers, '/api/dossiers', { cookie: cAdmin })).corps.dossiers.find((x) => x.id === dossierId);
  const pv = d0.pieces[0];
  assertEqual((await appel(dossiers, '/api/dossiers?id=' + dossierId, { methode: 'PATCH', cookie: cJulie, corps: { action: 'controle-piece', pieceId: pv.id, etat: 'ok' } })).statut, 403);
  assertEqual((await appel(dossiers, '/api/dossiers?id=' + dossierId, { methode: 'PATCH', cookie: cAdmin, corps: { action: 'controle-piece', pieceId: pv.id, etat: 'ko' } })).statut, 400, 'motif obligatoire');
  const r = await appel(dossiers, '/api/dossiers?id=' + dossierId, { methode: 'PATCH', cookie: cAdmin, corps: { action: 'controle-piece', pieceId: pv.id, etat: 'ko', motif: 'PV non signé' } });
  assertEqual(r.corps.dossier.piecesARefaire.length, 1);
  const st = d0.pieces.find((x) => x.nom === 'statuts scannés.pdf');
  await appel(dossiers, '/api/dossiers?id=' + dossierId, { methode: 'PATCH', cookie: cAdmin, corps: { action: 'controle-piece', pieceId: st.id, etat: 'ok' } });
  const avant = mails().length;
  await appel(dossiers, '/api/dossiers?id=' + dossierId, { methode: 'PATCH', cookie: cAdmin, corps: { action: 'mettre-a-jour', statut: 'attente', fraisGreffe: '37,45', fraisAnnonce: 150 } });
  assert(mails().slice(avant).some((m) => m.text.includes('Pièces à refaire') && m.text.includes('PV non signé')), 'le mail liste la pièce à refaire');
  const vu = (await appel(dossiers, '/api/dossiers', { cookie: cJulie })).corps.dossiers.find((x) => x.id === dossierId);
  assertEqual(vu.pieces.find((x) => x.id === pv.id).controle.motif, 'PV non signé');
  assertEqual(vu.pieces.find((x) => x.id === st.id).controle.etat, 'ok');
  assertEqual(vu.fraisTotal, 187.45, 'frais officiels additionnés');
  assertEqual((await appel(dossiers, '/api/dossiers?id=' + dossierId, { methode: 'PATCH', cookie: cAdmin, corps: { action: 'mettre-a-jour', fraisGreffe: -3 } })).statut, 400);
  await appel(dossiers, '/api/dossiers?id=' + dossierId, { methode: 'PATCH', cookie: cAdmin, corps: { action: 'mettre-a-jour', statut: 'analyse', notifier: false } });
});

await test('Un salarié ne peut pas changer le statut lui-même (403)', async () => {
  assertEqual((await appel(dossiers, '/api/dossiers?id=' + dossierId, { methode: 'PATCH', cookie: cJulie, corps: { action: 'mettre-a-jour', statut: 'valide' } })).statut, 403);
});

await test('Validation + Kbis mis en ligne : visible et téléchargeable côté salarié', async () => {
  const sans = await appel(dossiers, '/api/dossiers?id=' + dossierId, { methode: 'PATCH', cookie: cAdmin, corps: { action: 'mettre-a-jour', statut: 'valide', numeroInpi: 'J00123456789' } });
  assertEqual(sans.statut, 400, 'validation refusée sans Kbis');
  await appel(pieces, '/api/pieces', { methode: 'POST', cookie: cAdmin, corps: { dossierId, cible: 'final', type: 'Kbis', filename: 'Kbis NEXITY.pdf', contentType: 'application/pdf', contentBase64: pdf } });
  await appel(dossiers, '/api/dossiers?id=' + dossierId, { methode: 'PATCH', cookie: cAdmin, corps: { action: 'mettre-a-jour', statut: 'valide', numeroInpi: 'J00123456789' } });
  const mv = (globalThis.__mailsEnvoyes || []).filter((m) => /validée/i.test(m.subject || '') && m.attachments && m.attachments.length).at(-1);
  assert(mv, 'le Kbis est joint au mail de validation');
  assert(/^Kbis - .+\.pdf$/.test(mv.attachments[0].filename), 'Kbis nommé « Kbis - société » : ' + mv.attachments[0].filename);
  const d = (await appel(dossiers, '/api/dossiers', { cookie: cJulie })).corps.dossiers[0];
  assertEqual(d.statut, 'valide');
  assertEqual(d.avancement, 100);
  assertEqual(d.numeroInpi, 'J00123456789');
  assertEqual(d.documentsFinaux.length, 1);
  assert(d.documentsFinaux[0].url, 'lien de téléchargement présent');
  assertEqual((await appel(pieces, '/api/pieces', { methode: 'POST', cookie: cJulie, corps: { dossierId, filename: 'tard.pdf', contentBase64: pdf } })).statut, 400, 'dossier clos');
  assertEqual((await appel(dossiers, '/api/dossiers?id=' + dossierId, { methode: 'DELETE', cookie: cJulie })).statut, 403);
});

await test('Changement de mot de passe : nouvelle session valide, ancienne session coupée', async () => {
  const r = await appel(compte, '/api/mot-de-passe', { methode: 'POST', cookie: cJulie, corps: { actuel: mdpJulie, nouveau: 'NouveauSecret2026' } });
  assertEqual(r.statut, 200);
  assertEqual((await appel(compte, '/api/moi', { cookie: cJulie })).statut, 401);
  assertEqual((await appel(compte, '/api/moi', { cookie: r.cookie })).statut, 200);
  assertEqual((await connecter('julie.lefevre', 'NouveauSecret2026')).statut, 200);
  cJulie = r.cookie;
});

await test('Compte désactivé par FORMALYS : accès coupé immédiatement', async () => {
  await appel(utilisateurs, '/api/utilisateurs?id=' + julie.id, { methode: 'PATCH', cookie: cAdmin, corps: { actif: false } });
  assertEqual((await appel(dossiers, '/api/dossiers', { cookie: cJulie })).statut, 401);
  assertEqual((await connecter('julie.lefevre', 'NouveauSecret2026')).statut, 403);
});

await test('Réinitialisation du mot de passe par FORMALYS : nouveau mot de passe envoyé par mail', async () => {
  await appel(utilisateurs, '/api/utilisateurs?id=' + julie.id, { methode: 'PATCH', cookie: cAdmin, corps: { actif: true } });
  const r = await appel(utilisateurs, '/api/utilisateurs?id=' + julie.id, { methode: 'PATCH', cookie: cAdmin, corps: { reinitialiser: true } });
  assert(mails().at(-1).text.includes(r.corps.motDePasseProvisoire), 'mot de passe dans le mail');
  assertEqual((await connecter('julie.lefevre', 'NouveauSecret2026')).statut, 401);
  assertEqual((await connecter('julie.lefevre', r.corps.motDePasseProvisoire)).statut, 200);
});

await test('Jeton falsifié ou absent refusé', async () => {
  assertEqual((await appel(dossiers, '/api/dossiers')).statut, 401);
  const [corps] = cAdmin.split('=')[1].split('.');
  assertEqual((await appel(dossiers, '/api/dossiers', { cookie: 'formalys_session=' + corps + '.signaturefausse' })).statut, 401);
});

await test('Portique des pages : redirection vers la connexion ; back-office réservé à FORMALYS', async () => {
  globalThis.Deno = { env: { get: (n) => process.env[n] } };
  const passe = { next: async () => new Response('page'), rewrite: async (chemin) => new Response('reecrit:' + chemin) };
  // Racine sans session : accueil du site (pas la connexion). Autre page privée : connexion.
  assertEqual(await (await portique(new Request(H + '/'), passe)).text(), 'reecrit:/decouvrir.html');
  const anonyme = await portique(new Request(H + '/index.html'), passe);
  assertEqual(anonyme.status, 302);
  assert(anonyme.headers.get('location').includes('/connexion.html?suite=%2Findex.html'), anonyme.headers.get('location'));
  assertEqual(await (await portique(new Request(H + '/connexion.html'), passe)).text(), 'page');
  const salarieAdmin = await portique(new Request(H + '/admin.html', { headers: { Cookie: cMarc } }), passe);
  assertEqual(salarieAdmin.status, 302);
  assertEqual(await (await portique(new Request(H + '/admin.html', { headers: { Cookie: cAdmin } }), passe)).text(), 'page');
  assertEqual(await (await portique(new Request(H + '/', { headers: { Cookie: cMarc } }), passe)).text(), 'page');
  // Pages légales et aide : accessibles sans session (liens du pied de page de connexion.html).
  for (const chemin of ['/mentions-legales.html', '/cgu.html', '/confidentialite.html', '/aide.html']) {
    assertEqual(await (await portique(new Request(H + chemin), passe)).text(), 'page', chemin);
  }
  delete globalThis.Deno;
});

await test('Sans configuration, message explicite plutôt qu\'une erreur obscure', async () => {
  const s = process.env.SESSION_SECRET;
  delete process.env.SESSION_SECRET;
  const r = await appel(dossiers, '/api/dossiers', { cookie: cAdmin });
  assertEqual(r.statut, 500);
  assertEqual(r.corps.erreur, 'configuration');
  process.env.SESSION_SECRET = s;
});

await test('Mot de passe oublié : lien par e-mail, à usage unique, qui n\'ouvre pas de session à lui seul', async () => {
  const avant = mails().length;
  const inconnu = await appel(compte, '/api/mot-de-passe-oublie', { methode: 'POST', corps: { identifiant: 'personne@nulle.part' } });
  assertEqual(inconnu.statut, 200);
  assertEqual(mails().length, avant, 'aucun mail pour un compte inconnu');
  const r = await appel(compte, '/api/mot-de-passe-oublie', { methode: 'POST', corps: { identifiant: 'julie.lefevre' } });
  assertEqual(r.corps.message, inconnu.corps.message, 'même réponse : on ne révèle pas si le compte existe');
  const m = mails().at(-1);
  assertEqual(m.to, 'julie.lefevre@nexity.test');
  const jeton = decodeURIComponent(m.text.match(/reinit=([^\s]+)/)[1]);
  assertEqual((await appel(compte, '/api/moi', { cookie: 'formalys_session=' + jeton })).statut, 401, 'le jeton de réinitialisation n\'est pas une session');
  assertEqual((await appel(compte, '/api/mot-de-passe-reinitialiser', { methode: 'POST', corps: { jeton, nouveau: 'court' } })).statut, 400);
  const ok = await appel(compte, '/api/mot-de-passe-reinitialiser', { methode: 'POST', corps: { jeton, nouveau: 'MonNouveauSecret2026' } });
  assertEqual(ok.statut, 200);
  assertEqual((await appel(compte, '/api/moi', { cookie: ok.cookie })).statut, 200, 'connecté directement');
  assertEqual((await appel(compte, '/api/mot-de-passe-reinitialiser', { methode: 'POST', corps: { jeton, nouveau: 'EncoreUnAutre2026' } })).statut, 400, 'lien à usage unique');
  assertEqual((await connecter('julie.lefevre', 'MonNouveauSecret2026')).statut, 200);
  cJulie = ok.cookie;
});

await test('Mot de passe oublié : plafonné contre le bourrage de liens de réinitialisation', async () => {
  const cible = 'cible-bourrage@nexity.test';
  for (let i = 0; i < 6; i++) {
    const r = await appel(compte, '/api/mot-de-passe-oublie', { methode: 'POST', corps: { identifiant: cible } });
    assertEqual(r.statut, 200, `tentative ${i + 1}`);
  }
  const bloque = await appel(compte, '/api/mot-de-passe-oublie', { methode: 'POST', corps: { identifiant: cible } });
  assertEqual(bloque.statut, 429);
});

await test('Relances automatiques à J+3 puis J+7, une seule fois chacune, et récapitulatif interne', async () => {
  const { executerRelances } = await import('../netlify/functions/relances.js');
  await appel(dossiers, '/api/dossiers?id=' + dossierId, { methode: 'PATCH', cookie: cAdmin, corps: { action: 'mettre-a-jour', statut: 'attente', messageClient: 'Merci de renvoyer le PV signé.', notifier: false } });
  const J = 86400000, t0 = Date.now();
  assertEqual((await executerRelances(t0 + 1 * J)).relances, 0, 'trop tôt');
  const avant = mails().length;
  const r1 = await executerRelances(t0 + 4 * J);
  assertEqual(r1.relances, 1);
  const relance = mails().slice(avant).find((x) => x.to === 'julie.lefevre@nexity.test');
  assert(relance && relance.text.includes('PV non signé'), 'relance listant la pièce à refaire');
  assertEqual((await executerRelances(t0 + 5 * J)).relances, 0, 'pas deux fois la même relance');
  assertEqual((await executerRelances(t0 + 8 * J)).relances, 1, 'seconde relance à J+7');
  const r3 = await executerRelances(t0 + 20 * J);
  assertEqual(r3.relances, 0, 'deux relances au plus');
  assert(r3.recap && mails().at(-1).to === 'dossiers@formalys.test' && mails().at(-1).subject.includes('en attente client'), 'récapitulatif interne');
});

resumer();
