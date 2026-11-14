/* API de lecture pour un système tiers (logiciel de facturation, ERP,
 * tableau de bord interne...) qui a besoin de connaître l'état des dossiers
 * sans qu'un humain se connecte au portail. Complément en lecture au
 * webhook sortant (lib/webhook.js), qui lui notifie en temps réel ; cette
 * route sert plutôt à interroger ou resynchroniser à la demande.
 *
 *   GET /api/externe/dossiers
 *       En-tête requis : X-Api-Key: <FORMALYS_API_EXTERNE_CLE>
 *       Paramètres optionnels :
 *         client   -> id Airtable du client (recXXXXXXXXXXXXXX), limite aux
 *                     dossiers de cette société
 *         statut   -> un des statuts internes (voir catalogue.js), limite à ce statut
 *         depuis   -> date ISO ; ne renvoie que les dossiers mis à jour depuis
 *
 * Désactivée par défaut (404) tant que FORMALYS_API_EXTERNE_CLE n'est pas
 * définie dans les variables d'environnement Netlify — aucune route ouverte
 * involontairement. Jamais les pièces jointes, jamais les coordonnées
 * personnelles d'un tiers : uniquement ce qui sert à rapprocher un dossier
 * côté système externe (référence, société, statut, honoraires, dates).
 */
import { lister, formuleTexte, TABLES } from './lib/airtable.js';
import { gerer, json, ErreurHttp, egaliteConstante } from './lib/auth.js';
import { versDossier } from './lib/modele-dossier.js';

export const apiExterneConfiguree = () => !!process.env.FORMALYS_API_EXTERNE_CLE;

function exigerCle(request) {
  const attendue = process.env.FORMALYS_API_EXTERNE_CLE;
  if (!attendue) throw new ErreurHttp(404, 'introuvable', 'Route non disponible.');
  const fournie = request.headers.get('x-api-key') || '';
  if (!fournie || !egaliteConstante(fournie, attendue)) {
    throw new ErreurHttp(401, 'cle-invalide', "Clé d'API manquante ou invalide (en-tête X-Api-Key).");
  }
}

/* Vue volontairement restreinte, alignée sur celle du webhook sortant :
   rien qui identifie une personne physique (le déposant n'est pas inclus),
   seulement ce qui décrit le dossier et sa société. */
function vueExterne(d) {
  return {
    reference: d.reference, formalite: d.formalite, codeFormalite: d.codeFormalite,
    denomination: d.denomination, siren: d.siren, statut: d.statut, statutLibelle: d.statutLibelle,
    clientId: d.clientId, clientNom: d.clientNom, honoraires: d.honoraires, numeroInpi: d.numeroInpi,
    creeLe: d.creeLe, deposeLe: d.deposeLe, misAJourLe: d.misAJourLe
  };
}

async function listerDossiersExterne(request) {
  exigerCle(request);
  const url = new URL(request.url);
  const client = url.searchParams.get('client');
  const statut = url.searchParams.get('statut');
  const depuis = url.searchParams.get('depuis');

  const recs = await lister(TABLES.dossiers(), client ? { formule: `{Client ID}=${formuleTexte(client)}` } : {});
  let dossiers = recs.map((r) => versDossier(r, { admin: true }));
  if (statut) dossiers = dossiers.filter((d) => d.statut === statut);
  if (depuis) {
    const seuil = new Date(depuis).getTime();
    if (!Number.isNaN(seuil)) dossiers = dossiers.filter((d) => new Date(d.misAJourLe || d.deposeLe || d.creeLe).getTime() >= seuil);
  }
  return json({ dossiers: dossiers.map(vueExterne) });
}

export default gerer(async (request) => {
  const url = new URL(request.url);
  if (url.pathname === '/api/externe/dossiers' && request.method === 'GET') return listerDossiersExterne(request);
  throw new ErreurHttp(404, 'introuvable', 'Route inconnue.');
});

export const config = { path: '/api/externe/dossiers' };
