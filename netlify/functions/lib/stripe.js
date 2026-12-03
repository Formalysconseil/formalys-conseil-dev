/* Client Stripe minimal (API REST, sans SDK : aucune dépendance de plus) et
 * vérification cryptographique des webhooks.
 *
 * Variables d'environnement (jamais côté navigateur) :
 *   STRIPE_SECRET_KEY      sk_test_… en test, sk_live_… en production
 *   STRIPE_WEBHOOK_SECRET  whsec_… (secret de signature du point de terminaison)
 * Sans STRIPE_SECRET_KEY, stripeConfigure() est faux et le parcours actuel
 * (convention + provision par virement) continue de fonctionner à l'identique.
 */
import { egaliteConstante } from './auth.js';

const enc = new TextEncoder();
export const stripeConfigure = () => /^sk_(test|live)_/.test(process.env.STRIPE_SECRET_KEY || '');
export const modeStripe = () => ((process.env.STRIPE_SECRET_KEY || '').startsWith('sk_live_') ? 'production' : 'test');

/* Encodage « form » imbriqué attendu par Stripe : a[b][0]=x */
export function encoderForm(objet, prefixe = '') {
  const paires = [];
  for (const [k, v] of Object.entries(objet)) {
    if (v === undefined || v === null || v === '') continue;
    const cle = prefixe ? `${prefixe}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((x, i) => {
      if (x && typeof x === 'object') paires.push(...encoderForm(x, `${cle}[${i}]`));
      else paires.push([`${cle}[${i}]`, String(x)]);
    });
    else if (typeof v === 'object') paires.push(...encoderForm(v, cle));
    else paires.push([cle, String(v)]);
  }
  return paires;
}

async function appeler(methode, chemin, params, { cleIdempotence } = {}) {
  const entetes = { Authorization: 'Bearer ' + process.env.STRIPE_SECRET_KEY, 'Stripe-Version': '2024-06-20' };
  let corps;
  if (methode === 'POST') {
    entetes['Content-Type'] = 'application/x-www-form-urlencoded';
    if (cleIdempotence) entetes['Idempotency-Key'] = cleIdempotence;
    corps = new URLSearchParams(encoderForm(params || {})).toString();
  }
  const rep = await globalThis.fetch('https://api.stripe.com/v1' + chemin, { method: methode, headers: entetes, body: corps });
  const donnees = await rep.json().catch(() => ({}));
  if (!rep.ok) {
    const e = new Error((donnees.error && donnees.error.message) || 'Erreur Stripe ' + rep.status);
    e.statut = rep.status; e.stripe = donnees.error || null;
    throw e;
  }
  return donnees;
}

/* Crée la session Checkout : trois lignes lisibles (honoraires HT, TVA, provision).
   Carte bancaire, Apple Pay et Google Pay sont proposés automatiquement par Checkout
   quand l'appareil les gère. Les montants viennent du calcul serveur. */
export function creerSessionCheckout({ commande, reference, email, origine, expireDans = 3600 }) {
  const lignes = [{ nom: `Honoraires — ${commande.libelle}` + (commande.remisePartenaire || commande.remisePromo ? ' (remise déduite)' : '') + ' (HT)', montant: commande.honorairesHT }, { nom: 'TVA 20 % sur honoraires', montant: commande.tva }, { nom: 'Provision pour frais officiels (greffe, annonce légale) — régularisée au réel, hors TVA', montant: commande.provision }]
    .filter((l) => l.montant > 0);
  return appeler('POST', '/checkout/sessions', {
    mode: 'payment',
    locale: 'fr',
    client_reference_id: reference,
    customer_email: email,
    line_items: lignes.map((l) => ({ quantity: 1, price_data: { currency: commande.devise, unit_amount: l.montant, product_data: { name: l.nom } } })),
    metadata: { reference, code: commande.code, total: String(commande.total) },
    payment_intent_data: { metadata: { reference }, description: `FORMALYS CONSEIL — ${commande.libelle} (${reference})` },
    expires_at: Math.floor(Date.now() / 1000) + Math.max(1800, expireDans),
    success_url: `${origine}/paiement-confirme.html?ref=${encodeURIComponent(reference)}`,
    cancel_url: `${origine}/paiement-confirme.html?ref=${encodeURIComponent(reference)}&annule=1`
  }, { cleIdempotence: `session-${reference}-${commande.total}-${Math.floor(Date.now() / 600000)}` });
}

export const recupererSession = (id) => appeler('GET', '/checkout/sessions/' + encodeURIComponent(id));
export const rembourser = ({ paymentIntent, montant, cle }) => appeler('POST', '/refunds', { payment_intent: paymentIntent, amount: montant }, { cleIdempotence: cle });

async function hmacHex(secret, texte) {
  const cle = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', cle, enc.encode(texte))), (o) => o.toString(16).padStart(2, '0')).join('');
}

/* Vérifie l'en-tête Stripe-Signature sur le corps BRUT. Tolérance 5 minutes (anti-rejeu).
   Renvoie l'événement, ou lève une Error. */
export async function verifierWebhook(corpsBrut, entete, secret = process.env.STRIPE_WEBHOOK_SECRET, maintenant = Date.now(), tolerance = 300) {
  if (!secret) throw new Error('STRIPE_WEBHOOK_SECRET absent : webhook refusé.');
  if (!entete) throw new Error('Signature absente.');
  const elements = Object.fromEntries(String(entete).split(',').map((p) => p.trim().split('=')).filter((p) => p.length === 2));
  const t = Number(elements.t);
  const signatures = String(entete).split(',').map((p) => p.trim()).filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
  if (!t || !signatures.length) throw new Error('Signature mal formée.');
  if (Math.abs(maintenant / 1000 - t) > tolerance) throw new Error('Signature trop ancienne (rejeu possible).');
  const attendue = await hmacHex(secret, `${t}.${corpsBrut}`);
  if (!signatures.some((s) => egaliteConstante(s, attendue))) throw new Error('Signature invalide.');
  return JSON.parse(corpsBrut);
}

/* Utilitaire de test : fabrique un en-tête de signature valide. */
export async function signerPourTest(corpsBrut, secret, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${await hmacHex(secret, `${t}.${corpsBrut}`)}`;
}
