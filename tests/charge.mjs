/* Simulation de charge (hors suite automatique : node tests/charge.mjs).
 * Utilise le VRAI moteur Netlify Blobs de lib/airtable.js sur un magasin
 * en mémoire auquel on ajoute une latence réseau réaliste, pour mesurer
 * ce que coûte une lecture de table quand elle grossit. */
import * as stockage from '../netlify/functions/lib/stockage.js';
const LAT_GET = +(process.env.LAT_GET || 40), LAT_LIST = +(process.env.LAT_LIST || 100);
const dort = (ms) => new Promise((r) => setTimeout(r, ms));
const base = stockage.magasinMemoire();
let nGet = 0;
const lent = {
  async list({ prefix }) { await dort(LAT_LIST); return { blobs: [...base._map.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
  async get(k, o) { nGet++; await dort(LAT_GET); return base.get(k, o); },
  async setJSON(k, v) { await dort(LAT_GET); return base.setJSON(k, v); },
  async delete(k) { base._map.delete(k); }
};
stockage.definirStockageTest('donnees', lent);
const { lister, creer } = await import('../netlify/functions/lib/airtable.js');
const remplir = (n) => { base._map.clear(); for (let i = 0; i < n; i++) base._map.set('Dossiers/rec' + i, { json: { id: 'rec' + i, createdTime: new Date().toISOString(), fields: { 'Référence': 'FC-' + i, 'Statut': 'Dossier reçu', 'Client': 'cli' + (i % 50) } } }); };
const mesure = async (n, conc) => {
  remplir(n); nGet = 0; const t = performance.now();
  await Promise.all(Array.from({ length: conc }, () => lister('Dossiers', { formule: '{Client}="cli3"' })));
  return { ms: Math.round(performance.now() - t), lectures: nGet };
};
console.log(`Latence simulée : ${LAT_GET} ms par lecture, ${LAT_LIST} ms par listage\n`);
console.log('dossiers | 1 requête (ms) | 20 simultanées (ms) | lectures Blobs pour 20');
for (const n of [100, 500, 1000, 2000, 3000]) {
  const a = await mesure(n, 1), b = await mesure(n, 20);
  console.log(String(n).padStart(8), '|', String(a.ms).padStart(14), '|', String(b.ms).padStart(19), '|', b.lectures);
}
