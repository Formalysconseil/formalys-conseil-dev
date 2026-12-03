/* Assistant conversationnel de l'espace client.
 *
 *   POST /api/assistant   { message, historique? }  -> { reponse }
 *
 * Réservé aux utilisateurs connectés. Répond en s'appuyant uniquement sur
 * le catalogue des formalités FORMALYS CONSEIL et sur les dossiers VISIBLES
 * par l'utilisateur qui pose la question (mêmes règles de visibilité que
 * /api/dossiers) — jamais sur les dossiers d'un autre client.
 *
 * Nécessite la variable d'environnement ANTHROPIC_API_KEY (clé API Claude,
 * créée sur console.anthropic.com). Optionnel : ANTHROPIC_MODEL (par défaut
 * un modèle économique, suffisant pour ce cas d'usage).
 */

import { gerer, json, ErreurHttp, exigerSession, lireCorps } from './lib/auth.js';
import { lister, formuleTexte, TABLES } from './lib/airtable.js';
import { versDossier } from './lib/modele-dossier.js';
import { FORMALITES, GRILLE_VALIDITE, ETAPES } from './lib/catalogue.js';
import { magasin } from './lib/stockage.js';
import { INFOS_VALIDEES } from './lib/assistant-infos.js';

const MODELE_DEFAUT = 'claude-haiku-5-5';
const MAX_TOKENS = 700;
const MAX_TOUR_HISTORIQUE = 8; // derniers échanges conservés, pour limiter le coût
const PLAFOND_JOUR_DEFAUT = 40; // messages par utilisateur et par jour

/* Compteur d'usage quotidien par utilisateur, sur Netlify Blobs (comme le
   stockage des pièces). Le plafond est vérifié et incrémenté AVANT tout
   appel à l'API Anthropic : au-delà, aucun appel n'est déclenché, donc
   aucun coût. */
async function verifierEtIncrementerPlafond(u) {
  const plafond = Number(process.env.ASSISTANT_PLAFOND_JOUR || PLAFOND_JOUR_DEFAUT);
  const m = await magasin('assistant-quota');
  const jour = new Date().toISOString().slice(0, 10);
  const cle = `${u.id}:${jour}`;
  const actuel = Number(await m.get(cle, { type: 'text' })) || 0;
  if (actuel >= plafond) {
    throw new ErreurHttp(429, 'plafond', `Vous avez atteint la limite de ${plafond} messages par jour pour l'assistant. Vos juristes FORMALYS CONSEIL restent joignables directement.`);
  }
  await m.set(cle, String(actuel + 1));
}

/* Résumé compact du catalogue (une ligne par formalité), construit une
   seule fois au démarrage de la fonction plutôt qu'à chaque appel. */
const CATALOGUE_TEXTE = FORMALITES
  .map((f) => {
    const tarif = typeof f.honoraires === 'number'
      ? `${f.honoraires.toFixed(2)} € HT d'honoraires FORMALYS, hors frais officiels de greffe/annonce/INPI`
      : 'tarif sur devis';
    return `- ${f.libelle} (${tarif})`;
  })
  .join('\n');

/* Prochaine étape de la frise (ETAPES, lib/catalogue.js), pour que l'assistant
   puisse répondre à « et après ? » sans inventer. null si terminé/inconnu. */
function etapeSuivante(statutId) {
  const actuelle = ETAPES.find((e) => e.id === statutId);
  if (!actuelle || actuelle.termine || actuelle.rang < 0) return null;
  const apres = ETAPES.filter((e) => e.rang > actuelle.rang);
  if (!apres.length) return null;
  const rangMin = Math.min(...apres.map((e) => e.rang));
  return apres.find((e) => e.rang === rangMin) || null;
}

function dateFr(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

export async function dossiersVisibles(u) {
  let formule;
  if (u.role === 'admin') formule = undefined;
  else if (u.role === 'referent') formule = `{Client ID}=${formuleTexte(u.clientId || '—')}`;
  else formule = `{Déposant ID}=${formuleTexte(u.id)}`;
  const recs = await lister(TABLES.dossiers(), { formule, tri: { champ: 'Mis à jour le', sens: 'desc' } });
  return recs.slice(0, 15).map((r) => versDossier(r, { admin: false }));
}

function contexteDossiers(dossiers) {
  if (!dossiers.length) return "Cet utilisateur n'a actuellement aucun dossier chez FORMALYS CONSEIL.";
  return dossiers.map((d) => {
    const pieces = d.piecesARefaire && d.piecesARefaire.length
      ? ` — pièces à refaire : ${d.piecesARefaire.map((p) => p.type || p.nom).join(', ')}`
      : '';
    const depose = dateFr(d.deposeLe);
    const depotTxt = depose ? ` — reçu par les équipes FORMALYS CONSEIL le ${depose}` : (d.statut === 'brouillon' ? ' — dépôt pas encore finalisé par le client' : '');
    const suivante = etapeSuivante(d.statut);
    const suiteTxt = suivante ? ` — prochaine étape : ${suivante.libelle}` : (d.statut === 'valide' ? ' — formalité terminée, aucune étape restante' : '');
    return `- Réf. ${d.reference} — ${d.formalite || 'formalité non précisée'} — ${d.denomination || 'société non précisée'}${d.siren ? ` (SIREN ${d.siren})` : ''} — statut actuel : ${d.statutLibelle}${depotTxt}${suiteTxt}${pieces}`;
  }).join('\n');
}

function systemPrompt(u, dossiers) {
  return `Tu es l'assistant du portail client de FORMALYS CONSEIL, cabinet de formalités juridiques et administratives (immatriculations, modifications statutaires, dépôts d'actes...).

Tu réponds à ${u.prenom} ${u.nom}, de la société ${u.clientNom || '(non précisée)'}.

RÈGLES STRICTES :
- Tu réponds UNIQUEMENT à partir des informations ci-dessous (catalogue des formalités et dossiers de cet utilisateur). N'invente jamais un statut, un montant ou un délai qui n'y figure pas.
- Tu ne donnes pas de conseil juridique personnalisé engageant (ex. "ces statuts sont valables", "vous ne risquez rien") : pour toute question de fond juridique au-delà d'une information générale sur le déroulement d'une formalité, oriente vers "vos juristes FORMALYS CONSEIL" (contact dans l'espace client).
- Tu ne parles jamais des dossiers ou données d'une autre société que celle de l'utilisateur.
- Si tu ne sais pas, dis-le simplement et propose de contacter FORMALYS CONSEIL plutôt que de deviner.
- Réponds en français, de façon concise et professionnelle, sans formules creuses.
- Rédige en phrases fluides, comme à l'oral avec un client, plutôt qu'en liste à puces systématique. Le gras (**...**) est réservé à un seul élément vraiment saillant par réponse (la référence du dossier, ou rien du tout) — ne mets jamais en gras chaque ligne ou chaque libellé.
- Quand on te demande où en est un dossier, intègre dans une réponse naturelle : la date à laquelle il a été reçu par les équipes FORMALYS CONSEIL (si connue), le statut actuel, et la prochaine étape du parcours (si elle est fournie) — sans inventer de délai ni de date que tu n'as pas, et sans présenter ces trois informations comme une liste formelle.

${INFOS_VALIDEES}

CATALOGUE DES FORMALITÉS (honoraires FORMALYS CONSEIL, grille valable jusqu'au ${GRILLE_VALIDITE}, hors frais officiels de greffe/annonce légale/INPI) :
${CATALOGUE_TEXTE}

DOSSIERS DE CET UTILISATEUR (les plus récents) :
${contexteDossiers(dossiers)}`;
}

export default gerer(async (request) => {
  const u = await exigerSession(request);
  if (request.method !== 'POST') throw new ErreurHttp(405, 'methode', 'Méthode non autorisée.');
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new ErreurHttp(500, 'configuration', "La variable d'environnement ANTHROPIC_API_KEY n'est pas définie sur ce site.");
  }

  const corps = await lireCorps(request);
  const message = String(corps.message || '').trim().slice(0, 2000);
  if (!message) throw new ErreurHttp(400, 'message', 'Message vide.');

  const historiqueRecu = Array.isArray(corps.historique) ? corps.historique : [];
  const historique = historiqueRecu
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.contenu === 'string')
    .slice(-MAX_TOUR_HISTORIQUE)
    .map((m) => ({ role: m.role, content: String(m.contenu).slice(0, 2000) }));

  await verifierEtIncrementerPlafond(u);

  const dossiers = await dossiersVisibles(u);

  const reponseApi = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || MODELE_DEFAUT,
      max_tokens: MAX_TOKENS,
      system: systemPrompt(u, dossiers),
      messages: [...historique, { role: 'user', content: message }]
    })
  });

  if (!reponseApi.ok) {
    const detail = await reponseApi.text().catch(() => '');
    console.error('[assistant]', reponseApi.status, detail);
    throw new ErreurHttp(502, 'assistant', "L'assistant est momentanément indisponible. Réessayez dans un instant.");
  }

  const donnees = await reponseApi.json();
  const reponse = (donnees.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim()
    || "Je n'ai pas pu formuler de réponse, pouvez-vous reformuler votre question ?";

  return json({ reponse });
});

export const config = { path: '/api/assistant' };
