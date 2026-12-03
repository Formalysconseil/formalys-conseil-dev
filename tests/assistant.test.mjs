/* Assistant : contenu du prompt (informations validées, catalogue à jour), assistant des visiteurs
 * (limites anti-abus, même origine, interrupteur), transfert à un juriste (visiteur et client connecté).
 * Aucun appel réseau réel : l'API Claude est simulée. */
import { test, assertEqual, assert, resumer } from './helpers.mjs';
import { installer } from './airtable-simule.mjs';

process.env.AIRTABLE_TOKEN = 'pat-test';
process.env.AIRTABLE_BASE_ID = 'appTEST';
process.env.SESSION_SECRET = 'secret-de-test-suffisamment-long-0123456789';
process.env.ADMIN_IDENTIFIANT = 'admin';
process.env.ADMIN_PASSWORD = 'MotDePasseAdmin!2026';
process.env.MAIL_MODE = 'journal';
process.env.FORMALYS_EMAIL_NOTIF = 'equipe@formalys.test';
process.env.ANTHROPIC_API_KEY = 'cle-de-test';
process.env.ASSISTANT_VISITEUR_PLAFOND = '2';
installer();
globalThis.__mailsEnvoyes = [];
const stockage = await import('../netlify/functions/lib/stockage.js');
stockage.definirStockageTest(stockage.magasinMemoire());
stockage.definirStockageTest('connexion-throttle', stockage.magasinMemoire());
stockage.definirStockageTest('assistant-quota', stockage.magasinMemoire());

let appelsApi = [];
globalThis.fetch = async (url, opts) => {
  if (String(url).includes('api.anthropic.com')) {
    appelsApi.push(JSON.parse(opts.body));
    return new Response(JSON.stringify({ content: [{ type: 'text', text: 'Réponse de test.' }] }), { status: 200 });
  }
  throw new Error('appel réseau inattendu : ' + url);
};

const compte = (await import('../netlify/functions/compte.js')).default;
const assistant = (await import('../netlify/functions/assistant.js')).default;
const visiteur = (await import('../netlify/functions/assistant-visiteur.js')).default;
const transfert = (await import('../netlify/functions/assistant-transfert.js')).default;
const { INFOS_VALIDEES } = await import('../netlify/functions/lib/assistant-infos.js');
const { promptVisiteur } = await import('../netlify/functions/assistant-visiteur.js');

const H = 'https://portail.formalys.test';
const post = (chemin, corps, { ip = '198.51.100.1', origin, cookie } = {}) => new Request(H + chemin, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-nf-client-connection-ip': ip, ...(origin ? { Origin: origin } : {}), ...(cookie ? { Cookie: cookie } : {}) },
  body: JSON.stringify(corps)
});
const reset = () => { appelsApi = []; globalThis.__mailsEnvoyes = []; };

await test('Informations validées : provision, délais, rejet, conservation, statut, associés', () => {
  for (const attendu of ['provision estimative', 'quelques jours ouvrés', 'redéposé sans frais', '5 ans', "pas un cabinet d'avocats", 'Job NDANDANI', 'Dylan BONDO TANDU', 'contact@formalysconseil.fr']) {
    assert(INFOS_VALIDEES.includes(attendu), `manque : ${attendu}`);
  }
  assert(!/capital|répartition des parts/.test(INFOS_VALIDEES.replace(/Tu ne donnes aucune autre information[^\n]*/, '')), 'aucune info sensible sur la société');
});

await test('Prompt visiteur : catalogue à jour, sans attestation de parution, sans donnée de dossier', () => {
  const p = promptVisiteur();
  assert(p.includes('Changement de président (130.00 € HT'), 'tarif à jour');
  assert(!/Attestation de parution/i.test(p), 'plus de pièce « attestation de parution »');
  assert(p.includes('NON connecté') && !/Réf\. /.test(p), 'aucun dossier dans le prompt visiteur');
});

await test('Visiteur : réponse, prompt limité, historique borné', async () => {
  reset();
  const r = await visiteur(post('/api/assistant-visiteur', { message: 'Combien coûte un changement de président ?', historique: Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', contenu: 'x' + i })) }, { origin: H }));
  assertEqual(r.status, 200);
  assertEqual((await r.json()).reponse, 'Réponse de test.');
  assertEqual(appelsApi.length, 1);
  assertEqual(appelsApi[0].max_tokens, 400);
  assertEqual(appelsApi[0].messages.length, 5, '4 échanges conservés + la question');
});

await test('Visiteur : plafond par visiteur (aucun appel API au-delà), un autre visiteur reste servi', async () => {
  reset();
  const ip = '198.51.100.77';
  assertEqual((await visiteur(post('/api/assistant-visiteur', { message: 'a' }, { ip }))).status, 200);
  assertEqual((await visiteur(post('/api/assistant-visiteur', { message: 'b' }, { ip }))).status, 200);
  const r = await visiteur(post('/api/assistant-visiteur', { message: 'c' }, { ip }));
  assertEqual(r.status, 429);
  assertEqual(appelsApi.length, 2, 'le 3e message ne déclenche aucun appel payant');
  assertEqual((await visiteur(post('/api/assistant-visiteur', { message: 'd' }, { ip: '198.51.100.78' }))).status, 200);
});

await test('Visiteur : autre origine refusée, message vide refusé, interrupteur OFF', async () => {
  reset();
  assertEqual((await visiteur(post('/api/assistant-visiteur', { message: 'x' }, { origin: 'https://pirate.example', ip: '198.51.100.90' }))).status, 403);
  assertEqual((await visiteur(post('/api/assistant-visiteur', { message: '   ' }, { ip: '198.51.100.91' }))).status, 400);
  process.env.ASSISTANT_VISITEUR = 'off';
  assertEqual((await visiteur(post('/api/assistant-visiteur', { message: 'x' }, { ip: '198.51.100.92' }))).status, 503);
  delete process.env.ASSISTANT_VISITEUR;
  assertEqual(appelsApi.length, 0, 'aucun appel API dans ces trois cas');
});

await test('Transfert visiteur : nom et e-mail exigés, mail interne avec Reply-To, 3 envois par jour', async () => {
  reset();
  const ip = '198.51.100.120';
  assertEqual((await transfert(post('/api/assistant-transfert', { nom: '', email: 'a@b.fr', message: 'Bonjour' }, { ip }))).status, 400);
  assertEqual((await transfert(post('/api/assistant-transfert', { nom: 'Léa', email: 'pas-un-mail', message: 'Bonjour' }, { ip }))).status, 400);
  assertEqual((await transfert(post('/api/assistant-transfert', { nom: 'Léa', email: 'lea@example.fr' }, { ip }))).status, 400, 'rien à transmettre');
  const r = await transfert(post('/api/assistant-transfert', { nom: 'Léa Martin', email: 'lea@example.fr', message: 'Je veux changer de président', historique: [{ role: 'user', contenu: 'Bonjour' }, { role: 'assistant', contenu: 'Réponse' }] }, { ip }));
  assertEqual(r.status, 200);
  const m = globalThis.__mailsEnvoyes[0];
  assertEqual(m.to, 'equipe@formalys.test');
  assertEqual(m.replyTo, 'lea@example.fr');
  assert(m.text.includes('VISITEUR') && m.text.includes('Je veux changer de président') && m.text.includes('Client : Bonjour'), 'contenu du mail');
  assertEqual((await transfert(post('/api/assistant-transfert', { nom: 'Léa', email: 'lea@example.fr', message: '2' }, { ip }))).status, 200);
  assertEqual((await transfert(post('/api/assistant-transfert', { nom: 'Léa', email: 'lea@example.fr', message: '3' }, { ip }))).status, 200);
  assertEqual((await transfert(post('/api/assistant-transfert', { nom: 'Léa', email: 'lea@example.fr', message: '4' }, { ip }))).status, 429);
});

await test('Transfert : un en-tête injecté dans le nom ne crée pas de ligne supplémentaire', async () => {
  reset();
  const r = await transfert(post('/api/assistant-transfert', { nom: 'Jean\r\nBcc: pirate@example.fr', email: 'jean@example.fr', message: 'Bonjour' }, { ip: '198.51.100.130' }));
  assertEqual(r.status, 200);
  assert(!/[\r\n]Bcc:/.test(globalThis.__mailsEnvoyes[0].subject), 'objet sans saut de ligne');
});

await test('Client connecté : assistant avec informations validées, transfert avec contexte', async () => {
  reset();
  const c = await compte(new Request(H + '/api/connexion', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifiant: 'admin', motDePasse: process.env.ADMIN_PASSWORD }) }));
  const cookie = (c.headers.get('set-cookie') || '').split(';')[0];
  assert(cookie, 'session ouverte');
  const r = await assistant(post('/api/assistant', { message: 'Comment fonctionne la provision ?' }, { cookie }));
  assertEqual(r.status, 200);
  assert(appelsApi[0].system.includes('provision estimative') && appelsApi[0].system.includes('DOSSIERS DE CET UTILISATEUR'), 'prompt client complet');
  const t = await transfert(post('/api/assistant-transfert', { message: 'Pouvez-vous me rappeler ?' }, { cookie }));
  assertEqual(t.status, 200);
  assert(globalThis.__mailsEnvoyes[0].text.includes('CLIENT connecté'), 'transfert d\'un client connecté');
  assertEqual((await assistant(post('/api/assistant', { message: 'x' }))).status, 401, 'sans session, l\'assistant client reste fermé');
});

resumer();
