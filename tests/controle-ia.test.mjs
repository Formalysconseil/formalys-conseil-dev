/* Contrôle des pièces par IA : suggestion visible de l'équipe seulement, jamais appliquée seule. */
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
const { lireVerdict, criteresPour } = await import('../netlify/functions/lib/controle-ia.js');
const H = 'https://portail.formalys.test';
const appel = async (fn, chemin, { methode = 'GET', corps, cookie } = {}) => {
  const r = await fn(new Request(H + chemin, { method: methode, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: corps ? JSON.stringify(corps) : undefined }));
  return { statut: r.status, corps: await r.json(), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
};
const pdf = Buffer.from('%PDF-1.4\n% faux PDF\n' + 'x'.repeat(200)).toString('base64');
let cAdmin, cJulie, id, pieceId;

await test('Lecture du verdict : JSON valide, verdict inconnu ramené à « doute », texte autour toléré', () => {
  assertEqual(lireVerdict('Voici : {"verdict":"a_refaire","motif":"PV non signé.","constats":["pas de signature"]} merci').verdict, 'a_refaire');
  assertEqual(lireVerdict('{"verdict":"peut-être","motif":"?"}').verdict, 'doute');
  let echec = false; try { lireVerdict('rien'); } catch (e) { echec = true; } assert(echec, 'réponse illisible refusée');
  assert(criteresPour('PV / décision de nomination').length >= 3 && criteresPour("Pièce d'identité (recto-verso)").length >= 3, 'critères par type de pièce');
});

await test('Mise en place : dossier avec une pièce', async () => {
  cAdmin = (await appel(compte, '/api/connexion', { methode: 'POST', corps: { identifiant: 'admin', motDePasse: process.env.ADMIN_PASSWORD } })).cookie;
  const client = (await appel(clients, '/api/clients', { methode: 'POST', cookie: cAdmin, corps: { nom: 'Ayomi', siren: '444346795' } })).corps.client;
  const u = await appel(utilisateurs, '/api/utilisateurs', { methode: 'POST', cookie: cAdmin, corps: { prenom: 'Test', nom: 'Xx', email: 'test@ayomi.test', clientId: client.id } });
  cJulie = (await appel(compte, '/api/connexion', { methode: 'POST', corps: { identifiant: u.corps.utilisateur.identifiant, motDePasse: u.corps.motDePasseProvisoire } })).cookie;
  id = (await appel(dossiers, '/api/dossiers', { methode: 'POST', cookie: cJulie, corps: { siren: '444346795', codeFormalite: '03b' } })).corps.dossier.id;
  await appel(pieces, '/api/pieces', { methode: 'POST', cookie: cJulie, corps: { dossierId: id, type: 'PV / décision de nomination', filename: 'pv.pdf', contentType: 'application/pdf', contentBase64: pdf } });
  await appel(dossiers, '/api/dossiers?id=' + id, { methode: 'PATCH', cookie: cJulie, corps: { action: 'finaliser' } });
  pieceId = (await appel(dossiers, '/api/dossiers?id=' + id, { cookie: cAdmin })).corps.dossiers.find((d) => d.id === id).pieces[0].id;
  assert(pieceId, 'pièce présente');
});

await test('Sans clé d\'API : message clair (502), rien n\'est enregistré', async () => {
  delete process.env.ANTHROPIC_API_KEY;
  const r = await appel(dossiers, '/api/dossiers?id=' + id, { methode: 'PATCH', cookie: cAdmin, corps: { action: 'analyser-piece', pieceId } });
  assertEqual(r.statut, 502);
  assert(/ANTHROPIC_API_KEY/.test(r.corps.message || r.corps.erreur || JSON.stringify(r.corps)), 'indique la variable à définir');
});

await test('Réservé à l\'équipe : un salarié ne peut pas lancer l\'analyse (403)', async () => {
  assertEqual((await appel(dossiers, '/api/dossiers?id=' + id, { methode: 'PATCH', cookie: cJulie, corps: { action: 'analyser-piece', pieceId } })).statut, 403);
});

await test('Analyse : la suggestion est enregistrée, visible de l\'équipe, invisible du client', async () => {
  process.env.ANTHROPIC_API_KEY = 'sk-ant-test';
  let requete = null;
  const vrai = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://api.anthropic.com/')) {
      requete = { url: String(url), entetes: init.headers, corps: JSON.parse(init.body) };
      return new Response(JSON.stringify({ content: [{ type: 'tool_use', name: 'rendre_avis', input: { verdict: 'a_refaire', motif: "Le PV n'est pas signé.", constats: ['Aucune signature en dernière page'] } }] }), { status: 200 });
    }
    return vrai(url, init);
  };
  try {
    const r = await appel(dossiers, '/api/dossiers?id=' + id, { methode: 'PATCH', cookie: cAdmin, corps: { action: 'analyser-piece', pieceId } });
    assertEqual(r.statut, 200);
    assertEqual(r.corps.suggestion.verdict, 'a_refaire');
    assertEqual(r.corps.dossier.pieces[0].suggestionIA.motif, "Le PV n'est pas signé.");
    assertEqual(r.corps.dossier.pieces[0].controle, undefined, 'rien n\'est appliqué automatiquement');
    assertEqual(requete.entetes['x-api-key'], 'sk-ant-test');
    assertEqual(requete.corps.tool_choice.name, 'rendre_avis', 'sortie structurée imposée');
    const contenu = requete.corps.messages[0].content;
    assertEqual(contenu[0].type, 'document', 'le PDF est envoyé en document');
    assert(/Formalité demandée/.test(contenu[1].text) && /PV \/ décision/.test(contenu[1].text), 'contexte et type de pièce transmis');
    const client = (await appel(dossiers, '/api/dossiers', { cookie: cJulie })).corps.dossiers.find((d) => d.id === id);
    assert(!JSON.stringify(client).includes('suggestionIA') && !JSON.stringify(client).includes('pas signé'), 'le client ne voit pas la suggestion');
  } finally { globalThis.fetch = vrai; }
});

await test('Réponse en prose sans avis exploitable : « doute » à contrôler à la main, pas d\'erreur', async () => {
  const vrai = globalThis.fetch;
  globalThis.fetch = async (url, init) => String(url).startsWith('https://api.anthropic.com/') ? new Response(JSON.stringify({ stop_reason: 'max_tokens', content: [{ type: 'text', text: 'Je vois un PV mais' }] }), { status: 200 }) : vrai(url, init);
  try {
    const r = await appel(dossiers, '/api/dossiers?id=' + id, { methode: 'PATCH', cookie: cAdmin, corps: { action: 'analyser-piece', pieceId } });
    assertEqual(r.statut, 200);
    assertEqual(r.corps.suggestion.verdict, 'doute');
  } finally { globalThis.fetch = vrai; }
});

await test('Une erreur de l\'API IA est signalée sans rien casser', async () => {
  const vrai = globalThis.fetch;
  globalThis.fetch = async (url, init) => String(url).startsWith('https://api.anthropic.com/') ? new Response(JSON.stringify({ error: { message: 'surcharge' } }), { status: 529 }) : vrai(url, init);
  try {
    const r = await appel(dossiers, '/api/dossiers?id=' + id, { methode: 'PATCH', cookie: cAdmin, corps: { action: 'analyser-piece', pieceId } });
    assertEqual(r.statut, 502);
  } finally { globalThis.fetch = vrai; }
});

await test('Appliquer en lot, puis « envoyer la demande » : un seul e-mail au client avec la liste des pièces à refaire', async () => {
  assertEqual((await appel(dossiers, '/api/dossiers?id=' + id, { methode: 'PATCH', cookie: cJulie, corps: { action: 'controle-lot', pieces: [{ pieceId, etat: 'ko', motif: 'x' }] } })).statut, 403, 'réservé à l\'équipe');
  assertEqual((await appel(dossiers, '/api/dossiers?id=' + id, { methode: 'PATCH', cookie: cAdmin, corps: { action: 'controle-lot', pieces: [{ pieceId, etat: 'ko', motif: '' }] } })).statut, 400, 'motif obligatoire');
  const r = await appel(dossiers, '/api/dossiers?id=' + id, { methode: 'PATCH', cookie: cAdmin, corps: { action: 'controle-lot', pieces: [{ pieceId, etat: 'ko', motif: "Le PV n'est pas signé." }] } });
  assertEqual(r.statut, 200);
  assertEqual(r.corps.dossier.piecesARefaire.length, 1);
  globalThis.__mailsEnvoyes.length = 0;
  const e = await appel(dossiers, '/api/dossiers?id=' + id, { methode: 'PATCH', cookie: cAdmin, corps: { action: 'mettre-a-jour', statut: 'attente', notifier: true } });
  assertEqual(e.statut, 200);
  assertEqual(e.corps.dossier.statut, 'attente');
  const mc = globalThis.__mailsEnvoyes.filter((m) => m.to === 'test@ayomi.test');
  assertEqual(mc.length, 1, 'un seul mail client');
  assert(/PV n'est pas signé/.test(mc[0].text), 'la liste et le motif figurent dans le mail');
});
resumer();
