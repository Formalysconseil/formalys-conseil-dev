/* Contrôle des pièces par IA (Claude) : SUGGESTION uniquement.
 *
 * Pour chaque pièce du client, Claude lit le document (PDF ou image) et propose un verdict
 * (conforme · à refaire · doute) avec un motif d'une phrase. La suggestion n'est visible que
 * de l'équipe FORMALYS CONSEIL, qui la confirme d'un clic : rien n'est refusé au client
 * sans validation humaine.
 *
 * Variables d'environnement (Netlify) :
 *   ANTHROPIC_API_KEY   clé d'API Anthropic (jamais côté navigateur)
 *   FORMALYS_IA_MODELE  modèle (défaut : claude-haiku-5-5, rapide : une fonction Netlify doit répondre en 10 s ;
 *                       passer à claude-sonnet-5-5 pour plus de finesse si le délai le permet)
 */
export const iaConfiguree = () => !!process.env.ANTHROPIC_API_KEY;
export const modeleIA = () => process.env.FORMALYS_IA_MODELE || 'claude-haiku-5-5';
export const CHAMP_SUGGESTIONS = 'Suggestions IA (JSON)';

const MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
export const typeMime = (nom) => MIME[String(nom || '').split('.').pop().toLowerCase()] || null;

/* Points à vérifier selon la nature de la pièce (le type est le libellé de la case remplie par le client). */
const CRITERES = [
  [/identit|passeport|cni/i, ["Le document est une pièce d'identité (carte nationale d'identité, passeport ou titre de séjour).", 'Recto ET verso présents si c\'est une carte.', "Document lisible, non coupé, non flou ; date de validité non dépassée si elle est visible.", "Le nom correspond, si la formalité l'indique, à la personne concernée."]],
  [/non-condamnation|filiation/i, ['Déclaration de non-condamnation et de filiation datée et SIGNÉE.', 'Mentions de l\'état civil complètes (nom, prénoms, date et lieu de naissance, filiation).']],
  [/jouissance|domicili|siège|bail|justificatif de/i, ['Le document justifie bien la jouissance des locaux (bail, contrat de domiciliation, titre de propriété, attestation).', 'Daté, signé, et nominatif (société ou futur dirigeant) ; adresse du siège lisible.', 'Un justificatif de moins de 3 mois est exigé pour une facture ou une quittance (pas pour un bail).']],
  [/pv|décision|assemblée|nomination|délibération/i, ['Il s\'agit d\'un procès-verbal ou d\'une décision écrite de l\'associé unique / des associés.', 'Date, résolutions claires, SIGNATURES présentes, dénomination de la société cohérente.', 'Toutes les pages sont présentes (pagination).']],
  [/statuts/i, ['Statuts de la société : dénomination, forme, objet, capital, siège, durée.', 'Dernière page signée, version à jour, aucune page manquante.']],
  [/pouvoir|mandat/i, ['Pouvoir daté et signé au profit de FORMALYS CONSEIL.', 'Le signataire est identifié (nom, qualité).']],
  [/dépôt des fonds|fonds|capital/i, ["Attestation ou certificat de dépôt des fonds établi par une banque, un notaire ou la Caisse des dépôts.", 'Montant, date et identité de la société cohérents.']],
  [/annonce/i, ["Attestation de parution d'une annonce légale (journal habilité, date, société, objet)."]],
  [/démission|acceptation/i, ['Lettre datée et SIGNÉE, avec identité et fonction exercée.']]
];
export function criteresPour(type) {
  const t = String(type || '');
  const trouves = CRITERES.filter(([re]) => re.test(t)).flatMap(([, c]) => c);
  return trouves.length ? trouves : ["Le document correspond bien à l'intitulé de la case dans laquelle il a été déposé.", 'Document lisible, complet, daté et signé quand c\'est requis.'];
}

const OUTIL_AVIS = {
  name: 'rendre_avis',
  description: 'Rend l\'avis de conformité sur la pièce contrôlée.',
  input_schema: {
    type: 'object',
    properties: {
      verdict: { type: 'string', enum: ['conforme', 'a_refaire', 'doute'] },
      motif: { type: 'string', description: 'Une phrase claire (adressée au client si la pièce est à refaire).' },
      constats: { type: 'array', items: { type: 'string' }, maxItems: 4, description: 'Constats factuels courts.' }
    },
    required: ['verdict', 'motif']
  }
};

const SYSTEME = `Tu es juriste formaliste chez FORMALYS CONSEIL. Tu contrôles UNE pièce déposée par un client pour une formalité d'entreprise en France (greffe / guichet unique de l'INPI).
Tu rends un avis sur la CONFORMITÉ APPARENTE de la pièce, pas un avis juridique définitif : un juriste humain relit ton avis.
Rends ton avis en appelant l'outil rendre_avis (verdict, motif d'une phrase — adressée au client si la pièce est à refaire, ex. « Le PV n'est pas signé. » —, et quelques constats factuels courts).
Règles : "a_refaire" seulement si tu constates un défaut précis (signature absente, page manquante, illisible, mauvais document, périmé, mauvaise société). "doute" si tu ne peux pas trancher (scan de mauvaise qualité, document ambigu). "conforme" si tout ce qui est vérifiable est en ordre. Ne devine jamais une information absente du document. Maximum 4 constats.`;

export function contexteDemande({ dossier, piece }) {
  const criteres = criteresPour(piece.type);
  return [`Formalité demandée : ${dossier.formalite || '—'}`, `Société : ${dossier.denomination || '—'}${dossier.siren ? ' (SIREN ' + dossier.siren + ')' : ''}`,
    `Case dans laquelle le client a déposé le fichier : « ${piece.type || 'Autre'} »`, `Nom du fichier : ${piece.nom}`, '',
    'Points à vérifier :', ...criteres.map((c) => '- ' + c), '', 'Contrôle cette pièce et rends ton avis avec l\'outil rendre_avis.'].join('\n');
}

export function lireVerdict(source) {
  let o = source;
  if (typeof source === 'string') {
    const m = source.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('Réponse de l\'IA illisible.');
    o = JSON.parse(m[0]);
  }
  const verdict = ['conforme', 'a_refaire', 'doute'].includes(o.verdict) ? o.verdict : 'doute';
  return { verdict, motif: String(o.motif || '').trim().slice(0, 300), constats: (Array.isArray(o.constats) ? o.constats : []).map((c) => String(c).slice(0, 200)).slice(0, 4) };
}

/* Analyse une pièce. octets : Buffer/ArrayBuffer. Ne lève que des Error à message affichable. */
export async function analyserPiece({ dossier, piece, octets, appeler = globalThis.fetch }) {
  if (!iaConfiguree()) throw new Error("L'analyse IA n'est pas activée : ajoutez la variable ANTHROPIC_API_KEY dans Netlify.");
  const mime = typeMime(piece.nom);
  if (!mime) return { verdict: 'doute', motif: 'Format Word : non analysable automatiquement, à contrôler à la main.', constats: [], modele: 'aucun', date: new Date().toISOString() };
  const donnees = Buffer.from(octets).toString('base64');
  const bloc = mime === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: mime, data: donnees } }
    : { type: 'image', source: { type: 'base64', media_type: mime, data: donnees } };
  const modele = modeleIA();
  const rep = await appeler('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: modele, max_tokens: 1000, system: SYSTEME,
      // Sortie structurée imposée (outil obligatoire) : plus de réponse en prose impossible à lire.
      tools: [OUTIL_AVIS], tool_choice: { type: 'tool', name: OUTIL_AVIS.name },
      messages: [{ role: 'user', content: [bloc, { type: 'text', text: contexteDemande({ dossier, piece }) }] }]
    })
  });
  const corps = await rep.json().catch(() => ({}));
  if (!rep.ok) throw new Error('Analyse IA indisponible (' + ((corps.error && corps.error.message) || rep.status) + ').');
  const outil = (corps.content || []).find((b) => b.type === 'tool_use' && b.input);
  const texte = (corps.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  let avis;
  try { avis = lireVerdict(outil ? outil.input : texte); }
  catch (e) {
    console.warn('[controle-ia] réponse inexploitable :', corps.stop_reason, String(texte).slice(0, 200));
    avis = { verdict: 'doute', motif: "L'IA n'a pas pu donner d'avis exploitable sur cette pièce : à contrôler à la main.", constats: [] };
  }
  return { ...avis, modele, date: new Date().toISOString() };
}
