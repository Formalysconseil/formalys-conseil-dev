/* Émission de la facture d'un dossier : numérotation chronologique sans trou ni doublon,
 * PDF aux couleurs du site, envoi automatique par e-mail (copie cachée incluse).
 *
 * Modèle de paiement : FORMALYS CONSEIL avance les frais officiels, le client paie
 * à la validation de la formalité. La facture reprend donc les honoraires (TVA 20 %)
 * et les frais réellement engagés (débours, sans marge, hors TVA), moins ce qui a
 * déjà été réglé (rien, sauf paiement en ligne). Payable par virement à réception.
 */
import { magasin } from './stockage.js';
import { modifier, TABLES } from './airtable.js';
import { versDossier, ajouterHistorique } from './modele-dossier.js';
import { genererFacture } from './facture.js';
import { FRAIS_OFFICIELS } from './catalogue.js';
import { envoyerMail } from './smtp.js';
import { mailFacture } from './mails.js';

/* Numéro unique FA-AAAA-0001… : chaque numéro est « réservé » par une écriture atomique
   (onlyIfNew), donc deux émissions simultanées ne peuvent jamais obtenir le même. */
export async function numeroSuivant(annee = new Date().getFullYear()) {
  const m = await magasin('factures-numeros');
  const dernier = (await m.get('dernier-' + annee, { type: 'json' })) || { n: 0 };
  for (let n = dernier.n + 1; n < dernier.n + 100; n++) {
    const num = `FA-${annee}-${String(n).padStart(4, '0')}`;
    const r = await m.setJSON('numero-' + num, { reserveLe: new Date().toISOString() }, { onlyIfNew: true });
    if (!r || r.modified !== false) { await m.setJSON('dernier-' + annee, { n }); return num; }
  }
  throw new Error('Numérotation des factures indisponible.');
}

/* Les frais officiels réels doivent être saisis avant d'émettre : sinon la facture serait fausse. */
export const fraisAttendus = (d) => {
  const f = FRAIS_OFFICIELS[d.codeFormalite];
  return !!f && (f.greffe > 0 || f.jal > 0);
};

/* rec : enregistrement Dossiers. Renvoie { etat, numero?, net? } avec etat :
 *   'envoyee' · 'mail-non-envoye' · 'deja' (déjà émise, pas de renvoi) · 'frais-manquants' · 'honoraires-absents' */
export async function emettreFacture(rec, { renvoyer = false, sansFrais = false, acteur = 'FORMALYS CONSEIL', piecesJointes = [], message = '' } = {}) {
  let d = versDossier(rec, { admin: true });
  if (typeof d.honoraires !== 'number') return { etat: 'honoraires-absents' };
  if (d.numeroFacture && d.factureLe && !renvoyer) return { etat: 'deja', numero: d.numeroFacture };
  if (!d.numeroFacture && !sansFrais && fraisAttendus(d) && d.fraisGreffe == null && d.fraisAnnonce == null && d.autresFrais == null) return { etat: 'frais-manquants' };

  const numero = d.numeroFacture || await numeroSuivant();
  const maintenant = new Date().toISOString();
  const champs = { 'Mis à jour le': maintenant };
  if (!d.numeroFacture) champs['N° de facture'] = numero;
  if (!d.factureLe) champs['Facturé le'] = maintenant.slice(0, 10);
  champs['Historique (JSON)'] = ajouterHistorique(rec, { date: maintenant, auteur: acteur, texte: renvoyer && d.numeroFacture ? `Facture ${numero} renvoyée au client.` : `Facture ${numero} émise et envoyée au client.` });
  const maj = await modifier(TABLES.dossiers(), rec.id, champs);
  d = versDossier(maj, { admin: true });
  const { pdf, calcul } = genererFacture({ dossier: d });
  const r = await envoyerMail(mailFacture(d, calcul, pdf, { piecesJointes, message }));
  return { etat: r.envoye ? 'envoyee' : 'mail-non-envoye', numero, net: calcul.net, dossier: d };
}
