/* GET /api/paiement — paiement en ligne d'une commande (Stripe Checkout).
 *
 *   ?jeton=…      lien personnel reçu à la souscription (valable 30 jours) : le serveur
 *                 relit la commande ENREGISTRÉE (jamais un prix venu du navigateur),
 *                 crée une session Stripe Checkout et redirige (303) vers la page de
 *                 paiement hébergée par Stripe. Les données bancaires ne transitent
 *                 jamais par FORMALYS.
 *   ?statut=1&ref=… état du paiement d'une commande (pour la page de confirmation).
 *                 Réponse volontairement minimale : { statut }.
 *
 * La redirection de retour de Stripe n'est JAMAIS une preuve de paiement : seule la
 * confirmation signée du webhook (/api/stripe-webhook) marque une commande « Payé ».
 */
import { gerer, json, ErreurHttp, secretSession } from './lib/auth.js';
import { lister, modifier, formuleTexte, TABLES } from './lib/airtable.js';
import { lireJeton } from '../lib/session.js';
import { creerSessionCheckout, stripeConfigure } from './lib/stripe.js';
import { urlSite } from './lib/mails.js';

export const prospectParReference = async (reference) => (await lister(TABLES.prospects(), { formule: `{Référence}=${formuleTexte(reference)}` }))[0] || null;

/* Commande enregistrée au moment de la souscription (instantané : un changement de tarif
   ultérieur ne la modifie jamais). On vérifie sa cohérence arithmétique avant de payer. */
export function commandeEnregistree(rec) {
  let c = null;
  try { c = JSON.parse((rec.fields || {})['Commande (JSON)'] || 'null'); } catch (e) { c = null; }
  if (!c || !Number.isInteger(c.total) || c.total <= 0) return null;
  if (c.honorairesHT + c.tva + c.provision !== c.total) return null;
  if (rec.fields['Montant total (centimes)'] !== c.total) return null;
  return c;
}

export default gerer(async (request) => {
  const url = new URL(request.url);
  if (url.searchParams.get('statut')) {
    const ref = String(url.searchParams.get('ref') || '').slice(0, 40);
    const rec = ref ? await prospectParReference(ref) : null;
    return json({ statut: rec ? String(rec.fields['Statut paiement'] || 'À payer') : 'inconnu' });
  }

  const retour = (code) => new Response(null, { status: 303, headers: { Location: `/paiement-confirme.html?erreur=${code}` } });
  if (!stripeConfigure()) return retour('indisponible');
  const charge = await lireJeton(url.searchParams.get('jeton') || '', secretSession());
  if (!charge || charge.t !== 'paiement' || !charge.ref) return retour('lien');

  const rec = await prospectParReference(charge.ref);
  if (!rec) return retour('lien');
  if (rec.fields['Statut paiement'] === 'Payé') return new Response(null, { status: 303, headers: { Location: `/paiement-confirme.html?ref=${encodeURIComponent(charge.ref)}` } });
  const commande = commandeEnregistree(rec);
  if (!commande) return retour('commande');

  try {
    const origine = urlSite() || url.origin;
    const session = await creerSessionCheckout({ commande, reference: charge.ref, email: rec.fields['E-mail'], origine });
    await modifier(TABLES.prospects(), rec.id, { 'Session Stripe': session.id, 'Statut paiement': 'En attente de paiement' });
    return new Response(null, { status: 303, headers: { Location: session.url } });
  } catch (e) {
    console.error('[paiement] session Stripe :', e.message);
    return retour('stripe');
  }
});

export const config = { path: '/api/paiement' };
