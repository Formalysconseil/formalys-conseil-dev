/* POST /api/stripe-webhook — confirmations de paiement signées par Stripe.
 *
 * Sécurité : signature vérifiée sur le corps brut (HMAC-SHA256, tolérance 5 min) ;
 * un événement déjà traité est ignoré (journal « stripe-evenements », écriture
 * atomique onlyIfNew) ; le montant payé doit être EXACTEMENT celui de la commande
 * enregistrée côté serveur (sinon : aucune activation, alerte à l'équipe).
 *
 * Après un paiement confirmé : commande « Payée », dossier créé automatiquement et
 * rattaché au compte du client (une seule fois par commande, même si Stripe renvoie
 * l'événement plusieurs fois), provision marquée reçue, mails client et équipe.
 * Si une étape secondaire échoue (mail, rattachement), le paiement reste acquis et
 * l'équipe est alertée : on ne renvoie une erreur 5xx à Stripe — qui retentera —
 * que si l'enregistrement du paiement lui-même a échoué.
 */
import { gerer, json, versUtilisateur } from './lib/auth.js';
import { lister, creer, modifier, formuleTexte, TABLES } from './lib/airtable.js';
import { verifierWebhook } from './lib/stripe.js';
import { magasin } from './lib/stockage.js';
import { consommerPromo, formaterEuros } from './lib/commande.js';
import { envoyerMail, adresseNotificationInterne } from './lib/smtp.js';
import { etapeParId } from './lib/catalogue.js';
import { nouvelleReference } from './dossiers.js';
import { mailPaiementRecu, mailPaiementEquipe } from './lib/mails-paiement.js';
import { prospectParReference, commandeEnregistree } from './paiement.js';

const aujourdhui = () => new Date().toISOString().slice(0, 10);

async function alerter(objet, texte) {
  console.error('[stripe-webhook] ' + objet + ' — ' + texte);
  const interne = adresseNotificationInterne();
  if (interne) await envoyerMail({ to: interne, subject: '[Paiement] ' + objet, text: texte }).catch(() => {});
}

/* Crée le dossier d'une commande payée (idempotent : le n° de dossier est mémorisé sur la commande). */
async function creerDossierDeCommande(prospect, commande, sessionId) {
  const f = prospect.fields;
  if (f['Dossier ID']) return { id: f['Dossier ID'], deja: true };
  const utilisateurs = await lister(TABLES.utilisateurs(), { formule: `LOWER({Email})=${formuleTexte(String(f['E-mail'] || '').toLowerCase())}` });
  const u = utilisateurs[0] ? versUtilisateur(utilisateurs[0]) : null;
  const maintenant = new Date().toISOString();
  const rec = await creer(TABLES.dossiers(), {
    'Référence': nouvelleReference(commande.code),
    'SIREN': String(f['SIREN'] || '').replace(/\s+/g, ''),
    'Dénomination': f['Société'] || '',
    'Forme sociale': f['Forme juridique'] || null,
    'Code formalité': commande.code,
    'Formalité': commande.libelle,
    'Honoraires HT': commande.honorairesHT / 100,
    ...(commande.catalogueHT !== commande.honorairesHT ? { 'Honoraires catalogue HT': commande.catalogueHT / 100 } : {}),
    'Statut': etapeParId('brouillon').libelle,
    'Client ID': u ? u.clientId : (f['Client ID'] || ''),
    'Client': u ? u.clientNom : (f['Société'] || ''),
    'Déposant ID': u ? u.id : '',
    'Déposant': u ? `${u.prenom} ${u.nom}`.trim() : String(f['Nom'] || ''),
    'Email déposant': f['E-mail'] || '',
    'Commentaire client': f['Message'] || '',
    // Paiement en ligne : honoraires TTC et provision sont déjà réglés.
    'Provision reçue le': aujourdhui(),
    'Provision payée': commande.provision / 100,
    'Acompte honoraires TTC': commande.honorairesTTC / 100,
    'Commande (référence)': f['Référence'],
    'Paiement Stripe': sessionId,
    'Créé le': maintenant,
    'Mis à jour le': maintenant,
    'Historique (JSON)': JSON.stringify([{ date: maintenant, auteur: 'FORMALYS CONSEIL', texte: `Commande ${f['Référence']} payée en ligne (${formaterEuros(commande.total)}). Dossier créé automatiquement.` }])
  });
  await modifier(TABLES.prospects(), prospect.id, { 'Dossier ID': rec.id });
  prospect.fields['Dossier ID'] = rec.id;
  return { id: rec.id, reference: rec.fields['Référence'], deja: false };
}

async function paiementConfirme(session) {
  const reference = (session.metadata && session.metadata.reference) || session.client_reference_id;
  const prospect = reference ? await prospectParReference(reference) : null;
  if (!prospect) return alerter('Paiement sans commande connue', `Session ${session.id}, référence « ${reference} », montant ${session.amount_total} c. À rapprocher à la main dans Stripe.`);
  const commande = commandeEnregistree(prospect);
  if (!commande) return alerter('Commande illisible', `Référence ${reference} : commande enregistrée absente ou incohérente. Paiement ${session.id} à vérifier.`);
  // Contrôle d'intégrité : le montant encaissé doit être celui calculé par le serveur.
  if (session.amount_total !== commande.total || String(session.currency).toLowerCase() !== commande.devise) {
    await modifier(TABLES.prospects(), prospect.id, { 'Statut paiement': 'Montant à vérifier', 'Session Stripe': session.id });
    return alerter('Montant incohérent', `Référence ${reference} : Stripe a encaissé ${session.amount_total} ${session.currency}, la commande attend ${commande.total} ${commande.devise}. Dossier NON créé.`);
  }
  if (prospect.fields['Statut paiement'] === 'Payé' && prospect.fields['Dossier ID']) return;

  // 1) Le paiement lui-même : si ceci échoue, on laisse Stripe retenter (erreur propagée).
  await modifier(TABLES.prospects(), prospect.id, {
    'Statut paiement': 'Payé', 'Payé le': new Date().toISOString(), 'Session Stripe': session.id,
    'Payment intent': typeof session.payment_intent === 'string' ? session.payment_intent : '',
    'Montant payé (centimes)': session.amount_total, Statut: 'Commande payée'
  });
  // 2) Le reste ne remet jamais le paiement en cause.
  let dossier = null;
  try { dossier = await creerDossierDeCommande(prospect, commande, session.id); }
  catch (e) { await alerter('Dossier non créé après paiement', `Référence ${reference} : ${e.message}. Créez-le à la main.`); }
  try { await consommerPromo(commande.promoCode); } catch (e) { /* journalisé dans consommerPromo */ }
  try { await envoyerMail(mailPaiementRecu({ prospect: prospect.fields, commande, dossierReference: dossier && dossier.reference })); }
  catch (e) { await alerter('Mail de confirmation non envoyé', `Référence ${reference} : ${e.message}`); }
  const interne = adresseNotificationInterne();
  if (interne) await envoyerMail(mailPaiementEquipe({ destinataire: interne, prospect: prospect.fields, commande, dossierId: dossier && dossier.id })).catch(() => {});
}

async function statutSimple(session, statut) {
  const reference = (session.metadata && session.metadata.reference) || session.client_reference_id;
  const prospect = reference ? await prospectParReference(reference) : null;
  if (!prospect || prospect.fields['Statut paiement'] === 'Payé') return;
  await modifier(TABLES.prospects(), prospect.id, { 'Statut paiement': statut });
}

async function remboursement(charge) {
  const pi = typeof charge.payment_intent === 'string' ? charge.payment_intent : '';
  const trouves = pi ? await lister(TABLES.prospects(), { formule: `{Payment intent}=${formuleTexte(pi)}` }) : [];
  const p = trouves[0];
  if (!p) return alerter('Remboursement sans commande connue', `Charge ${charge.id}, montant remboursé ${charge.amount_refunded} c.`);
  const total = Number(p.fields['Montant payé (centimes)']) || 0;
  const rembourse = charge.amount_refunded || 0;
  await modifier(TABLES.prospects(), p.id, { 'Remboursé (centimes)': rembourse, 'Statut paiement': rembourse >= total ? 'Remboursé' : 'Partiellement remboursé' });
  await alerter(rembourse >= total ? 'Remboursement total' : 'Remboursement partiel', `Commande ${p.fields['Référence']} : ${formaterEuros(rembourse)} remboursés sur ${formaterEuros(total)}. Pensez à émettre l'avoir correspondant et à clôturer le dossier si besoin.`);
}

/* Traite un événement DÉJÀ vérifié. Exporté pour les tests. */
export async function traiterEvenement(evt) {
  const o = evt.data && evt.data.object;
  switch (evt.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      if (o.payment_status === 'paid') await paiementConfirme(o);
      else await statutSimple(o, 'En attente de confirmation bancaire');
      break;
    case 'checkout.session.expired': await statutSimple(o, 'Expiré'); break;
    case 'checkout.session.async_payment_failed': await statutSimple(o, 'Échoué'); break;
    case 'charge.refunded': await remboursement(o); break;
    default: break;
  }
}

export default gerer(async (request) => {
  if (request.method !== 'POST') return json({ message: 'Méthode non autorisée.' }, 405);
  const brut = await request.text();
  let evt;
  try { evt = await verifierWebhook(brut, request.headers.get('stripe-signature')); }
  catch (e) { return json({ message: 'Signature refusée.' }, 400); }

  // Idempotence : réception multiple du même événement → un seul traitement.
  const journal = await magasin('stripe-evenements');
  const premiere = await journal.setJSON(evt.id, { type: evt.type, recuLe: new Date().toISOString(), etat: 'en cours' }, { onlyIfNew: true });
  if (premiere && premiere.modified === false) {
    const ancien = await journal.get(evt.id, { type: 'json' });
    if (ancien && ancien.etat === 'traite') return json({ recu: true, doublon: true });
    // « en cours » depuis plus de 2 minutes : traitement précédent interrompu, on reprend (les étapes sont idempotentes).
    if (ancien && Date.now() - Date.parse(ancien.recuLe) < 120000) return json({ recu: true, doublon: true });
  }
  try {
    await traiterEvenement(evt);
    await journal.setJSON(evt.id, { type: evt.type, recuLe: new Date().toISOString(), etat: 'traite' });
    return json({ recu: true });
  } catch (e) {
    console.error('[stripe-webhook] échec, Stripe retentera :', e.message);
    await journal.setJSON(evt.id, { type: evt.type, recuLe: '1970-01-01T00:00:00Z', etat: 'echec', erreur: String(e.message).slice(0, 300) }).catch(() => {});
    return json({ message: 'Traitement échoué, nouvelle tentative attendue.' }, 500);
  }
});

export const config = { path: '/api/stripe-webhook' };
