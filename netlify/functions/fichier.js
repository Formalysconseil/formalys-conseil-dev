/* GET /api/fichier?dossier=rec…&cle=pieces/rec…/… — télécharge une pièce stockée
 * sur Netlify Blobs. Droits revérifiés à chaque téléchargement : le salarié ne
 * voit que ses dossiers, le référent ceux de sa société, FORMALYS tout. */

import { gerer, ErreurHttp, exigerSession } from './lib/auth.js';
import { dossierAccessible, jsonListe, CHAMP_STOCKEES } from './lib/modele-dossier.js';
import { magasin } from './lib/stockage.js';
import { journaliser } from './lib/journal.js';

export default gerer(async (request) => {
  const u = await exigerSession(request);
  const url = new URL(request.url);
  const rec = await dossierAccessible(u, url.searchParams.get('dossier'));
  const cle = String(url.searchParams.get('cle') || '');
  const piece = jsonListe(rec.fields[CHAMP_STOCKEES]).find((p) => p.cle === cle);
  if (!piece || !cle.startsWith(`pieces/${rec.id}/`)) throw new ErreurHttp(404, 'introuvable', 'Fichier introuvable.');
  const flux = await (await magasin()).get(cle, { type: 'stream' });
  if (!flux) throw new ErreurHttp(404, 'introuvable', 'Fichier introuvable.');
  // Non attendu : la journalisation ne doit jamais retarder le téléchargement.
  journaliser('piece-telechargee', { acteur: u.identifiant || u.id, cible: rec.id, details: piece.nom });
  const nomAscii = piece.nom.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  const enLigne = /^(application\/pdf|image\/(png|jpe?g))$/.test(piece.mime) && url.searchParams.get('telecharger') !== '1';
  return new Response(flux, {
    headers: {
      'Content-Type': piece.mime || 'application/octet-stream',
      'Content-Disposition': `${enLigne ? 'inline' : 'attachment'}; filename="${nomAscii}"; filename*=UTF-8''${encodeURIComponent(piece.nom)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
});

export const config = { path: '/api/fichier' };
