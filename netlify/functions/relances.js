/* Relances automatiques — fonction planifiée, du lundi au vendredi à 7 h UTC
 * (8 h ou 9 h à Paris selon la saison).
 *
 *  1. Client : quand FORMALYS a demandé des pièces et que rien n'a bougé,
 *     relance par e-mail à J+3 puis à J+7 (deux relances au plus).
 *  2. FORMALYS : récapitulatif interne des dossiers à traiter depuis plus de
 *     2 jours et des dossiers en attente du client depuis plus de 7 jours.
 *
 * Sans boîte d'envoi configurée (SMTP), rien n'est envoyé ni marqué.
 */
import { lister, modifier, TABLES } from './lib/airtable.js';
import { airtableConfigure } from './lib/airtable.js';
import { versDossier } from './lib/modele-dossier.js';
import { etapeParId } from './lib/catalogue.js';
import { envoyerMail, smtpConfigure, adresseNotificationInterne } from './lib/smtp.js';
import { mailRelance, mailRecapInterne } from './lib/mails.js';

const JOUR = 86400000;
const PALIERS = [3, 7]; // jours après la demande de pièces

export async function executerRelances(maintenant = Date.now()) {
  if (!airtableConfigure() || !smtpConfigure()) return { relances: 0, recap: false, raison: 'configuration' };
  const recs = await lister(TABLES.dossiers());
  const dossiers = recs.map((r) => versDossier(r, { admin: true }));
  let relances = 0;
  for (const d of dossiers.filter((x) => x.statut === 'attente')) {
    const depuis = (maintenant - new Date(d.misAJourLe || d.deposeLe).getTime()) / JOUR;
    const palier = PALIERS[d.relances];
    if (palier === undefined || depuis < palier) continue;
    const r = await envoyerMail(mailRelance(d, d.relances + 1));
    if (r && r.envoye !== false) {
      await modifier(TABLES.dossiers(), d.id, { 'Relances': d.relances + 1, 'Dernière relance': new Date(maintenant).toISOString() });
      relances++;
    }
  }
  const aTraiter = dossiers.filter((d) => ['recu', 'analyse'].includes(d.statut) && maintenant - new Date(d.deposeLe).getTime() > 2 * JOUR);
  const attente = dossiers.filter((d) => d.statut === 'attente' && maintenant - new Date(d.misAJourLe || d.deposeLe).getTime() > 7 * JOUR);
  let recap = false;
  const interne = adresseNotificationInterne();
  if (interne && (aTraiter.length || attente.length)) {
    await envoyerMail({ to: interne, ...mailRecapInterne(aTraiter, attente, maintenant) });
    recap = true;
  }
  return { relances, recap, etape: etapeParId('attente').libelle };
}

export default async () => {
  try {
    const r = await executerRelances();
    console.log('[relances]', JSON.stringify(r));
  } catch (e) { console.error('[relances]', e); }
};

export const config = { schedule: '0 7 * * 1-5' };
