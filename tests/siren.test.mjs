/* Recherche par SIREN : relais vers l'annuaire officiel (simulé), forme déduite, repli si indisponible. */
import { test, assertEqual, assert, resumer } from './helpers.mjs';
import { definirStockageTest, magasinMemoire } from '../netlify/functions/lib/stockage.js';
definirStockageTest('souscription-limite', magasinMemoire());

let mode = 'ok';
globalThis.fetch = async (entree) => {
  const url = new URL(typeof entree === 'string' ? entree : entree.url);
  if (url.hostname !== 'recherche-entreprises.api.gouv.fr') throw new Error('appel inattendu : ' + url);
  if (mode === 'panne') return new Response('boom', { status: 500 });
  const q = url.searchParams.get('q');
  const res = q === '104941323' ? [{ siren: '104941323', nom_complet: 'FORMALYS CONSEIL', nom_raison_sociale: 'FORMALYS CONSEIL', nature_juridique: '5710', etat_administratif: 'A', siege: { adresse: '173 RUE DE COURCELLES 75017 PARIS' } }]
    : q === '552100554' ? [{ siren: '552100554', nom_complet: 'ANCIENNE SA', nature_juridique: '5599', etat_administratif: 'C', siege: {} }] : [];
  return new Response(JSON.stringify({ results: res }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};
const siren = (await import('../netlify/functions/siren.js')).default;
const appel = (n) => siren(new Request('http://localhost/api/siren?numero=' + encodeURIComponent(n), { headers: { 'x-nf-client-connection-ip': '203.0.113.77' } }));

await test('SIREN connu : dénomination et forme retrouvées', async () => {
  const c = await (await appel('104 941 323')).json();
  assertEqual(c.trouve, true); assertEqual(c.denomination, 'FORMALYS CONSEIL'); assertEqual(c.forme, 'SAS'); assertEqual(c.active, true);
});
await test('Société radiée : signalée inactive, forme SA', async () => {
  const c = await (await appel('552100554')).json(); assertEqual(c.active, false); assertEqual(c.forme, 'SA');
});
await test('SIREN inconnu : trouve = false', async () => { assertEqual((await (await appel('999999999')).json()).trouve, false); });
await test('SIREN mal formé : 400', async () => { assertEqual((await appel('123')).status, 400); });
await test('Annuaire en panne : réponse « indisponible », pas d\'erreur', async () => {
  mode = 'panne'; const r = await appel('104941323'); assertEqual(r.status, 200); assertEqual((await r.json()).indisponible, true); mode = 'ok';
});
resumer();
