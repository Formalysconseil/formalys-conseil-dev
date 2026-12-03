/* Rédaction assistée : brouillons de messages au client et lecture d'un rejet (greffe / INPI). Texte proposé à l'équipe, jamais envoyé seul. */
import { iaConfiguree, modeleIA } from './controle-ia.js';

export const MODES = {
  'demande-pieces': "Rédige le message au client pour lui demander les pièces manquantes ou à refaire, en listant chaque pièce avec la raison en une phrase et ce qu'il doit faire.",
  'reponse': "Rédige une réponse au message du client ci-dessous, en t'appuyant sur l'état réel du dossier.",
  'resume-client': "Rédige un point d'avancement clair pour le client : où en est son dossier, ce qui a été fait, ce qui reste et le délai raisonnable à annoncer sans promesse ferme.",
  'rejet': "Voici le texte d'un rejet reçu du greffe ou de l'INPI. Explique en termes simples la cause, indique l'action corrective précise pour l'équipe, puis rédige le message au client si une pièce ou une information de sa part est nécessaire (sinon dis-le)."
};
const SYSTEME = `Tu rédiges pour FORMALYS CONSEIL, cabinet de formalités d'entreprise en France. Écris en français, vouvoiement, ton professionnel, chaleureux et concis, sans formule d'envoi ni signature (ajoutées par le système), sans promesse de délai ferme ni conseil juridique engageant. N'invente aucun fait : appuie-toi uniquement sur les éléments fournis. Réponds par le seul texte du message (pour le mode « rejet » : une section « Analyse » puis une section « Message au client »).`;

export async function rediger({ mode, dossier, texte = '', appeler = globalThis.fetch }) {
  if (!iaConfiguree()) throw new Error("La rédaction IA n'est pas activée : ajoutez la variable ANTHROPIC_API_KEY dans Netlify.");
  if (!MODES[mode]) throw new Error('Mode de rédaction inconnu.');
  if ((mode === 'rejet' || mode === 'reponse') && !String(texte).trim()) throw new Error(mode === 'rejet' ? 'Collez le texte du rejet.' : 'Collez le message du client.');
  const refaire = (dossier.pieces || []).filter((p) => p.controle && p.controle.etat === 'ko').map((p) => `- ${p.type || p.nom} : ${p.controle.motif}`);
  const ctx = [`Formalité : ${dossier.formalite}`, `Société : ${dossier.denomination || '—'}`, `Statut : ${dossier.statut}`, `Client : ${dossier.deposantPrenom || ''}`.trim(),
    refaire.length ? 'Pièces à refaire :\n' + refaire.join('\n') : '', dossier.messageClient ? 'Dernier message envoyé au client : ' + dossier.messageClient : '',
    String(texte).trim() ? '\nTexte fourni :\n' + String(texte).trim().slice(0, 6000) : ''].filter(Boolean).join('\n');
  const rep = await appeler('https://api.anthropic.com/v1/messages', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: modeleIA(), max_tokens: 1200, system: SYSTEME, messages: [{ role: 'user', content: MODES[mode] + '\n\n' + ctx }] })
  });
  const corps = await rep.json().catch(() => ({}));
  if (!rep.ok) throw new Error('Rédaction IA indisponible (' + ((corps.error && corps.error.message) || rep.status) + ').');
  const t = (corps.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  if (!t) throw new Error("L'IA n'a rien proposé : réessayez.");
  return t;
}
