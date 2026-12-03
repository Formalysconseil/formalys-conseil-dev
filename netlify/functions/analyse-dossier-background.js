/* Fonction « background » (jusqu'à 15 min, réponse immédiate 202) : analyse IA d'un dossier.
 * Appelée par le portail lui-même (dépôt d'un dossier, bouton « Analyser », fonction planifiée),
 * avec un jeton signé par SESSION_SECRET : personne d'autre ne peut la déclencher.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { obtenir, modifier, TABLES, MAGASIN_DOCUMENTS } from './lib/airtable.js';
import { versDossier } from './lib/modele-dossier.js';
import { magasin } from './lib/stockage.js';
import { analyserDossier, CHAMP_SYNTHESE } from './lib/synthese-ia.js';
import { secretSession } from './lib/auth.js';
import { urlSite } from './lib/mails.js';

export const jetonAnalyse = (id) => createHmac('sha256', secretSession()).update('analyse:' + id).digest('hex');
const jetonValide = (id, jeton) => {
  if (!secretSession() || !jeton) return false;
  const a = Buffer.from(jetonAnalyse(id)), b = Buffer.from(String(jeton));
  return a.length === b.length && timingSafeEqual(a, b);
};

/* Lance l'analyse en arrière-plan (réponse 202 attendue en moins d'une seconde). Ne lève jamais. */
export async function declencherAnalyse(id, origine = urlSite()) {
  try {
    if (!origine || !process.env.ANTHROPIC_API_KEY || process.env.MAIL_MODE === 'journal') return false;
    const r = await globalThis.fetch(`${origine}/.netlify/functions/analyse-dossier-background`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-formalys-jeton': jetonAnalyse(id) }, body: JSON.stringify({ id }),
      signal: AbortSignal.timeout(4000)
    });
    return r.status === 202 || r.ok;
  } catch (e) { console.warn('[analyse-dossier] déclenchement impossible :', e.message); return false; }
}

/* Corps du traitement (exporté pour les tests). */
export async function traiterAnalyse(id, appeler) {
  const rec = await obtenir(TABLES.dossiers(), id);
  if (!rec) return { ok: false, raison: 'dossier introuvable' };
  const d = versDossier(rec, { admin: true });
  const pieces = [];
  for (const p of d.pieces) {
    const octets = String(p.id).startsWith('pieces/') ? await (await magasin()).get(p.id, { type: 'arrayBuffer' }) : await (await magasin(MAGASIN_DOCUMENTS)).get(`${rec.id}/${p.id}`, { type: 'arrayBuffer' });
    if (octets) pieces.push({ piece: p, octets });
  }
  let synthese;
  try { synthese = await analyserDossier({ dossier: d, pieces, ...(appeler ? { appeler } : {}) }); }
  catch (e) { synthese = { erreur: e.message, date: new Date().toISOString(), pieces: d.pieces.map((p) => p.id) }; console.warn('[analyse-dossier] échec :', e.message); }
  await modifier(TABLES.dossiers(), id, { [CHAMP_SYNTHESE]: JSON.stringify(synthese) });
  return { ok: !synthese.erreur, synthese };
}

export default async (request) => {
  if (request.method !== 'POST') return new Response('', { status: 405 });
  const corps = await request.json().catch(() => ({}));
  const id = String(corps.id || '');
  if (!id || !jetonValide(id, request.headers.get('x-formalys-jeton'))) return new Response('', { status: 403 });
  await traiterAnalyse(id);
  return new Response('', { status: 202 });
};
