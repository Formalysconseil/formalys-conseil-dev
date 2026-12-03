/* Mails du paiement en ligne (même charte que les autres e-mails). */
import { enveloppe, tableau, echapper } from './mails-souscription.js';
import { formaterEuros } from './commande.js';
import { urlSite } from './mails.js';

const lignesMontants = (c) => [
  ['Honoraires HT', formaterEuros(c.honorairesHT)],
  ['TVA 20 %', formaterEuros(c.tva)],
  ...(c.provision ? [['Provision frais officiels', formaterEuros(c.provision) + ' (régularisée au réel, hors TVA)']] : []),
  ['Total payé', formaterEuros(c.total)]
];

export function mailPaiementRecu({ prospect, commande, dossierReference }) {
  const prenom = String(prospect['Nom'] || '').split(' ')[0];
  const lien = urlSite() ? urlSite() + '/connexion.html?suite=%2F' : '';
  const ref = prospect['Référence'];
  const intro = 'Nous avons bien reçu votre paiement, merci. Votre dossier est ouvert : il ne reste qu\'à déposer vos pièces depuis votre espace.';
  const lignes = [['Commande', ref], ['Formalité', commande.libelle], ...lignesMontants(commande)];
  const suite = 'Une facture détaillée vous sera adressée à la fin de la formalité : les frais officiels y sont repris au réel et la provision déjà payée en est déduite.';
  return {
    to: prospect['E-mail'], subject: `Paiement reçu — FORMALYS CONSEIL (${ref})`,
    text: `Bonjour ${prenom},\n\n${intro}\n\n${lignes.map(([a, b]) => `${a} : ${b}`).join('\n')}\n\n${suite}${lien ? `\n\nAccéder à mon espace : ${lien}` : ''}\n\nL'équipe FORMALYS CONSEIL`,
    html: enveloppe('Paiement bien reçu',
      `<p style="margin:0 0 16px;">Bonjour ${echapper(prenom)},</p><p style="margin:0 0 16px;">${echapper(intro)}</p>${tableau(lignes.map(([a, b]) => [a, echapper(b)]))}` +
      `<p style="margin:0 0 16px;">${echapper(suite)}</p>` +
      (lien ? `<p style="margin:24px 0;"><a href="${echapper(lien)}" style="background:#9c7a3c;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:6px;font-weight:600;display:inline-block;">Accéder à mon espace</a></p>` : '') +
      '<p style="margin:16px 0 0;">L’équipe FORMALYS CONSEIL</p>')
  };
}

export function mailPaiementEquipe({ destinataire, prospect, commande, dossierId }) {
  const ref = prospect['Référence'];
  const consigne = dossierId ? 'Paiement confirmé par Stripe. Le dossier a été créé automatiquement.' : 'Paiement confirmé par Stripe. ACTION REQUISE : le dossier n\'a PAS pu être créé automatiquement.';
  const lignes = [['Commande', ref], ['Client', `${prospect['Nom'] || ''} <${prospect['E-mail'] || ''}>`], ['Société', prospect['Société'] || ''], ['Formalité', commande.libelle], ...lignesMontants(commande)];
  return {
    to: destinataire, replyTo: prospect['E-mail'], subject: `${dossierId ? '' : '[À traiter] '}Paiement reçu — ${prospect['Société'] || ref} (${ref})`,
    text: `${consigne}\n\n${lignes.map(([a, b]) => `${a} : ${b}`).join('\n')}`,
    html: enveloppe('Paiement reçu', `<p style="margin:0 0 16px;"><strong>${echapper(consigne)}</strong></p>${tableau(lignes.map(([a, b]) => [a, echapper(b)]))}`)
  };
}
