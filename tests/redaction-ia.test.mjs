import { test, assertEqual, assert, resumer } from './helpers.mjs';
process.env.ANTHROPIC_API_KEY = 'cle-test';
const { rediger } = await import('../netlify/functions/lib/redaction-ia.js');
const faux = (t) => async (u, o) => ({ ok: true, json: async () => ({ content: [{ type: 'text', text: t }] }), o });
const d = { formalite: 'Nomination', denomination: 'AYOMI', statut: 'attente', pieces: [{ type: 'PV', nom: 'pv.pdf', controle: { etat: 'ko', motif: 'Non signé' } }] };
await test('Brouillon de demande de pièces', async () => { assertEqual(await rediger({ mode: 'demande-pieces', dossier: d, appeler: faux('Bonjour, merci de signer le PV.') }), 'Bonjour, merci de signer le PV.'); });
await test('Rejet ou réponse sans texte : refusé', async () => {
  for (const mode of ['rejet', 'reponse']) { let m = ''; try { await rediger({ mode, dossier: d, appeler: faux('x') }); } catch (e) { m = e.message; } assert(m.length > 5, mode); }
});
await test('Erreur API : message clair', async () => {
  let m = ''; try { await rediger({ mode: 'resume-client', dossier: d, appeler: async () => ({ ok: false, status: 500, json: async () => ({}) }) }); } catch (e) { m = e.message; } assert(/indisponible/.test(m));
});
resumer();
