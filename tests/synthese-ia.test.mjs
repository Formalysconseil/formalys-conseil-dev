import { test, assertEqual, assert, resumer } from './helpers.mjs';
import { installer } from './airtable-simule.mjs';
process.env.SESSION_SECRET = 'secret-de-test-suffisamment-long-0123456789';
process.env.MAIL_MODE = 'journal'; process.env.SITE_URL = 'https://portail.formalys.test'; process.env.ANTHROPIC_API_KEY = 'cle-test';
installer();
const stockage = await import('../netlify/functions/lib/stockage.js');
stockage.definirStockageTest(stockage.magasinMemoire());
const { analyserDossier, nettoyerSynthese } = await import('../netlify/functions/lib/synthese-ia.js');
const { dossiersAAnalyser } = await import('../netlify/functions/analyse-auto.js');
const { jetonAnalyse } = await import('../netlify/functions/analyse-dossier-background.js');
const bg = (await import('../netlify/functions/analyse-dossier-background.js')).default;

await test('Nettoyage : champs vides retirés, gravité inconnue → attention', () => {
  const s = nettoyerSynthese({ resume: ' ok ', prochaine_action: 'x', priorite: 'urgent', incoherences: [{ gravite: '?', texte: 'a' }, { texte: '' }], manquants: ['m', ''], donnees: { personne: { nom: 'DUPONT', prenoms: '' } } });
  assertEqual(s.priorite, 'normale'); assertEqual(s.incoherences.length, 1); assertEqual(s.incoherences[0].gravite, 'attention'); assertEqual(s.manquants.length, 1); assertEqual(Object.keys(s.donnees.personne).join(), 'nom');
});
await test('Analyse multi-pièces : un seul appel, PDF + image, résultat structuré', async () => {
  let appels = 0, corps;
  const faux = async (url, o) => { appels++; corps = JSON.parse(o.body); return { ok: true, json: async () => ({ content: [{ type: 'tool_use', input: { resume: 'Nomination.', prochaine_action: 'Déposer.', priorite: 'haute', incoherences: [{ gravite: 'bloquant', texte: 'Noms différents' }], manquants: [], donnees: { personne: { nom: 'MARTIN' } } } }] }) }; };
  const pieces = [{ piece: { id: 'a', nom: 'pv.pdf', type: 'PV' }, octets: Buffer.from('%PDF x') }, { piece: { id: 'b', nom: 'id.png', type: 'Identité' }, octets: Buffer.from('png') }, { piece: { id: 'c', nom: 'x.docx', type: 'Autre' }, octets: Buffer.from('w') }];
  const r = await analyserDossier({ dossier: { formalite: 'Nomination', codeFormalite: '03b', statut: 'recu', denomination: 'AYOMI' }, pieces, appeler: faux });
  assertEqual(appels, 1); assertEqual(r.priorite, 'haute'); assertEqual(r.donnees.personne.nom, 'MARTIN'); assertEqual(r.pieces.length, 2); assertEqual(r.ignorees[0], 'x.docx');
  assertEqual(corps.tool_choice.name, 'rendre_synthese');
});
await test('Sans pièce lisible ou erreur API : message clair', async () => {
  let m = ''; try { await analyserDossier({ dossier: {}, pieces: [{ piece: { id: 'c', nom: 'x.docx' }, octets: Buffer.from('w') }] }); } catch (e) { m = e.message; } assert(/lisible/.test(m));
  m = ''; try { await analyserDossier({ dossier: {}, pieces: [{ piece: { id: 'a', nom: 'a.pdf' }, octets: Buffer.from('%PDF') }], appeler: async () => ({ ok: false, status: 529, json: async () => ({ error: { message: 'surcharge' } }) }) }); } catch (e) { m = e.message; } assert(/surcharge/.test(m));
});
await test('Sélection automatique : sans synthèse ou pièces nouvelles, pas d\'acharnement après erreur', () => {
  const d = (id, statut, pieces, syn) => ({ id, statut, pieces: pieces.map((p) => ({ id: p })), syntheseIA: syn, deposeLe: id });
  const r = dossiersAAnalyser([d('1', 'recu', ['a'], null), d('2', 'recu', ['a'], { pieces: ['a'] }), d('3', 'recu', ['a', 'b'], { pieces: ['a'] }), d('4', 'recu', ['a'], { erreur: 'x' }), d('5', 'valide', ['a'], null), d('6', 'recu', [], null)]);
  assertEqual(r.map((x) => x.id).join(), '1,3');
});
await test('Fonction d\'arrière-plan : jeton obligatoire', async () => {
  const mauvais = await bg(new Request('https://x/', { method: 'POST', headers: { 'x-formalys-jeton': 'faux' }, body: JSON.stringify({ id: 'rec1' }) }));
  assertEqual(mauvais.status, 403);
  assert(jetonAnalyse('rec1') !== jetonAnalyse('rec2'));
});
resumer();
