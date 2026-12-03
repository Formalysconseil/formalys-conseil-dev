/* GET /api/catalogue — formalités (grille tarifaire), étapes de suivi, types
 * de pièces. Source unique partagée par l'espace client et le back-office.
 * Données non sensibles (la grille tarifaire est publique) : pas de session requise.
 */
import { smtpConfigure } from './lib/smtp.js';
import { FORMALITES, ETAPES, JALONS, TYPES_PIECES, TYPES_FINAUX, ROLES, GRILLE_VALIDITE, MODELES_MESSAGES, TAILLE_MAX_PIECE, TAILLE_MORCEAU, TAILLE_MAX_FINAL, EXTENSIONS_ACCEPTEES } from './lib/catalogue.js';

export default async () => new Response(JSON.stringify({
  formalites: FORMALITES, etapes: ETAPES, jalons: JALONS, modelesMessages: MODELES_MESSAGES, courrielActif: smtpConfigure(), typesPieces: TYPES_PIECES, typesFinaux: TYPES_FINAUX, roles: ROLES,
  grilleValidite: GRILLE_VALIDITE, tailleMaxPiece: TAILLE_MAX_PIECE, tailleMorceau: TAILLE_MORCEAU, tailleMaxFinal: TAILLE_MAX_FINAL, extensions: EXTENSIONS_ACCEPTEES
}), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export const config = { path: '/api/catalogue' };
