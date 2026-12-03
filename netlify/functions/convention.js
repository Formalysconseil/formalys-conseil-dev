/* GET /api/convention — convention-cadre en PDF (modèle sans données client), consultable
 * avant toute commande (obligation d'information, C. civ. art. 1127-1 et 4.2 de la Convention).
 * Route publique, lecture seule. */
import { genererContrat } from './lib/contrat.js';

export default async () => {
  const { pdf } = genererContrat({ modele: true, reference: 'MODELE', date: new Date(), formalite: { code: '', libelle: '', honoraires: 0 } });
  return new Response(pdf, { status: 200, headers: {
    'content-type': 'application/pdf', 'content-disposition': 'inline; filename="Convention-cadre-FORMALYS-CONSEIL.pdf"',
    'cache-control': 'public, max-age=3600' } });
};
export const config = { path: '/api/convention' };
