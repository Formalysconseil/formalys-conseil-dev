/* Génération de la convention-cadre FORMALYS CONSEIL (convention + première Commande) en PDF,
 * sans dépendance : un petit rédacteur PDF (polices standard Helvetica, jeu de
 * caractères WinAnsi/cp1252) suffit. Mise en page : logo, double cadre, titres de
 * section, pied de page numéroté, annexe « récapitulatif de la Commande ».
 *
 * genererContrat(donnees) -> { pdf: Uint8Array, pages: n, empreinte: sha256 hex du TEXTE accepté }
 *   donnees : { reference, date, client, societe, formalite, nbComptes, modele? }
 *   modele:true produit le document sans données client (consultation avant commande).
 *
 * Le TEXTE JURIDIQUE est dans articles() ci-dessous (version 1 validée par FORMALYS CONSEIL).
 * Toute modification du texte = nouvelle VERSION (ci-dessous) : la version acceptée est
 * enregistrée dans le journal de preuve de chaque souscription.
 */
import { createHash } from 'node:crypto';
import { LOGO } from './logo.js';

export const VERSION_CONVENTION = 'v2';
export const LARGEUR = 595.28, HAUTEUR = 841.89, MARGE = 62, BAS = 74, HAUT = 74;
export const MARINE = '0.09 0.157 0.353', OR = '0.722 0.592 0.353', TEXTE = '0.114 0.141 0.2', GRIS = '0.36 0.38 0.46';

/* Largeurs des glyphes (millièmes d'em) pour les codes cp1252 0-255 : Helvetica (r) et Helvetica-Bold (b). */
const LARG = {"r":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,761,556,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500],"b":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,761,556,0,278,556,500,1000,556,556,333,1000,667,333,1000,0,611,0,0,278,278,500,500,350,556,1000,333,1000,556,333,944,0,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556]};

const CP1252 = { '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8A, '‹': 0x8B, 'Œ': 0x8C, 'Ž': 0x8E, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9A, '›': 0x9B, 'œ': 0x9C, 'ž': 0x9E, 'Ÿ': 0x9F };

export function versCp1252(texte) {
  const octets = [];
  for (const c of String(texte)) {
    const cp = c.codePointAt(0);
    if (cp === 0x202F || cp === 0x00A0) octets.push(0x20);       // espaces insécables -> espace
    else if (cp < 0x80) octets.push(cp);
    else if (CP1252[c] !== undefined) octets.push(CP1252[c]);
    else if (cp >= 0xA0 && cp <= 0xFF) octets.push(cp);
    else octets.push(0x3F);
  }
  return octets;
}
export const largeurTexte = (texte, gras, taille) => versCp1252(texte).reduce((s, o) => s + (LARG[gras ? 'b' : 'r'][o] || 0), 0) * taille / 1000;

function echapper(octets) {
  let s = '';
  for (const o of octets) {
    if (o === 0x28 || o === 0x29 || o === 0x5C) s += '\\' + String.fromCharCode(o);
    else if (o < 32 || o > 126) s += '\\' + o.toString(8).padStart(3, '0');
    else s += String.fromCharCode(o);
  }
  return s;
}

export function decouper(texte, gras, taille, largeurMax) {
  const mots = String(texte).split(/\s+/).filter(Boolean);
  const lignes = []; let courante = '';
  for (const m of mots) {
    const essai = courante ? courante + ' ' + m : m;
    if (courante && largeurTexte(essai, gras, taille) > largeurMax) { lignes.push(courante); courante = m; } else courante = essai;
  }
  if (courante) lignes.push(courante);
  return lignes;
}

export const eur = (n) => n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[  ]/g, ' ') + ' €';
export const dateFr = (d) => d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });

const dateHeureUtc = (d) => d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';

/* Texte du contrat : liste d'éléments { art } (titre), { p } (paragraphe), { gras } (paragraphe en gras). */
export function articles(d) {
  const m = !!d.modele, c = d.client || {}, s = d.societe || {}, f = d.formalite || {};
  const societe = m ? '[dénomination, forme, SIREN]' : s.denomination + (s.forme ? ' (' + s.forme + ')' : '') + (s.siren ? ', SIREN ' + s.siren : '');
  const identite = m ? '[Prénom NOM], agissant en qualité de [qualité]' : c.prenom + ' ' + c.nom + ', agissant ' + (c.qualite ? 'en qualité de ' + c.qualite : '');
  const nb = m ? '[nombre]' : String(d.nbComptes || '1');
  const acces = nb === '1' ? '1 accès nominatif' : nb + ' accès nominatifs';
  return [
    { gras: 'Préambule' },
    { p: "FORMALYS CONSEIL réalise des formalités juridiques et administratives pour le compte d'entreprises. La présente convention-cadre (« la Convention », C. civ., art. 1111) fixe, une fois pour toutes, les conditions applicables aux formalités que le Client lui confiera. Elle est acceptée une seule fois, à la première commande. Chaque formalité fait ensuite l'objet d'une commande distincte (« la Commande »), validée en ligne, sans nouveau contrat à signer. L'ensemble formé par la Convention et les Commandes est désigné « le Contrat ». La Convention est mise à disposition avant toute commande, peut être téléchargée et imprimée, et est conservée par FORMALYS CONSEIL." },
    { art: 'Article 1 – Parties et informations légales' },
    { p: "FORMALYS CONSEIL, société par actions simplifiée au capital de 1 000 €, RCS Paris 104 941 323, siège : 173 rue de Courcelles, 75017 Paris, TVA intracommunautaire FR05104941323, représentée par son Président, Job NDANDANI, contact@formalysconseil.fr (« FORMALYS CONSEIL »)." },
    { p: 'Et ' + identite + ' pour le compte de ' + societe + " (« le Client »). Le signataire déclare avoir le pouvoir d'engager le Client ; à défaut, il s'engage personnellement." },
    { art: 'Article 2 – Statut de FORMALYS CONSEIL' },
    { p: "FORMALYS CONSEIL n'est ni un cabinet d'avocats ni un cabinet d'expertise comptable. Elle accomplit des formalités à partir des informations que le Client lui communique et fournit une information générale sur leur déroulement. Elle ne rédige aucun acte juridique et ne donne pas de consultation juridique, fiscale ou comptable personnalisée, ni de conseil sur l'opportunité d'une opération ou d'une forme sociale. Le Client reste seul juge du choix de la formalité et peut consulter un avocat ou un expert-comptable." },
    { art: 'Article 3 – Objet : convention-cadre et Commandes' },
    { p: "3.1. La Convention définit le cadre dans lequel FORMALYS CONSEIL réalise, pour le compte du Client, les formalités que celui-ci lui commande. Chaque Commande précise la formalité commandée, les honoraires, la société concernée, la personne qui commande et la date ; elle est régie par la Convention et la complète. En cas de contradiction, la Commande l'emporte pour la formalité et les honoraires qu'elle désigne." },
    { p: "3.2. Sauf indication contraire dans la Commande, une formalité comprend : la vérification de la cohérence et de la complétude des informations et pièces fournies, la préparation du dossier, son dépôt auprès du guichet unique des formalités d'entreprises (INPI) et le suivi de son traitement jusqu'à la décision de l'administration. Toute autre prestation fait l'objet d'une Commande distincte, le cas échéant sur devis. FORMALYS CONSEIL ne rédige pas d'actes juridiques (statuts, procès-verbaux, décisions) : le Client les établit et les fait signer par les personnes habilitées." },
    { art: 'Article 4 – Formation du contrat' },
    { p: "4.1. Première Commande. Le Client choisit la formalité, renseigne ses informations, puis consulte le récapitulatif (formalité, honoraires hors taxes et TTC, société, signataire, accès au portail). Il peut corriger toute erreur avant de valider." },
    { p: "4.2. Le Client accepte ensuite la Convention et la Commande en cochant les cases prévues, puis en cliquant sur le bouton « Je valide et je m'engage à payer ». La Convention et la première Commande sont conclues à ce clic. FORMALYS CONSEIL accuse réception sans délai par e-mail, avec la Convention et le récapitulatif de la Commande en PDF, et invite le Client à créer l'espace de sa société sur le portail. La Convention est ainsi acceptée une seule fois." },
    { p: "4.3. Commandes suivantes. Le Client connecté à son espace choisit une nouvelle formalité, consulte le récapitulatif de la Commande, peut le corriger, puis la valide en cliquant sur le bouton « Je valide et je m'engage à payer ». Aucune nouvelle signature de la Convention n'est requise. FORMALYS CONSEIL accuse réception sans délai par e-mail, avec le récapitulatif de la Commande." },
    { p: "4.4. La Convention est rédigée en français. La version applicable est celle acceptée par le Client, identifiée par son numéro. Convention et Commandes sont archivées par FORMALYS CONSEIL pendant la durée légale, et le Client peut en obtenir copie à tout moment." },
    { art: 'Article 5 – Mandat' },
    { p: "Pour chaque Commande, le Client donne mandat spécial à FORMALYS CONSEIL, qui l'accepte, d'accomplir en son nom et pour son compte les démarches nécessaires à la formalité commandée : renseigner et transmettre les formulaires électroniques, déposer les pièces, régler les frais officiels et recevoir les avis, récépissés et notifications de l'administration. Le mandat est limité à la formalité visée par la Commande et prend fin à son accomplissement ou à la résiliation de la Convention. Il ne permet pas de signer à la place du Client les actes que la loi réserve aux dirigeants ou aux associés (statuts, procès-verbaux, décisions)." },
    { art: 'Article 6 – Honoraires, frais officiels et paiement' },
    { p: "6.1. Les honoraires de chaque Commande sont ceux indiqués dans son récapitulatif, hors taxes, TVA en sus au taux en vigueur, selon la grille affichée au jour de la Commande. Ils sont forfaitaires pour la formalité décrite à l'article 3." },
    { p: "6.2. Les frais officiels (greffe, annonce légale, INPI, droits d'enregistrement, etc.) ne sont pas compris. Fixés par les autorités ou prestataires concernés, ils sont refacturés au Client sur justificatifs, sans marge. Si leur montant augmente en cours de dossier, le Client en est informé avant tout paiement complémentaire." },
    { p: "6.3. Provision. Avant le dépôt, FORMALYS CONSEIL demande au Client une provision pour les frais officiels de la Commande (greffe, annonce légale, INPI, etc.). Son montant est estimé et indiqué TTC dans le récapitulatif de la Commande ; il est payable par virement bancaire, aux coordonnées communiquées par FORMALYS CONSEIL, avec le numéro de dossier en référence. Le dépôt est effectué à réception de la provision ; la préparation du dossier peut commencer avant. La provision n'est pas une avance sur honoraires." },
    { p: "6.4. Facture et solde. À la validation de la formalité, FORMALYS CONSEIL émet une facture comprenant les honoraires et les frais officiels réellement engagés, sur justificatifs et sans marge, sous déduction de la provision reçue. Le solde est payable à réception par virement bancaire. Si la provision excède les frais réels, l'excédent est déduit de la facture ou, à défaut de solde dû, restitué au Client. Si elle est insuffisante, la différence est facturée au Client (article 6.2)." },
    { p: "6.5. Conditions particulières. Un client ayant conclu avec FORMALYS CONSEIL des conditions particulières écrites (facturation mensuelle, provision permanente ou délai de paiement convenu) est facturé selon ces conditions, qui prévalent sur les articles 6.3 et 6.4 pour ses Commandes. À défaut, ces articles s'appliquent." },
    { p: "6.6. Tout retard de paiement entraîne de plein droit des pénalités égales à trois fois le taux d'intérêt légal et une indemnité forfaitaire de 40 € pour frais de recouvrement (C. com., art. L. 441-10 et D. 441-5)." },
    { art: 'Article 7 – Espace client (portail)' },
    { p: "7.1. FORMALYS CONSEIL crée l'espace de la société du Client sur son portail, pour le suivi de ce dossier et des suivants, avec " + acces + ". Chaque personne concernée reçoit une invitation par e-mail." },
    { p: "7.2. Chaque accès est personnel. Le Client protège les identifiants, signale sans délai toute utilisation non autorisée et répond des actions réalisées depuis ses accès. Il peut demander l'ajout ou la suppression d'un accès à tout moment. L'espace est gratuit. En l'absence de nouveau dossier pendant 12 mois, FORMALYS CONSEIL peut le fermer après un préavis de 30 jours, en laissant au Client la possibilité de récupérer ses documents. La fermeture de l'espace n'efface pas les données que la loi impose de conserver." },
    { p: "7.3. Les personnes titulaires d'un accès peuvent passer des Commandes au nom du Client, dans la limite des pouvoirs que celui-ci leur a confiés. Le Client, qui désigne ces personnes, répond des Commandes passées depuis ses accès." },
    { art: 'Article 8 – Obligations du Client' },
    { p: "Le Client fournit des informations et pièces exactes, complètes et à jour dans les meilleurs délais, y compris les justificatifs d'identité de la société, de ses dirigeants et de ses bénéficiaires effectifs exigés par l'administration ou nécessaires au traitement de la formalité. Il signe les actes qui lui incombent et reste responsable de l'exactitude de ses déclarations et des décisions de ses organes sociaux. Il utilise le service à des fins licites. FORMALYS CONSEIL n'est pas responsable des conséquences d'une information inexacte, incomplète ou tardive, et peut refuser ou suspendre une formalité en cas de doute sérieux sur son caractère licite ou sur l'identité du Client." },
    { art: 'Article 9 – Obligations de FORMALYS CONSEIL' },
    { p: "FORMALYS CONSEIL exécute sa mission avec diligence et compétence (obligation de moyens), informe le Client de l'avancement du dossier et des pièces complémentaires demandées, et traite toute réclamation dans les conditions de l'article 19. Elle ne garantit ni les délais de traitement ni la décision de l'administration, qui ne dépendent pas d'elle ; les délais annoncés sont indicatifs. Elle respecte la confidentialité des informations reçues et ne les communique qu'aux administrations destinataires, à ses sous-traitants techniques liés par la même obligation et aux autorités habilitées." },
    { art: 'Article 10 – Responsabilité' },
    { p: "10.1. La responsabilité de FORMALYS CONSEIL est engagée en cas de faute prouvée ayant causé un dommage direct et certain." },
    { p: "10.2. Sa responsabilité est limitée au montant des honoraires perçus pour la formalité concernée, et exclut les dommages indirects (perte d'exploitation, perte d'une chance, manque à gagner). Cette limite ne s'applique ni en cas de dol ou de faute lourde, ni aux dommages corporels, ni au manquement à une obligation essentielle du Contrat dans la mesure où elle en priverait celui-ci de sa substance (C. civ., art. 1170)." },
    { art: 'Article 11 – Force majeure' },
    { p: "Aucune partie n'est responsable d'un manquement dû à un événement de force majeure au sens de l'article 1218 du Code civil, notamment une indisponibilité du guichet unique ou une panne des réseaux de communication. Si l'empêchement dépasse trente jours, chaque partie peut résilier le Contrat par écrit, sans indemnité, les diligences déjà accomplies restant dues." },
    { art: 'Article 12 – Durée et résiliation' },
    { p: "12.1. La Convention est conclue pour une durée indéterminée. Elle ne crée aucune obligation de commander. Chaque Commande dure jusqu'à l'accomplissement de la formalité (délivrance du récépissé, de l'extrait mis à jour ou de la décision de l'administration)." },
    { p: "12.2. Le Client peut résilier la Convention à tout moment, sans préavis, par écrit à contact@formalysconseil.fr ou depuis son espace. Il peut aussi mettre fin à une Commande en cours : les honoraires restent dus pour les diligences déjà accomplies, calculés au prorata de la mission réalisée, et les frais officiels déjà engagés ne sont pas remboursables." },
    { p: "12.3. FORMALYS CONSEIL peut résilier la Convention par écrit moyennant un préavis de trente jours (C. civ., art. 1211) ; les Commandes en cours sont menées à leur terme. Elle peut mettre fin à une Commande après une relance restée sans effet pendant 15 jours si le Client ne fournit pas les pièces nécessaires ou ne règle pas les sommes dues, et résilier la Convention sans préavis dans les cas prévus à l'article 8." },
    { art: 'Article 13 – Clients professionnels' },
    { p: "Le service est réservé aux professionnels. Le Client déclare agir exclusivement pour les besoins de son activité professionnelle, dans le champ de son activité principale. Le Contrat n'est donc pas conclu avec un consommateur : le droit de rétractation et la médiation de la consommation du Code de la consommation ne s'appliquent pas. FORMALYS CONSEIL peut refuser une Commande passée à titre personnel." },
    { art: 'Article 14 – Propriété intellectuelle et contenus du Client' },
    { p: "Le portail, ses contenus et ses marques restent la propriété de FORMALYS CONSEIL ; le Client dispose d'un droit d'usage personnel, non cessible, pour la durée du Contrat. Le Client reste propriétaire des pièces et informations qu'il fournit, et autorise FORMALYS CONSEIL à les utiliser, uniquement pour la réalisation de la mission et dans les limites de l'article 15." },
    { art: 'Article 15 – Données personnelles' },
    { p: "FORMALYS CONSEIL est responsable du traitement des données personnelles du Client pour l'exécution du Contrat, la facturation, la gestion des accès et le respect de ses obligations légales, conformément à sa politique de confidentialité (https://formalysconseil.fr/confidentialite.html). Elles sont conservées pendant la durée de la relation, puis pendant les délais légaux. Le Client peut exercer ses droits (accès, rectification, effacement, opposition, limitation, portabilité) en écrivant à dpo@formalysconseil.fr, et saisir la CNIL. Sauf accord du Client, ses données ne sont pas transmises à des tiers à des fins commerciales." },
    { art: 'Article 16 – Preuve et signature électronique' },
    { p: "16.1. Les acceptations décrites à l'article 4 (Convention, puis chaque Commande) valent signature électronique et ont, entre les parties, la même valeur qu'une signature manuscrite (C. civ., art. 1366 et 1367)." },
    { p: "16.2. Les parties conviennent que les données de connexion et d'horodatage, l'adresse e-mail, les cases cochées, le clic de validation et l'empreinte numérique du document, conservés par FORMALYS CONSEIL dans des conditions garantissant leur intégrité, font foi de l'identité du Client, de la date de chaque acceptation et du contenu accepté, sauf preuve contraire apportée par tout moyen (C. civ., art. 1368)." },
    { art: 'Article 17 – Modification des conditions' },
    { p: "Les tarifs applicables à une Commande sont ceux en vigueur à la date de cette Commande. FORMALYS CONSEIL peut modifier la Convention en informant le Client par e-mail au moins trente jours avant l'entrée en vigueur de la modification, qui ne s'applique qu'aux Commandes passées après cette date. Le Client qui la refuse peut résilier la Convention avant son entrée en vigueur. Les Commandes en cours restent régies par la version applicable lors de leur passation." },
    { art: 'Article 18 – Dispositions générales' },
    { p: "Si une clause est déclarée nulle ou inapplicable, les autres clauses demeurent en vigueur. Le fait pour une partie de ne pas se prévaloir d'un manquement ne vaut pas renonciation à s'en prévaloir ensuite. Le Contrat constitue l'intégralité de l'accord des parties sur son objet." },
    { art: 'Article 19 – Réclamations' },
    { p: "Toute réclamation s'adresse à contact@formalysconseil.fr ; FORMALYS CONSEIL accuse réception sous cinq jours ouvrés et répond sous 30 jours." },
    { art: 'Article 20 – Droit applicable et litiges' },
    { p: "Le Contrat est soumis au droit français. Les parties recherchent d'abord une solution amiable. À défaut, les tribunaux de Paris sont compétents." }
  ];
}

/* Empreinte SHA-256 du texte accepté (articles + données de la Commande). */
export function empreinteTexte(d) {
  const f = d.formalite || {};
  return createHash('sha256').update(JSON.stringify([VERSION_CONVENTION, articles(d), d.reference || '', f.code || '', f.honoraires || 0, d.date ? d.date.toISOString() : ''])).digest('hex');
}

export function lignesRecapitulatif(d) {
  const m = !!d.modele, c = d.client || {}, s = d.societe || {}, f = d.formalite || {};
  const ht = m ? '[montant] € HT' : eur(f.honoraires) + ' HT';
  const ttc = m ? '[montant TTC] € TTC' : eur(Math.round(f.honoraires * 120) / 100) + ' TTC (TVA 20 %)';
  return [
    ['Référence de la Commande', m ? '[FC-AAAAMMJJ-XXXX]' : d.reference],
    ['Formalité', m ? '[libellé, code]' : f.libelle + ' (' + f.code + ')'],
    ['Honoraires', ht + ', ' + ttc],
    ['Société', m ? '[dénomination, forme, SIREN]' : s.denomination + (s.forme ? ' (' + s.forme + ')' : '') + (s.siren ? ', SIREN ' + s.siren : '')],
    ['Personne qui commande', m ? '[Prénom NOM, qualité]' : c.prenom + ' ' + c.nom + (c.qualite ? ', ' + c.qualite : '')],
    ['E-mail', m ? '[adresse]' : c.email],
    ['Date et heure de validation (UTC)', m ? '[horodatage]' : dateHeureUtc(d.date)],
    ['Empreinte du document (SHA-256)', m ? '[SHA-256]' : empreinteTexte(d).replace(/^(.{32})/, '$1 ')]
  ];
}

export function genererContrat(d) {
  const pages = [[]];
  let y = HAUTEUR - HAUT;
  const page = () => pages[pages.length - 1];
  const nouvellePage = () => { pages.push([]); y = HAUTEUR - HAUT; };
  const saut = (h) => { if (y - h < BAS) nouvellePage(); };
  const texte = (t, { x = MARGE, taille = 10, gras = false, interligne = 1.42, couleur = TEXTE, centre = false, tw = 0 } = {}) => {
    saut(taille * interligne);
    y -= taille * interligne;
    const px = centre ? (LARGEUR - largeurTexte(t, gras, taille)) / 2 : x;
    page().push({ t, x: px, y, taille, gras, couleur, tw: tw || 0 });
  };
  const brut = (s) => page().push({ brut: s });
  const paragraphe = (t, o = {}) => {
    const taille = o.taille || 10.2;
    const largeur = LARGEUR - 2 * MARGE - (o.retrait || 0);
    const lignes = decouper(t, !!o.gras, taille, largeur);
    lignes.forEach((l, i) => {
      // Texte justifié : on répartit le reste de la ligne entre les espaces (sauf dernière ligne, ou ligne trop courte).
      const espaces = (l.match(/ /g) || []).length;
      let tw = 0;
      if (o.justifie !== false && i < lignes.length - 1 && espaces) {
        tw = (largeur - largeurTexte(l, !!o.gras, taille)) / espaces;
        if (tw < 0 || tw > taille * 0.7) tw = 0;
      }
      texte(l, { ...o, taille, x: MARGE + (o.retrait || 0), tw });
    });
    y -= o.apres == null ? 5 : o.apres;
  };

  // En-tête de la première page : logo, nom, filet doré, titre.
  const tailleLogo = 66;
  brut(`q ${tailleLogo} 0 0 ${tailleLogo} ${((LARGEUR - tailleLogo) / 2).toFixed(2)} ${(y - tailleLogo).toFixed(2)} cm /Logo Do Q`);
  y -= tailleLogo + 6;
  texte('FORMALYS CONSEIL', { taille: 12.5, gras: true, centre: true, couleur: MARINE });
  texte('SAS au capital de 1 000 € – RCS Paris 104 941 323 – 173 rue de Courcelles, 75017 Paris', { taille: 8.2, couleur: GRIS, centre: true });
  y -= 8;
  brut(`${OR} RG 0.9 w ${MARGE} ${y.toFixed(2)} m ${LARGEUR - MARGE} ${y.toFixed(2)} l S`);
  y -= 14;
  texte('Convention-cadre de prestation de formalités et mandat', { taille: 16.5, gras: true, centre: true, couleur: MARINE, interligne: 1.35 });
  texte('Version ' + (VERSION_CONVENTION.replace('v', '')) + (d.modele ? ' – modèle consultable avant commande' : ' – référence ' + d.reference + ', établie le ' + dateFr(d.date)), { taille: 9, couleur: GRIS, centre: true });
  y -= 12;

  for (const e of articles(d)) {
    if (e.art) {
      saut(60);
      y -= 4;
      const haut = y;
      const h = 24;   // bandeau : le texte (11 pt) est centré verticalement dedans
      brut(`0.957 0.945 0.918 rg ${MARGE} ${(haut - h).toFixed(2)} ${LARGEUR - 2 * MARGE} ${h.toFixed(2)} re f ${OR} rg ${MARGE} ${(haut - h).toFixed(2)} 2.4 ${h.toFixed(2)} re f`);
      page().push({ t: e.art, x: MARGE + 11, y: haut - h / 2 - 11 * 0.35, taille: 11, gras: true, couleur: MARINE, tw: 0 });
      y = haut - h - 9;
    } else if (e.gras) {
      paragraphe(e.gras, { gras: true, apres: 3 });
    } else paragraphe(e.p);
  }

  // Annexe : récapitulatif de la Commande, sur une page à part.
  nouvellePage();
  texte('Annexe – Récapitulatif de la Commande', { taille: 13, gras: true, couleur: MARINE });
  y -= 8;
  const lignes = lignesRecapitulatif(d);
  const largeurEtiquette = 170, largeurValeur = LARGEUR - 2 * MARGE - largeurEtiquette - 22;
  const haut = y;
  const blocs = lignes.map(([e, v]) => ({ e, l: decouper(v, false, 10, largeurValeur) }));
  const hauteurTotale = blocs.reduce((s, b) => s + Math.max(1, b.l.length) * 10 * 1.5 + 8, 0) + 12;
  brut(`0.98 0.98 0.97 rg ${MARGE} ${(haut - hauteurTotale).toFixed(2)} ${LARGEUR - 2 * MARGE} ${hauteurTotale.toFixed(2)} re f ${MARINE} RG 0.8 w ${MARGE} ${(haut - hauteurTotale).toFixed(2)} ${LARGEUR - 2 * MARGE} ${hauteurTotale.toFixed(2)} re S`);
  y -= 12;
  for (const b of blocs) {
    const y0 = y;
    texte(b.e, { x: MARGE + 10, taille: 9, gras: true, couleur: GRIS });
    y = y0;
    b.l.forEach((l) => texte(l, { x: MARGE + 10 + largeurEtiquette, taille: 10 }));
    y -= 8;
  }
  y -= 14;
  paragraphe("Cette Commande est régie par la Convention-cadre ci-dessus. L'acceptation en ligne, par le clic de validation, vaut signature électronique (article 16).", { taille: 9, couleur: GRIS });

  return { pdf: ecrirePdf(pages, d), pages: pages.length, empreinte: d.modele ? null : empreinteTexte(d) };
}

export function ecrirePdf(pages, d) {
  const objets = [];
  const ajouter = (contenu) => { objets.push(contenu); return objets.length; };
  const catalogue = ajouter(null), arbre = ajouter(null);
  const fPolice = ajouter('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fGras = ajouter('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  // Logo : image RGB + masque alpha (flux Flate déjà compressés, stockés en base64).
  const binaire = (b64) => Buffer.from(b64, 'base64').toString('latin1');
  const masque = binaire(LOGO.alpha), pixels = binaire(LOGO.rgb);
  const idMasque = ajouter(`<< /Type /XObject /Subtype /Image /Width ${LOGO.largeur} /Height ${LOGO.hauteur} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${masque.length} >>\nstream\n${masque}\nendstream`);
  const idLogo = ajouter(`<< /Type /XObject /Subtype /Image /Width ${LOGO.largeur} /Height ${LOGO.hauteur} /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask ${idMasque} 0 R /Filter /FlateDecode /Length ${pixels.length} >>\nstream\n${pixels}\nendstream`);
  const ids = [];
  const pied = d.pied || (d.modele ? 'Convention-cadre FORMALYS CONSEIL – version ' + VERSION_CONVENTION.replace('v', '') + ' (modèle)' : 'FORMALYS CONSEIL – Convention-cadre ' + VERSION_CONVENTION + ' – ' + d.reference);
  pages.forEach((elements, i) => {
    const flux = [];
    // Double cadre bleu et or.
    flux.push(`${MARINE} RG 1.2 w 28 28 ${(LARGEUR - 56).toFixed(2)} ${(HAUTEUR - 56).toFixed(2)} re S ${OR} RG 0.5 w 33.5 33.5 ${(LARGEUR - 67).toFixed(2)} ${(HAUTEUR - 67).toFixed(2)} re S`);
    elements.forEach((l) => {
      if (l.brut) { flux.push(l.brut); return; }
      flux.push(`BT ${l.couleur} rg /${l.gras ? 'F2' : 'F1'} ${l.taille} Tf ${l.tw ? l.tw.toFixed(3) + ' Tw ' : ''}${l.x.toFixed(2)} ${l.y.toFixed(2)} Td (${echapper(versCp1252(l.t))}) Tj ${l.tw ? '0 Tw ' : ''}ET`);
    });
    const txtPied = pied + ' – page ' + (i + 1) + ' / ' + pages.length;
    flux.push(`BT ${GRIS} rg /F1 7.8 Tf ${((LARGEUR - largeurTexte(txtPied, false, 7.8)) / 2).toFixed(2)} 46 Td (${echapper(versCp1252(txtPied))}) Tj ET`);
    const contenu = flux.join('\n');
    const idFlux = ajouter(`<< /Length ${contenu.length} >>\nstream\n${contenu}\nendstream`);
    ids.push(ajouter(`<< /Type /Page /Parent ${arbre} 0 R /MediaBox [0 0 ${LARGEUR} ${HAUTEUR}] /Resources << /Font << /F1 ${fPolice} 0 R /F2 ${fGras} 0 R >> /XObject << /Logo ${idLogo} 0 R >> >> /Contents ${idFlux} 0 R >>`));
  });
  objets[catalogue - 1] = `<< /Type /Catalog /Pages ${arbre} 0 R >>`;
  objets[arbre - 1] = `<< /Type /Pages /Kids [${ids.map((i) => i + ' 0 R').join(' ')}] /Count ${ids.length} >>`;

  // Contenu ASCII (accents échappés en octal) + flux binaires lus en latin1 : 1 caractère = 1 octet.
  let sortie = '%PDF-1.4\n';
  const positions = [];
  objets.forEach((o, i) => { positions.push(sortie.length); sortie += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const debutXref = sortie.length;
  sortie += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n` + positions.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('');
  sortie += `trailer\n<< /Size ${objets.length + 1} /Root ${catalogue} 0 R >>\nstartxref\n${debutXref}\n%%EOF\n`;
  return Uint8Array.from(sortie, (c) => c.charCodeAt(0) & 0xFF);
}
