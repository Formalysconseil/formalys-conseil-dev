/* Synthèse d'un dossier par IA : lit TOUTES les pièces ensemble et rend, pour l'équipe seulement :
 *   - un résumé en 2-3 phrases et la prochaine action conseillée ;
 *   - les incohérences entre pièces (nom, SIREN, capital, adresse, dates, signataires) ;
 *   - ce qui manque pour que la formalité puisse partir ;
 *   - les données extraites des pièces (dirigeant, société, acte), prêtes à reporter au guichet unique ;
 *   - une priorité de traitement.
 * Suggestion relue par un juriste : aucune décision automatique.
 */
import { iaConfiguree, modeleIA, typeMime } from './controle-ia.js';
import { formaliteParCode } from './catalogue.js';

export const CHAMP_SYNTHESE = 'Synthèse IA (JSON)';
const MAX_PIECES = 8, MAX_OCTETS = 18 * 1024 * 1024;

const OUTIL = {
  name: 'rendre_synthese',
  description: 'Rend la synthèse du dossier : résumé, incohérences, éléments manquants, données extraites, priorité.',
  input_schema: {
    type: 'object',
    properties: {
      resume: { type: 'string', description: '2 à 3 phrases : ce qui est demandé, où en est le dossier.' },
      prochaine_action: { type: 'string', description: 'La prochaine action concrète pour le juriste (une phrase).' },
      priorite: { type: 'string', enum: ['haute', 'normale', 'basse'] },
      raison_priorite: { type: 'string' },
      incoherences: { type: 'array', maxItems: 8, items: { type: 'object', properties: { gravite: { type: 'string', enum: ['bloquant', 'attention'] }, texte: { type: 'string' } }, required: ['gravite', 'texte'] } },
      manquants: { type: 'array', maxItems: 8, items: { type: 'string' }, description: 'Pièces ou informations absentes pour cette formalité.' },
      donnees: {
        type: 'object',
        description: 'Données lues dans les pièces (laisser vide ce qui est absent, ne rien deviner).',
        properties: {
          societe: { type: 'object', properties: { denomination: { type: 'string' }, siren: { type: 'string' }, forme: { type: 'string' }, capital: { type: 'string' }, siege: { type: 'string' } } },
          personne: { type: 'object', description: 'Personne nommée / concernée par la formalité (ex. nouveau dirigeant).', properties: { nom: { type: 'string' }, prenoms: { type: 'string' }, qualite: { type: 'string' }, date_naissance: { type: 'string' }, lieu_naissance: { type: 'string' }, nationalite: { type: 'string' }, adresse: { type: 'string' } } },
          acte: { type: 'object', properties: { nature: { type: 'string' }, date_acte: { type: 'string' }, date_effet: { type: 'string' } } }
        }
      }
    },
    required: ['resume', 'prochaine_action', 'priorite', 'incoherences', 'manquants']
  }
};

const SYSTEME = `Tu es juriste formaliste senior chez FORMALYS CONSEIL (formalités d'entreprise en France : guichet unique INPI, greffes).
On te remet l'ensemble des pièces d'un dossier. Rends une synthèse pour le juriste qui va traiter le dossier, en appelant l'outil rendre_synthese.
Règles : sois factuel et concis ; ne devine jamais une information absente des pièces ; signale en « bloquant » ce qui empêcherait le dépôt (identité différente d'une pièce à l'autre, SIREN ou dénomination différents, pièce manquante essentielle, acte non signé, document périmé) et en « attention » ce qui mérite une vérification. Compare systématiquement les noms, prénoms, dates, SIREN, adresses et montants entre les pièces et avec la demande. Priorité « haute » si le dossier est prêt à partir ou urgent ou bloqué par une erreur simple à corriger, « basse » si le client doit encore fournir l'essentiel.`;

export function contexteSynthese({ dossier, pieces }) {
  const f = formaliteParCode(dossier.codeFormalite);
  const attendues = f ? f.pieces : [];
  return [`Formalité : ${dossier.formalite}`, `Société : ${dossier.denomination || '—'}${dossier.siren ? ' (SIREN ' + dossier.siren + ')' : ''}`,
    `Statut actuel : ${dossier.statut}`, dossier.commentaire ? `Précisions du client : ${dossier.commentaire}` : '',
    '', 'Pièces attendues pour cette formalité :', ...(attendues.length ? attendues.map((p) => '- ' + p) : ['- (non précisées)']),
    '', 'Pièces déposées (dans l\'ordre des documents joints) :', ...pieces.map((p, i) => `${i + 1}. « ${p.type || 'Autre'} » — fichier ${p.nom}`),
    '', 'Rends la synthèse du dossier avec l\'outil rendre_synthese.'].filter((l) => l !== '').join('\n');
}

export function nettoyerSynthese(o) {
  const t = (v, n = 400) => String(v == null ? '' : v).trim().slice(0, n);
  const liste = (a, n) => (Array.isArray(a) ? a : []).slice(0, n);
  const donnees = {};
  for (const [bloc, champs] of Object.entries(o.donnees || {})) {
    if (!champs || typeof champs !== 'object') continue;
    const propre = {};
    for (const [k, v] of Object.entries(champs)) if (t(v)) propre[k] = t(v, 200);
    if (Object.keys(propre).length) donnees[bloc] = propre;
  }
  return {
    resume: t(o.resume, 600), prochaineAction: t(o.prochaine_action, 300),
    priorite: ['haute', 'normale', 'basse'].includes(o.priorite) ? o.priorite : 'normale', raisonPriorite: t(o.raison_priorite, 200),
    incoherences: liste(o.incoherences, 8).map((i) => ({ gravite: i && i.gravite === 'bloquant' ? 'bloquant' : 'attention', texte: t(i && i.texte, 300) })).filter((i) => i.texte),
    manquants: liste(o.manquants, 8).map((m) => t(m, 200)).filter(Boolean), donnees
  };
}

/* pieces : [{ piece (vue dossier), octets }]. Lève une Error à message affichable. */
export async function analyserDossier({ dossier, pieces, appeler = globalThis.fetch }) {
  if (!iaConfiguree()) throw new Error("L'analyse IA n'est pas activée : ajoutez la variable ANTHROPIC_API_KEY dans Netlify.");
  const lisibles = []; let total = 0; const ignorees = [];
  for (const x of pieces.slice(0, MAX_PIECES)) {
    const mime = typeMime(x.piece.nom);
    const taille = x.octets ? (x.octets.byteLength ?? x.octets.length) : 0;
    if (!mime || !taille || total + taille > MAX_OCTETS) { ignorees.push(x.piece.nom); continue; }
    total += taille; lisibles.push({ ...x, mime });
  }
  if (!lisibles.length) throw new Error('Aucune pièce lisible par l\'IA (PDF ou image) dans ce dossier.');
  const contenu = [];
  for (const x of lisibles) {
    contenu.push({ type: 'text', text: `Document « ${x.piece.type || 'Autre'} » (${x.piece.nom}) :` });
    const donnees = Buffer.from(x.octets).toString('base64');
    contenu.push(x.mime === 'application/pdf' ? { type: 'document', source: { type: 'base64', media_type: x.mime, data: donnees } } : { type: 'image', source: { type: 'base64', media_type: x.mime, data: donnees } });
  }
  contenu.push({ type: 'text', text: contexteSynthese({ dossier, pieces: lisibles.map((x) => x.piece) }) });
  const modele = modeleIA();
  const rep = await appeler('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: modele, max_tokens: 2000, system: SYSTEME, tools: [OUTIL], tool_choice: { type: 'tool', name: OUTIL.name }, messages: [{ role: 'user', content: contenu }] })
  });
  const corps = await rep.json().catch(() => ({}));
  if (!rep.ok) throw new Error('Analyse IA indisponible (' + ((corps.error && corps.error.message) || rep.status) + ').');
  const outil = (corps.content || []).find((b) => b.type === 'tool_use' && b.input);
  if (!outil) throw new Error("L'IA n'a pas rendu de synthèse exploitable.");
  return { ...nettoyerSynthese(outil.input), pieces: lisibles.map((x) => x.piece.id), ignorees, modele, date: new Date().toISOString() };
}
