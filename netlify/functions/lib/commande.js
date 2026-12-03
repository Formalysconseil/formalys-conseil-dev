/* Calcul d'une commande, en CENTIMES ENTIERS, côté serveur uniquement.
 *
 * Le navigateur n'envoie jamais un prix : il envoie un code de formalité (et
 * éventuellement un code promo), le serveur recalcule tout à partir du
 * catalogue. Les tarifs du catalogue peuvent être surchargés SANS toucher au
 * code (magasin « tarifs », géré par l'admin) ; les codes promotionnels vivent
 * dans le magasin « promos ».
 *
 * Structure d'une commande :
 *   honoraires HT (catalogue ou surcharge, moins promo)
 *   + TVA 20 % sur les honoraires
 *   + provision pour frais officiels (TTC, estimée, régularisée au réel sur la
 *     facture finale : les frais officiels sont refacturés sans marge, hors TVA)
 *   = total à payer
 */
import { formaliteParCode, provisionPour } from './catalogue.js';
import { magasin } from './stockage.js';

export const TVA_TAUX = 0.2;
export const centimes = (euros) => Math.round(Number(euros) * 100);
export const euros = (c) => c / 100;
export const formaterEuros = (c) => (c / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

/* Surcharge de tarif : { honoraires?: nombre en €, actif?: booléen } par code de formalité. */
export async function surcharges() {
  try {
    const m = await magasin('tarifs');
    return (await m.get('surcharges', { type: 'json' })) || {};
  } catch (e) { console.warn('[commande] surcharges indisponibles :', e.message); return {}; }
}

export const normaliserCode = (c) => String(c || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 40);

/* Vérifie un code promo. Renvoie { promo } ou { erreur }. N'incrémente rien : l'usage
   n'est compté qu'une fois le paiement confirmé par Stripe (consommerPromo). */
export async function verifierPromo(codeBrut, maintenant = Date.now()) {
  const code = normaliserCode(codeBrut);
  if (!code) return { promo: null };
  let p = null;
  try { p = await (await magasin('promos')).get(code, { type: 'json' }); } catch (e) { p = null; }
  if (!p || p.actif === false) return { erreur: "Ce code promotionnel n'existe pas ou n'est plus actif." };
  if (p.debut && Date.parse(p.debut) > maintenant) return { erreur: "Ce code promotionnel n'est pas encore valable." };
  if (p.fin && Date.parse(p.fin) + 86400000 <= maintenant) return { erreur: 'Ce code promotionnel a expiré.' };
  if (p.maxUtilisations && (p.utilisations || 0) >= p.maxUtilisations) return { erreur: "Ce code promotionnel a atteint son nombre maximal d'utilisations." };
  if (!['pourcent', 'montant'].includes(p.type) || !(p.valeur > 0)) return { erreur: "Ce code promotionnel n'est pas valide." };
  return { promo: { ...p, code } };
}

/* Compte une utilisation (appelé une seule fois par paiement confirmé : l'idempotence
   est garantie en amont par le journal des événements Stripe). */
export async function consommerPromo(code) {
  if (!code) return;
  try {
    const m = await magasin('promos');
    const p = await m.get(normaliserCode(code), { type: 'json' });
    if (p) await m.setJSON(normaliserCode(code), { ...p, utilisations: (p.utilisations || 0) + 1 });
  } catch (e) { console.warn('[commande] promo non décomptée :', e.message); }
}

/* Calcule la commande. Lève une Error (message affichable) si la formalité n'est pas
   commandable en ligne (inconnue, désactivée ou sur devis). */
export async function calculerCommande({ code, promoCode, remisePourcent = 0, maintenant = Date.now() }) {
  const f = formaliteParCode(code);
  if (!f) throw new Error('Formalité inconnue.');
  const s = (await surcharges())[f.code] || {};
  if (s.actif === false) throw new Error("Cette formalité n'est pas disponible à la commande en ligne.");
  const honoraires = typeof s.honoraires === 'number' ? s.honoraires : f.honoraires;
  if (typeof honoraires !== 'number') throw new Error('Cette formalité est sur devis : elle ne se règle pas en ligne.');

  const catalogueHT = centimes(honoraires);
  let remisePartenaire = remisePourcent > 0 && remisePourcent <= 50 ? Math.round(catalogueHT * remisePourcent / 100) : 0;
  let apresRemise = catalogueHT - remisePartenaire;

  const v = await verifierPromo(promoCode, maintenant);
  if (v.erreur) { const e = new Error(v.erreur); e.promo = true; throw e; }
  let remisePromo = 0;
  if (v.promo) {
    remisePromo = v.promo.type === 'pourcent' ? Math.round(apresRemise * Math.min(v.promo.valeur, 100) / 100) : Math.min(centimes(v.promo.valeur), apresRemise);
  }
  const honorairesHT = apresRemise - remisePromo;
  const tva = Math.round(honorairesHT * TVA_TAUX);
  const prov = provisionPour(f.code);
  const provision = typeof prov === 'number' && prov > 0 ? centimes(prov) : 0;
  const total = honorairesHT + tva + provision;
  return {
    code: f.code, libelle: f.libelle, catalogueHT, remisePartenaire, remisePromo, promoCode: v.promo ? v.promo.code : '',
    honorairesHT, tva, honorairesTTC: honorairesHT + tva, provision, total, devise: 'eur'
  };
}
