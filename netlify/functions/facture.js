/* GET /api/facture?dossier=rec… — facture du dossier en PDF.
 * FORMALYS (admin) : tous les dossiers ; client : ses dossiers seulement (droits revérifiés).
 * Exige un n° de facture et une date, saisis dans l'onglet « Facturation » du dossier. */
import { gerer, ErreurHttp, exigerSession } from './lib/auth.js';
import { dossierAccessible, versDossier } from './lib/modele-dossier.js';
import { genererFacture } from './lib/facture.js';
import { journaliser } from './lib/journal.js';

export default gerer(async (request) => {
  const u = await exigerSession(request);
  const url = new URL(request.url);
  const rec = await dossierAccessible(u, url.searchParams.get('dossier'));
  const d = versDossier(rec, { admin: u.role === 'admin' });
  if (!d.numeroFacture || !d.factureLe) throw new ErreurHttp(u.role === 'admin' ? 400 : 404, 'facture', u.role === 'admin' ? "Renseignez d'abord le n° de facture et la date dans l'onglet Facturation, puis enregistrez." : "La facture n'est pas encore disponible.");
  if (!d.honoraires && d.honoraires !== 0) throw new ErreurHttp(400, 'facture', 'Honoraires du dossier manquants.');
  const { pdf } = genererFacture({ dossier: d });
  journaliser('facture-generee', { acteur: u.identifiant || u.id, cible: rec.id, details: d.numeroFacture });
  const nom = ('Facture-' + d.numeroFacture + '.pdf').replace(/[^A-Za-z0-9._-]/g, '_');
  return new Response(pdf, { headers: {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `inline; filename="${nom}"`,
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff'
  } });
});

export const config = { path: '/api/facture' };
