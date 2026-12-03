/* Traduction enregistrement Airtable <-> dossier, et règles de visibilité.
 * Partagé par dossiers.js et pieces.js. */

import { etapeParLibelle, etapeParId, provisionPour, FRAIS_OFFICIELS } from './catalogue.js';
import { obtenir, TABLES } from './airtable.js';
import { ErreurHttp } from './auth.js';

export const CHAMP_PIECES = () => process.env.AIRTABLE_CHAMP_PIECES || 'Pièces client';
export const CHAMP_FINAUX = () => process.env.AIRTABLE_CHAMP_FINAUX || 'Documents finaux';
/* Pour le téléversement, Airtable attend de préférence l'IDENTIFIANT du champ
   (fld…). Valeurs par défaut : celles de la base « FORMALYS CONSEIL — Portail
   client » créée pour ce projet ; à remplacer via les variables
   d'environnement si vous utilisez une autre base. */
export const ID_CHAMP_PIECES = () => CHAMP_PIECES();
export const ID_CHAMP_FINAUX = () => CHAMP_FINAUX();

/* Le type de pièce est porté par le nom du fichier : « [Statuts] statuts.pdf ».
   Simple, lisible directement dans Airtable, et sans champ annexe à tenir
   synchronisé avec la liste des pièces jointes. */
export function versPiece(a) {
  const m = String(a.filename || '').match(/^\[([^\]]+)\]\s*(.*)$/);
  return { id: a.id, nom: m ? m[2] : a.filename, type: m ? m[1] : '', url: a.url, taille: a.size || 0, mime: a.type || '' };
}

export const CHAMP_STOCKEES = 'Pièces stockées (JSON)';
export const CHAMP_CONTROLE = 'Contrôle pièces (JSON)';

/* Pièce rangée sur Netlify Blobs : téléchargée via /api/fichier (droits revérifiés). */
export const versPieceStockee = (dossierId) => (p) => ({
  id: p.cle, nom: p.nom, type: p.type || '', taille: p.taille || 0, mime: p.mime || '', date: p.date || '',
  url: `/api/fichier?dossier=${encodeURIComponent(dossierId)}&cle=${encodeURIComponent(p.cle)}`
});

export function jsonObjet(brut) {
  try { const v = JSON.parse(brut || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { return {}; }
}
const montant = (v) => (typeof v === 'number' ? v : null);

export function jsonListe(brut) {
  try {
    const v = JSON.parse(brut || '[]');
    return Array.isArray(v) ? v : [];
  } catch (e) { return []; }
}

export function versDossier(rec, { admin = false } = {}) {
  const f = rec.fields || {};
  const statutLib = String((f['Statut'] && f['Statut'].name) || f['Statut'] || '');
  const etape = etapeParLibelle(statutLib) || etapeParId('brouillon');
  const prenom = String(f['Déposant'] || '').split(' ')[0];
  const d = {
    id: rec.id,
    reference: f['Référence'] || '',
    siren: f['SIREN'] || '',
    denomination: f['Dénomination'] || '',
    formeSociale: f['Forme sociale'] || '',
    capitalSocial: typeof f['Capital social'] === 'number' ? f['Capital social'] : null,
    mandataires: String(f['Mandataires sociaux'] || '').split('\n').filter(Boolean),
    codeFormalite: f['Code formalité'] || '',
    formalite: f['Formalité'] || '',
    honoraires: typeof f['Honoraires HT'] === 'number' ? f['Honoraires HT'] : null,
    statut: etape.id,
    statutLibelle: etape.libelle,
    avancement: etape.avancement,
    clientId: f['Client ID'] || '',
    clientNom: f['Client'] || '',
    deposantId: f['Déposant ID'] || '',
    deposantNom: f['Déposant'] || '',
    deposantPrenom: prenom,
    deposantEmail: f['Email déposant'] || '',
    deposeLe: f['Déposé le'] || '',
    creeLe: f['Créé le'] || rec.createdTime || '',
    misAJourLe: f['Mis à jour le'] || '',
    commentaire: f['Commentaire client'] || '',
    messageClient: f['Message au client'] || '',
    numeroInpi: f['N° de dossier INPI'] || '',
    historique: jsonListe(f['Historique (JSON)']),
    pieces: (f[CHAMP_PIECES()] || []).map(versPiece).concat(jsonListe(f[CHAMP_STOCKEES]).map(versPieceStockee(rec.id))),
    documentsFinaux: (f[CHAMP_FINAUX()] || []).map(versPiece),
    fraisGreffe: montant(f['Frais de greffe']),
    fraisAnnonce: montant(f["Frais d'annonce légale"]),
    autresFrais: montant(f['Autres frais']),
    honorairesCatalogue: typeof f['Honoraires catalogue HT'] === 'number' ? f['Honoraires catalogue HT'] : null,
    remisePourcent: typeof f['Remise partenaire (%)'] === 'number' ? f['Remise partenaire (%)'] : 0,
    provisionEstimee: provisionPour(f['Code formalité'] || ''),
    provisionRecueLe: f['Provision reçue le'] || '',
    provisionPayee: typeof f['Provision payée'] === 'number' ? f['Provision payée'] : null,
    acompteHonoraires: typeof f['Acompte honoraires TTC'] === 'number' ? f['Acompte honoraires TTC'] : 0,
    paiementStripe: f['Paiement Stripe'] || '',
    provisionDemandeeLe: f['Provision demandée le'] || '',
    relancesProvision: typeof f['Relances provision'] === 'number' ? f['Relances provision'] : 0,
    dernRelanceProvision: f['Dernière relance provision'] || '',
    relancesFacture: typeof f['Relances facture'] === 'number' ? f['Relances facture'] : 0,
    dernRelanceFacture: f['Dernière relance facture'] || '',
    fraisAttendus: !!FRAIS_OFFICIELS[f['Code formalité']] && (FRAIS_OFFICIELS[f['Code formalité']].greffe > 0 || FRAIS_OFFICIELS[f['Code formalité']].jal > 0),
    numeroFacture: f['N° de facture'] || '',
    factureLe: f['Facturé le'] || '',
    facturePayeeLe: f['Facture payée le'] || '',
    relances: typeof f['Relances'] === 'number' ? f['Relances'] : 0,
    derniereRelance: f['Dernière relance'] || ''
  };
  // Instructions de virement de la provision (seulement tant qu'elle n'est pas reçue).
  d.provisionDue = typeof d.provisionEstimee === 'number' && d.provisionEstimee > 0 && !d.provisionRecueLe && d.statut !== 'brouillon' && d.statut !== 'annule';
  d.virement = d.provisionDue && process.env.FORMALYS_IBAN ? { iban: process.env.FORMALYS_IBAN, bic: process.env.FORMALYS_BIC || '', beneficiaire: 'FORMALYS CONSEIL', reference: d.reference } : null;
  d.fraisTotal = [d.fraisGreffe, d.fraisAnnonce, d.autresFrais].reduce((t, v) => t + (v || 0), 0);
  // Contrôle pièce par pièce (conforme / à refaire) posé par FORMALYS.
  const controle = jsonObjet(f[CHAMP_CONTROLE]);
  d.pieces.forEach((p) => { if (controle[p.id]) p.controle = controle[p.id]; });
  d.piecesARefaire = d.pieces.filter((p) => p.controle && p.controle.etat === 'ko'
    && !d.pieces.some((q) => q !== p && q.type === p.type && String(q.date || '') > String(p.controle.date || '')));
  if (admin) {
    const syn = jsonObjet(f['Synthèse IA (JSON)']);
    d.syntheseIA = Object.keys(syn).length ? syn : null;
    const sug = jsonObjet(f['Suggestions IA (JSON)']);
    d.pieces.forEach((p) => { if (sug[p.id]) p.suggestionIA = sug[p.id]; });
    d.noteInterne = f['Note interne'] || '';
    d.assigneId = f['Assigné à ID'] || '';
    d.assigneNom = f['Assigné à'] || '';
  }
  return d;
}

export function peutVoir(u, rec) {
  const f = rec.fields || {};
  if (u.role === 'admin') return true;
  if (u.role === 'referent') return !!u.clientId && f['Client ID'] === u.clientId;
  return f['Déposant ID'] === u.id;
}

export async function dossierAccessible(u, id) {
  if (!id || !String(id).startsWith('rec')) throw new ErreurHttp(400, 'identifiant', 'Identifiant de dossier manquant ou invalide.');
  const rec = await obtenir(TABLES.dossiers(), id);
  // Même réponse « introuvable » qu'il n'existe pas ou qu'il appartienne à un
  // autre client : on ne confirme jamais l'existence d'un dossier d'autrui.
  if (!rec || !peutVoir(u, rec)) throw new ErreurHttp(404, 'introuvable', 'Dossier introuvable.');
  return rec;
}

export const entreeHistorique = (u, texte) => ({
  date: new Date().toISOString(),
  auteur: u.role === 'admin' ? 'FORMALYS CONSEIL' : `${u.prenom} ${u.nom}`.trim(),
  texte
});

export function ajouterHistorique(rec, entree) {
  return JSON.stringify(jsonListe((rec.fields || {})['Historique (JSON)']).concat([entree]));
}
