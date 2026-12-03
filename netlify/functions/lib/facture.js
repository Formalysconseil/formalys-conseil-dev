/* Facture FORMALYS CONSEIL en PDF (mêmes couleurs que le site : bleu marine et or).
 *
 * genererFacture({ dossier, client? }) -> { pdf: Uint8Array, calcul }
 *   dossier : dossier au format versDossier() (honoraires, frais, provision, n° de facture…)
 *
 * Structure :
 *   1. Honoraires HT (avec remise partenaire éventuelle) + TVA 20 %
 *   2. Débours : frais officiels refacturés au réel, sans marge, hors TVA
 *      (greffe/INPI, annonce légale, autres frais)
 *   3. Total TTC, provision déjà reçue (déduite), net à payer
 *   4. Règlement (virement) et mentions légales
 * Coordonnées bancaires et n° de TVA : variables FORMALYS_IBAN, FORMALYS_BIC,
 * FORMALYS_TVA_INTRA (affichés seulement si renseignés : jamais inventés).
 */
import { largeurTexte, decouper, versCp1252, ecrirePdf, eur, MARINE, OR, TEXTE, GRIS, LARGEUR, HAUTEUR, MARGE } from './contrat.js';

const TVA = 0.2;
const arrondi = (n) => Math.round(n * 100) / 100;
const dateFrCourte = (iso) => {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};

/* Calcul des montants (séparé de la mise en page : testable). */
export function calculerFacture(d) {
  const honorairesHT = arrondi(d.honoraires || 0);
  const catalogue = typeof d.honorairesCatalogue === 'number' && d.honorairesCatalogue > honorairesHT ? d.honorairesCatalogue : null;
  const tva = arrondi(honorairesHT * TVA);
  const honorairesTTC = arrondi(honorairesHT + tva);
  const debours = [
    ['Frais de greffe / INPI', d.fraisGreffe],
    ["Frais d'annonce légale", d.fraisAnnonce],
    ['Autres frais officiels', d.autresFrais]
  ].filter(([, v]) => typeof v === 'number' && v > 0);
  const totalDebours = arrondi(debours.reduce((t, [, v]) => t + v, 0));
  const totalTTC = arrondi(honorairesTTC + totalDebours);
  const provisionReelle = typeof d.provisionPayee === 'number' ? d.provisionPayee : d.provisionEstimee;
  const provision = d.provisionRecueLe && typeof provisionReelle === 'number' ? arrondi(provisionReelle) : 0;
  const acompte = typeof d.acompteHonoraires === 'number' && d.acompteHonoraires > 0 ? arrondi(d.acompteHonoraires) : 0;
  const net = arrondi(totalTTC - provision - acompte);
  return { honorairesHT, catalogue, remisePourcent: d.remisePourcent || 0, tva, honorairesTTC, debours, totalDebours, totalTTC, provision, acompte, net };
}

export function genererFacture({ dossier: d }) {
  const k = calculerFacture(d);
  const pages = [[]];
  const page = () => pages[pages.length - 1];
  const HAUT_PAGE = HAUTEUR - 56;
  const txt = (t, x, y, { taille = 10, gras = false, couleur = TEXTE, droite = false, centre = false } = {}) => {
    const l = largeurTexte(t, gras, taille);
    const px = droite ? x - l : centre ? x - l / 2 : x;
    page().push({ t, x: px, y, taille, gras, couleur, tw: 0 });
  };
  const brut = (s) => page().push({ brut: s });
  const G = MARGE, D = LARGEUR - MARGE, L = D - G;

  // ── En-tête : logo, raison sociale, titre de la facture
  const logo = 58;
  brut(`q ${logo} 0 0 ${logo} ${G} ${(HAUT_PAGE - logo).toFixed(2)} cm /Logo Do Q`);
  txt('FORMALYS CONSEIL', G + logo + 12, HAUT_PAGE - 22, { taille: 14, gras: true, couleur: MARINE });
  txt('Formalités juridiques', G + logo + 12, HAUT_PAGE - 37, { taille: 9, couleur: GRIS });
  txt('FACTURE', D, HAUT_PAGE - 24, { taille: 24, gras: true, couleur: MARINE, droite: true });
  txt('N° ' + (d.numeroFacture || '—'), D, HAUT_PAGE - 42, { taille: 11, gras: true, couleur: OR, droite: true });
  txt('Date : ' + (dateFrCourte(d.factureLe) || '—'), D, HAUT_PAGE - 56, { taille: 9.5, couleur: GRIS, droite: true });
  if (k.net <= 0 && k.totalTTC > 0) {
    brut(`0.90 0.95 0.92 rg ${D - 74} ${(HAUT_PAGE - 84).toFixed(2)} 74 17 re f 0.18 0.49 0.30 RG 0.8 w ${D - 74} ${(HAUT_PAGE - 84).toFixed(2)} 74 17 re S`);
    txt(k.net < 0 ? 'À RESTITUER' : 'ACQUITTÉE', D - 37, HAUT_PAGE - 78.5, { taille: 8.5, gras: true, couleur: '0.18 0.49 0.30', centre: true });
  }
  let y = HAUT_PAGE - logo - 14;
  brut(`${OR} RG 1 w ${G} ${y.toFixed(2)} m ${D} ${y.toFixed(2)} l S`);
  y -= 22;

  // ── Émetteur / Client
  const colD = G + L / 2 + 10;
  txt('ÉMETTEUR', G, y, { taille: 8, gras: true, couleur: OR });
  txt('CLIENT', colD, y, { taille: 8, gras: true, couleur: OR });
  y -= 14;
  const emetteur = ['FORMALYS CONSEIL', 'SAS au capital de 1 000 €', 'RCS Paris 104 941 323 (SIREN 104 941 323)', '173 rue de Courcelles, 75017 Paris', 'contact@formalysconseil.fr']
    .concat(process.env.FORMALYS_TVA_INTRA ? ['TVA intracommunautaire : ' + process.env.FORMALYS_TVA_INTRA] : []);
  const client = [d.clientNom || d.denomination || '—']
    .concat(d.denomination && d.denomination !== d.clientNom ? ['Société concernée : ' + d.denomination + (d.siren ? ' (SIREN ' + d.siren + ')' : '')] : (d.siren ? ['SIREN ' + d.siren] : []))
    .concat(d.deposantNom ? ['À l\'attention de ' + d.deposantNom] : []);
  const blocClient = [];
  client.forEach((t, i) => decouper(t, i === 0, 9.5, L / 2 - 10).forEach((l) => blocClient.push({ l, i })));
  emetteur.forEach((t, i) => txt(t, G, y - i * 13, { taille: 9.5, gras: i === 0, couleur: i === 0 ? MARINE : TEXTE }));
  blocClient.forEach((x, k) => txt(x.l, colD, y - k * 13, { taille: 9.5, gras: x.i === 0, couleur: x.i === 0 ? MARINE : TEXTE }));
  y -= Math.max(emetteur.length, blocClient.length) * 13 + 12;

  // ── Objet
  brut(`0.957 0.945 0.918 rg ${G} ${(y - 36).toFixed(2)} ${L} 40 re f ${OR} rg ${G} ${(y - 36).toFixed(2)} 2.4 40 re f`);
  txt('Objet : ' + (d.formalite || 'Formalité'), G + 12, y - 12, { taille: 10.5, gras: true, couleur: MARINE });
  txt('Dossier ' + (d.reference || '') + (d.numeroInpi ? ' · N° INPI ' + d.numeroInpi : ''), G + 12, y - 27, { taille: 9, couleur: GRIS });
  y -= 62;

  // ── Tableau : en-tête bleu marine, texte blanc
  const colMontant = D - 8;
  const entete = (titre, y0) => {
    rang = 0;
    brut(`${MARINE} rg ${G} ${(y0 - 20).toFixed(2)} ${L} 22 re f`);
    txt(titre, G + 10, y0 - 14, { taille: 9.5, gras: true, couleur: '1 1 1' });
    txt('Montant', colMontant, y0 - 14, { taille: 9.5, gras: true, couleur: '1 1 1', droite: true });
    return y0 - 22;
  };
  let rang = 0;
  const ligne = (libelle, montant, { gras = false, couleur = TEXTE, note = '' } = {}) => {
    const h = note ? 30 : 20;
    if (gras) brut(`0.957 0.929 0.863 rg ${G} ${(y - h).toFixed(2)} ${L} ${h} re f`);
    else if (rang++ % 2 === 1) brut(`0.985 0.979 0.965 rg ${G} ${(y - h).toFixed(2)} ${L} ${h} re f`);
    decouper(libelle, gras, 10, L - 130).forEach((l, i) => txt(l, G + 10, y - 13 - i * 12, { taille: 10, gras, couleur }));
    if (montant !== null) txt(montant, colMontant, y - 13, { taille: 10, gras, couleur, droite: true });
    if (note) txt(note, G + 10, y - 25, { taille: 8.2, couleur: GRIS });
    y -= note ? 30 : 20;
    brut(`0.87 0.86 0.83 RG 0.4 w ${G} ${y.toFixed(2)} m ${D} ${y.toFixed(2)} l S`);
  };

  y = entete('1. Honoraires', y);
  if (k.catalogue !== null) {
    ligne('Honoraires – ' + (d.formalite || 'formalité') + ' (tarif catalogue)', eur(k.catalogue) + ' HT');
    ligne(`Remise partenaire (${String(k.remisePourcent).replace('.', ',')} %)`, '– ' + eur(arrondi(k.catalogue - k.honorairesHT)) + ' HT', { couleur: GRIS });
  } else {
    ligne('Honoraires – ' + (d.formalite || 'formalité'), eur(k.honorairesHT) + ' HT');
  }
  ligne('Total honoraires HT', eur(k.honorairesHT), { gras: true, couleur: MARINE });
  ligne('TVA 20 % sur honoraires', eur(k.tva));
  ligne('Total honoraires TTC', eur(k.honorairesTTC), { gras: true, couleur: MARINE });

  y -= 14;
  y = entete('2. Débours', y);
  if (k.debours.length) {
    k.debours.forEach(([lib, v]) => ligne(lib, eur(v)));
  } else {
    ligne('Aucun frais officiel engagé', eur(0), { couleur: GRIS });
  }
  ligne('Total débours', eur(k.totalDebours), { gras: true, couleur: MARINE, note: 'Frais officiels avancés pour votre compte, refacturés au réel sur justificatifs, sans marge, hors champ de la TVA.' });

  // ── Totaux
  y -= 16;
  const hauteurBloc = 22 + (k.acompte ? 20 : 0) + (k.provision ? 20 : 0) + 30;
  brut(`0.98 0.98 0.97 rg ${G + L / 2} ${(y - hauteurBloc).toFixed(2)} ${L / 2} ${hauteurBloc} re f ${MARINE} RG 0.8 w ${G + L / 2} ${(y - hauteurBloc).toFixed(2)} ${L / 2} ${hauteurBloc} re S`);
  const xl = G + L / 2 + 12;
  let ty = y - 16;
  txt('Total TTC (honoraires + débours)', xl, ty, { taille: 10, gras: true });
  txt(eur(k.totalTTC), colMontant, ty, { taille: 10, gras: true, droite: true });
  if (k.acompte) {
    ty -= 20;
    txt('Honoraires déjà réglés (paiement en ligne)', xl, ty, { taille: 10 });
    txt('– ' + eur(k.acompte), colMontant, ty, { taille: 10, droite: true });
  }
  if (k.provision) {
    ty -= 20;
    txt('Provision déjà reçue', xl, ty, { taille: 10 });
    txt('– ' + eur(k.provision), colMontant, ty, { taille: 10, droite: true });
  }
  ty -= 25;
  const aRestituer = k.net < 0;
  brut(`${MARINE} rg ${G + L / 2} ${(y - hauteurBloc).toFixed(2)} ${L / 2} 32 re f ${OR} rg ${G + L / 2} ${(y - hauteurBloc).toFixed(2)} 3 32 re f`);
  txt(aRestituer ? 'Excédent à restituer' : (k.net === 0 ? 'SOLDE' : 'NET À PAYER'), xl + 2, ty, { taille: 11.5, gras: true, couleur: '1 1 1' });
  txt(eur(Math.abs(k.net)), colMontant, ty, { taille: 12.5, gras: true, couleur: '1 1 1', droite: true });
  y -= hauteurBloc + 22;

  // ── Règlement
  const reglement = [
    aRestituer ? "L'excédent de provision est déduit d'une prochaine facture ou restitué sur demande." : 'Payable à réception de la facture, par virement bancaire.',
    'Référence à indiquer : ' + (d.numeroFacture || d.reference || '')
  ];
  if (process.env.FORMALYS_IBAN) reglement.push('IBAN : ' + process.env.FORMALYS_IBAN + (process.env.FORMALYS_BIC ? '   BIC : ' + process.env.FORMALYS_BIC : ''));
  const hReg = 40 + reglement.length * 13;
  brut(`0.957 0.945 0.918 rg ${G} ${(y - hReg + 14).toFixed(2)} ${L} ${hReg} re f ${OR} rg ${G} ${(y - hReg + 14).toFixed(2)} 2.4 ${hReg} re f`);
  txt('RÈGLEMENT', G + 14, y, { taille: 8, gras: true, couleur: OR });
  y -= 14;
  reglement.forEach((l, i) => { txt(l, G + 14, y, { taille: 9.5, gras: /^(IBAN|Référence)/.test(l) }); y -= 13; });
  y -= 22;
  const mentions = "En cas de retard de paiement : pénalités égales à trois fois le taux d'intérêt légal et indemnité forfaitaire de 40 € pour frais de recouvrement (C. com., art. L. 441-10). Pas d'escompte pour paiement anticipé. Les frais officiels (greffe, INPI, annonces légales) sont des débours avancés pour le compte du client.";
  decouper(mentions, false, 8, L).forEach((l) => { txt(l, G, y, { taille: 8, couleur: GRIS }); y -= 10.5; });

  return { pdf: ecrirePdf(pages, { pied: 'FORMALYS CONSEIL – Facture ' + (d.numeroFacture || '') }), calcul: k };
}
