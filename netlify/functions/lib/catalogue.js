/* Catalogue des formalités, des étapes de suivi et des types de pièces.
 *
 * SOURCE UNIQUE : les pages HTML ne dupliquent pas ces listes, elles les
 * chargent depuis /api/catalogue au démarrage. Pour ajouter une formalité ou
 * modifier un tarif, il suffit de modifier ce fichier et de redéployer.
 *
 * Tarifs : grille tarifaire FORMALYS CONSEIL, exercice 2026 (20 mai 2026),
 * honoraires HT, hors frais officiels (greffe, annonce légale, INPI…),
 * valables jusqu'au 31/12/2026.
 */

export const GRILLE_VALIDITE = '31/12/2026';

export const FORMALITES = [
  // ── 1. Création & immatriculation ──
  {
    code: '01', categorie: 'Création & immatriculation',
    libelle: 'Immatriculation société commerciale (SARL, SAS, SA…)', honoraires: 155.40, creation: true,
    pieces: [
      "Statuts datés et signés par tous les associés",
      "Attestation de dépôt des fonds (certificat du dépositaire)",
      "Liste des souscripteurs (si SAS ou SA)",
      "Pièce d'identité de chaque dirigeant (recto-verso)",
      "Déclaration de non-condamnation et de filiation de chaque dirigeant",
      "Justificatif du siège (bail, contrat de domiciliation ou attestation d'hébergement)",
      "Acte de nomination des dirigeants (si non nommés dans les statuts)",
      "Rapport du commissaire aux apports (si apport en nature)",
      "Pièce d'identité des bénéficiaires effectifs (si différents des dirigeants)",
      "Lettre d'acceptation du commissaire aux comptes (si nommé)",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '01b', categorie: 'Création & immatriculation',
    libelle: 'Immatriculation société civile (SCI, SCCV…)', honoraires: 120.00, creation: true,
    pieces: [
      "Statuts datés et signés par tous les associés",
      "Liste des souscripteurs",
      "Pièce d'identité de chaque gérant (recto-verso)",
      "Déclaration de non-condamnation et de filiation de chaque gérant",
      "Justificatif du siège (bail, contrat de domiciliation ou attestation d'hébergement)",
      "Acte de nomination du gérant (si non nommé dans les statuts)",
      "Pièce d'identité des bénéficiaires effectifs (si différents des gérants)",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '02', categorie: 'Création & immatriculation',
    libelle: 'Immatriculation établissement secondaire', honoraires: 82.20,
    pieces: [
      "Justificatif de jouissance des locaux (bail, contrat de domiciliation…)",
      "Décision d'ouverture de l'établissement (le cas échéant)",
      "Pièce d'identité du directeur de l'établissement (si nommé)",
      "Déclaration de non-condamnation du directeur (si nommé)",
      "Statuts à jour certifiés conformes (si greffe différent du siège)",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  // ── 2. Modifications statutaires & mandataires ──
  {
    code: '03', categorie: 'Modifications statutaires & mandataires',
    libelle: 'Changement de gérant + RBE', honoraires: 150.00,
    pieces: [
      "PV de décision des associés (nomination / départ du gérant)",
      "Statuts mis à jour (si le gérant est nommé dans les statuts)",
      "Pièce d'identité du nouveau gérant (recto-verso)",
      "Déclaration de non-condamnation et de filiation du nouveau gérant",
      "Répartition du capital à jour (mise à jour du RBE)",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '03b', categorie: 'Modifications statutaires & mandataires',
    libelle: 'Changement de président', honoraires: 130.00,
    pieces: [
      "PV / décision de nomination du président",
      "Statuts mis à jour (si le président est nommé dans les statuts)",
      "Pièce d'identité du nouveau président (recto-verso)",
      "Déclaration de non-condamnation et de filiation du nouveau président",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '03c', categorie: 'Modifications statutaires & mandataires',
    libelle: 'Changement de Directeur Général', honoraires: 130.00,
    pieces: [
      "PV / décision de nomination du Directeur Général",
      "Pièce d'identité du nouveau Directeur Général (recto-verso)",
      "Déclaration de non-condamnation et de filiation du nouveau Directeur Général",
      "Statuts mis à jour (si le Directeur Général est nommé dans les statuts)",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '04', categorie: 'Modifications statutaires & mandataires',
    libelle: "Démission d'un mandataire", honoraires: 120.00,
    pieces: [
      "Lettre de démission",
      "PV prenant acte de la démission",
      "Statuts mis à jour (si le mandataire y est nommé)",
      "Pièce d'identité du remplaçant (si nomination)",
      "Déclaration de non-condamnation du remplaçant (si nomination)",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '05', categorie: 'Modifications statutaires & mandataires',
    libelle: 'Fin de mandat du CAC', honoraires: 150.00,
    pieces: [
      "PV constatant la fin du mandat du commissaire aux comptes",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '06', categorie: 'Modifications statutaires & mandataires',
    libelle: "Nomination d'un CAC", honoraires: 150.00,
    pieces: [
      "PV de nomination du commissaire aux comptes",
      "Lettre d'acceptation du CAC titulaire",
      "Lettre d'acceptation du CAC suppléant (si nommé)",
      "Justificatif d'inscription du CAC à la liste officielle (H2A)",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '07', categorie: 'Modifications statutaires & mandataires',
    libelle: 'Augmentation de capital / Reconstitution', honoraires: 130.00,
    pieces: [
      "PV décidant l'augmentation de capital",
      "Décision constatant la réalisation définitive (le cas échéant)",
      "Statuts mis à jour",
      "Certificat du dépositaire des fonds (si apport en numéraire)",
      "Liste des souscripteurs (si SAS ou SA)",
      "Rapport du commissaire aux apports (si apport en nature)",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  // Ajouts hors grille 2026 (codes 10 à 27) : tarifs validés par cohérence avec la grille officielle 2026 (14/11/2026).
  {
    code: '10', categorie: 'Modifications statutaires & mandataires',
    libelle: 'Transfert de siège (même ressort de greffe)', honoraires: 130.00,
    pieces: [
      "PV de décision du transfert de siège",
      "Statuts mis à jour",
      "Justificatif de jouissance du nouveau siège (bail, domiciliation…)",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '10b', categorie: 'Modifications statutaires & mandataires',
    libelle: 'Transfert de siège (hors ressort de greffe)', honoraires: 180.00,
    pieces: [
      "PV de décision du transfert de siège",
      "Statuts mis à jour",
      "Justificatif de jouissance du nouveau siège (bail, domiciliation…)",
      "Liste des sièges sociaux antérieurs",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '11', categorie: 'Modifications statutaires & mandataires',
    libelle: 'Changement de dénomination sociale', honoraires: 150.00,
    pieces: [
      "PV de décision",
      "Statuts mis à jour",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '12', categorie: 'Modifications statutaires & mandataires',
    libelle: "Modification de l'objet social", honoraires: 120.00,
    pieces: [
      "PV de décision",
      "Statuts mis à jour",
      "Autorisation, agrément ou diplôme (si activité réglementée)",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '13', categorie: 'Modifications statutaires & mandataires',
    libelle: 'Réduction de capital', honoraires: 160.00,
    pieces: [
      "PV décidant la réduction de capital",
      "Rapport du commissaire aux comptes (si CAC)",
      "Décision constatant la réalisation définitive",
      "Statuts mis à jour",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '14', categorie: 'Modifications statutaires & mandataires',
    libelle: 'Transformation de forme (ex. SARL → SAS)', honoraires: 350.00,
    pieces: [
      "PV de transformation",
      "Statuts sous la nouvelle forme",
      "Rapport du commissaire à la transformation (si requis)",
      "PV de nomination des dirigeants (si non nommés dans les statuts)",
      "Pièce d'identité des nouveaux dirigeants (recto-verso)",
      "Déclaration de non-condamnation et de filiation des nouveaux dirigeants",
      "Lettre d'acceptation du commissaire aux comptes (si nommé)",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '15', categorie: 'Modifications statutaires & mandataires',
    libelle: 'Prorogation de la durée de la société', honoraires: 110.00,
    pieces: [
      "PV de décision",
      "Statuts mis à jour",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '16', categorie: 'Modifications statutaires & mandataires',
    libelle: "Changement de date de clôture de l'exercice", honoraires: 90.00,
    pieces: [
      "PV de décision",
      "Statuts mis à jour",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '17', categorie: 'Modifications statutaires & mandataires',
    libelle: 'Cession de parts sociales (SARL, SCI…)', honoraires: 130.00,
    pieces: [
      "Acte de cession de parts enregistré aux impôts",
      "PV d'agrément du cessionnaire (si cession à un tiers)",
      "Statuts mis à jour",
      "Pièce d'identité du cessionnaire (si nouveau bénéficiaire effectif)",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '18', categorie: 'Modifications statutaires & mandataires',
    libelle: 'Modifications multiples dans un même acte (2 à 3 points)', honoraires: 190.00,
    pieces: [
      "PV de décision",
      "Statuts mis à jour",
      "Pièces propres à chaque modification",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  // ── 3. Registre des bénéficiaires effectifs ──
  {
    code: '08', categorie: 'Registre des bénéficiaires effectifs (RBE)',
    libelle: 'Dépôt déclaration RBE (initiale)', honoraires: 35.00,
    pieces: [
      "Pièce d'identité de chaque bénéficiaire effectif",
      "Répartition du capital et des droits de vote",
      "Organigramme de détention (si détention indirecte)",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '09', categorie: 'Registre des bénéficiaires effectifs (RBE)',
    libelle: 'Mise à jour RBE', honoraires: 45.00,
    pieces: [
      "Justificatif du changement (acte de cession, PV…)",
      "Pièce d'identité du nouveau bénéficiaire effectif",
      "Répartition du capital et des droits de vote à jour",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  // ── 4. Comptes annuels ──
  {
    code: '19', categorie: 'Comptes annuels',
    libelle: 'Dépôt des comptes annuels', honoraires: 75.00,
    pieces: [
      "Comptes annuels (bilan, compte de résultat, annexe)",
      "PV d'approbation des comptes et d'affectation du résultat",
      "Rapport du commissaire aux comptes (si CAC)",
      "Rapport de gestion (le cas échéant)",
      "Déclaration de confidentialité des comptes (si souhaitée)",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  // ── 5. Vie de la société ──
  {
    code: '20', categorie: 'Vie de la société',
    libelle: "Mise en sommeil (cessation temporaire d'activité)", honoraires: 90.00,
    pieces: [
      "PV / décision de mise en sommeil",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '21', categorie: 'Vie de la société',
    libelle: "Reprise d'activité après mise en sommeil", honoraires: 90.00,
    pieces: [
      "PV / décision de reprise d'activité",
      "Justificatif des locaux (si nouvelle adresse d'exploitation)",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '22', categorie: 'Vie de la société',
    libelle: "Modification d'un établissement secondaire", honoraires: 82.20,
    pieces: [
      "Décision de modification de l'établissement",
      "Justificatif de jouissance des nouveaux locaux (si transfert)",
      "Pièce d'identité du nouveau directeur (si changement)",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '23', categorie: 'Vie de la société',
    libelle: "Fermeture d'un établissement secondaire", honoraires: 82.20,
    pieces: [
      "Décision de fermeture de l'établissement",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  // ── 6. Dissolution & liquidation ──
  {
    code: '24', categorie: 'Dissolution & liquidation',
    libelle: 'Dissolution anticipée (nomination du liquidateur)', honoraires: 180.00,
    pieces: [
      "PV de dissolution anticipée (nomination du liquidateur)",
      "Pièce d'identité du liquidateur (recto-verso)",
      "Déclaration de non-condamnation et de filiation du liquidateur",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '25', categorie: 'Dissolution & liquidation',
    libelle: 'Clôture de liquidation et radiation', honoraires: 180.00,
    pieces: [
      "Comptes de clôture de liquidation signés du liquidateur",
      "PV de clôture de liquidation (quitus et décharge)",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '26', categorie: 'Dissolution & liquidation',
    libelle: 'Dissolution-liquidation simultanée (associé unique)', honoraires: 290.00,
    pieces: [
      "Décision de dissolution-liquidation de l'associé unique",
      "Comptes de clôture de liquidation",
      "Pièce d'identité du liquidateur (recto-verso)",
      "Déclaration de non-condamnation et de filiation du liquidateur",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  {
    code: '27', categorie: 'Dissolution & liquidation',
    libelle: 'Dissolution sans liquidation (TUP)', honoraires: 195.00,
    pieces: [
      "Décision de dissolution de l'associé unique (personne morale)",
      "Pouvoir signé au profit de FORMALYS CONSEIL"
    ]
  },
  // ── Hors grille ──
  {
    code: 'AUTRE', categorie: 'Autre',
    libelle: 'Autre formalité / opération complexe : fusion, scission, apport partiel… (sur devis)', honoraires: null,
    pieces: ['Toute pièce utile à la compréhension de la demande']
  }
];

/* Mots-clés de recherche (menu des formalités) : les mots qu'un client tape spontanément. */
const MOTS_CLES = {
  '01': 'création créer constitution nouvelle société sas sarl sasu eurl sa kbis',
  '01b': 'création créer constitution sci sccv société civile immobilière',
  '02': 'ouverture établissement secondaire agence succursale bureau',
  '03': 'dirigeant gérant nomination remplacement sarl',
  '03b': 'dirigeant président nomination remplacement sas',
  '03c': 'dirigeant directeur général dg nomination',
  '04': 'départ démission dirigeant gérant président',
  '05': 'commissaire aux comptes cac fin mandat',
  '06': 'commissaire aux comptes cac nomination',
  '07': 'capital augmentation apport',
  '08': 'rbe bénéficiaires effectifs déclaration',
  '09': 'rbe bénéficiaires effectifs mise à jour',
  '10': 'siège adresse déménagement transfert',
  '10b': 'siège adresse déménagement transfert autre ville département',
  '11': 'nom raison sociale dénomination changement',
  '12': 'objet social activité changement',
  '13': 'capital réduction diminution',
  '14': 'transformation forme sarl sas',
  '15': 'prorogation durée',
  '16': 'exercice clôture date',
  '17': 'cession parts vente associé',
  '18': 'plusieurs modifications multiples',
  '19': 'comptes annuels bilan dépôt approbation',
  '20': 'sommeil pause cessation temporaire',
  '21': 'reprise activité',
  '22': 'établissement secondaire modification',
  '23': 'établissement secondaire fermeture',
  '24': 'dissolution liquidation fermeture société',
  '25': 'liquidation clôture radiation fermeture société',
  '26': 'dissolution liquidation radiation fermeture sasu eurl',
  '27': 'tup transmission universelle patrimoine dissolution fusion',
  'AUTRE': 'autre fusion scission apport partiel devis'
};
FORMALITES.forEach((f) => { f.motsCles = MOTS_CLES[f.code] || ''; });

/* Frais officiels ESTIMÉS par formalité (relevé FORMALYS CONSEIL, 2026).
 * greffe = greffe/INPI/RBE en € TTC ; jal = annonce légale en € HT (base haute de la fourchette).
 * Ils servent uniquement à calculer la provision demandée à la souscription : la facture finale
 * reprend les frais réels, sans majoration (surplus rendu ou déduit, manque réclamé). */
export const FRAIS_OFFICIELS = {
  '01': { greffe: 72, jal: 199 }, '01b': { greffe: 99, jal: 222 }, '02': { greffe: 99, jal: 0 },
  '03': { greffe: 227, jal: 109 }, '03b': { greffe: 186, jal: 109 }, '03c': { greffe: 186, jal: 109 },
  '04': { greffe: 186, jal: 109 }, '05': { greffe: 186, jal: 109 }, '06': { greffe: 186, jal: 109 },
  '07': { greffe: 186, jal: 136 }, '10': { greffe: 186, jal: 109 }, '10b': { greffe: 186, jal: 218 },
  '11': { greffe: 186, jal: 199 }, '12': { greffe: 186, jal: 136 }, '13': { greffe: 186, jal: 136 },
  '14': { greffe: 186, jal: 199 }, '15': { greffe: 186, jal: 109 }, '16': { greffe: 186, jal: 150 },
  '17': { greffe: 186, jal: 0 }, '18': { greffe: 186, jal: 400 },
  '08': { greffe: 55, jal: 0 }, '09': { greffe: 41, jal: 0 }, '19': { greffe: 44, jal: 0 },
  '20': { greffe: 70, jal: 0 }, '21': { greffe: 70, jal: 0 }, '22': { greffe: 70, jal: 0 }, '23': { greffe: 44, jal: 0 },
  '24': { greffe: 186, jal: 153 }, '25': { greffe: 13, jal: 111 }, '26': { greffe: 200, jal: 264 }, '27': { greffe: 186, jal: 153 }
};
const TVA_ANNONCE = 1.2, MARGE_PROVISION = 1.1;
/* Provision TTC = (greffe + annonce TTC) + 10 % de marge, arrondie aux 5 € supérieurs. null si non chiffrée. */
export function provisionPour(code) {
  // Provision désactivée par défaut : FORMALYS avance les frais, le client paie à la validation (facture automatique).
  // Pour la réactiver : variable Netlify FORMALYS_PROVISION=oui.
  if (process.env.FORMALYS_PROVISION !== 'oui') return null;
  const f = FRAIS_OFFICIELS[code];
  if (!f) return null;
  return Math.ceil(((f.greffe + f.jal * TVA_ANNONCE) * MARGE_PROVISION) / 5) * 5;
}
FORMALITES.forEach((f) => { const p = provisionPour(f.code); if (p != null) f.provision = p; });

export const formaliteParCode = (code) => FORMALITES.find((f) => f.code === code) || null;

/* Étapes de suivi. « rang » positionne l'étape sur la frise d'avancement
   affichée au client ; « attente » partage le rang de la vérification
   (c'est une pause, pas une avancée). « brouillon » = dépôt commencé mais
   pièces pas encore toutes envoyées : aucun mail n'est parti. */
export const ETAPES = [
  { id: 'brouillon', libelle: 'Dépôt en cours',                   rang: 0, avancement: 0 },
  { id: 'recu',      libelle: 'Dossier reçu',                     rang: 1, avancement: 15 },
  { id: 'analyse',   libelle: 'Vérification des pièces',          rang: 2, avancement: 35 },
  { id: 'attente',   libelle: 'Pièces complémentaires demandées', rang: 2, avancement: 35, actionClient: true },
  { id: 'depose',    libelle: 'Déposé au guichet unique (INPI)',  rang: 3, avancement: 60 },
  { id: 'greffe',    libelle: 'En cours d\'instruction au greffe', rang: 4, avancement: 80 },
  { id: 'valide',    libelle: 'Formalité validée',                rang: 5, avancement: 100, termine: true },
  { id: 'annule',    libelle: 'Annulé',                           rang: -1, avancement: 0, termine: true }
];
/* Messages types proposés à l'admin à chaque étape importante (champ « Message au client »,
 * repris dans l'e-mail). {inpi} est remplacé par le n° de dossier INPI s'il est renseigné. */
export const MODELES_MESSAGES = {
  recu: "Nous avons bien reçu votre dossier. Nos juristes vont vérifier vos pièces sous 24 heures ouvrées et reviennent vers vous en cas de besoin.",
  analyse: "Nous vérifions actuellement la conformité de vos pièces. Aucune action n'est nécessaire de votre part pour le moment.",
  attente: "Pour poursuivre votre formalité, merci de nous transmettre les éléments demandés directement depuis votre espace, dans le détail du dossier. Nous reprenons l'instruction dès réception.",
  depose: "Votre dossier est déposé auprès du guichet unique de l'INPI{inpi}. Les services de l'INPI en ont la charge : nous suivons son traitement et vous informons de la suite.",
  greffe: "Votre dossier est en cours d'instruction par le greffe. Ce délai ne dépend plus de nous ; nous vous prévenons dès qu'une décision est rendue.",
  valide: "Votre formalité est validée. Vos documents définitifs (Kbis, récépissé…) sont disponibles dans votre espace. N'hésitez pas à nous solliciter pour toute question.",
  annule: "Votre dossier a été annulé. Si vous pensez à une erreur ou souhaitez le relancer, répondez simplement à ce message."
};
export const etapeParId = (id) => ETAPES.find((e) => e.id === id) || null;
export const etapeParLibelle = (lib) => ETAPES.find((e) => e.libelle === lib) || null;

/* Frise affichée au client (5 jalons). */
export const JALONS = [
  { rang: 1, libelle: 'Reçu' },
  { rang: 2, libelle: 'Vérification' },
  { rang: 3, libelle: 'Déposé INPI' },
  { rang: 4, libelle: 'Greffe' },
  { rang: 5, libelle: 'Validé' }
];

export const TYPES_PIECES = [
  'PV / décision',
  'Statuts',
  "Pièce d'identité",
  'Déclaration de non-condamnation',
  'Justificatif de siège',
  'Attestation de dépôt des fonds',
  'Lettre de démission / acceptation',
  'Annonce légale',
  'Autre'
];

/* Documents définitifs mis en ligne par FORMALYS pour le client. */
export const TYPES_FINAUX = ['Kbis', 'Extrait RBE', 'Récépissé de dépôt', 'Statuts certifiés conformes', 'Attestation de parution', 'Facture', 'Autre document'];

export const ROLES = {
  salarie: 'Salarié client',
  referent: 'Référent client (voit tous les dossiers de sa société)',
  admin: 'Équipe FORMALYS CONSEIL'
};

export const TAILLE_MAX_PIECE = 20 * 1024 * 1024; // 20 Mo par pièce client (stockage Netlify Blobs, envoi par morceaux)
export const TAILLE_MORCEAU = 3 * 1024 * 1024;
export const TAILLE_MAX_FINAL = 4 * 1024 * 1024; // documents finaux (Kbis…) : pièces jointes Airtable, 4 Mo
export const EXTENSIONS_ACCEPTEES = ['pdf', 'jpg', 'jpeg', 'png', 'doc', 'docx', 'odt'];
