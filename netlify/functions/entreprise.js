/* GET /api/entreprise?siren=123456789 — dénomination officielle d'une
 * société, pour confirmer au salarié qu'il a saisi le bon SIREN. */
import { gerer, json, ErreurHttp, exigerSession } from './lib/auth.js';
import { rechercherSiren, sirenValide, nettoyerSiren } from './lib/siren.js';

export default gerer(async (request) => {
  await exigerSession(request);
  const siren = nettoyerSiren(new URL(request.url).searchParams.get('siren'));
  if (!sirenValide(siren)) throw new ErreurHttp(400, 'siren', 'SIREN invalide (9 chiffres, clé de contrôle incorrecte).');
  const e = await rechercherSiren(siren);
  if (!e) return json({ trouve: false, siren });
  return json({ trouve: true, ...e });
});

export const config = { path: '/api/entreprise' };
