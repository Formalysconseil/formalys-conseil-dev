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
import { mailRelance, mailRelanceProvision, mailRelanceFacture, mailRecapInterne, provisionDue } from './lib/mails.js';
import { calculerFacture } from './lib/facture.js';

const JOUR = 86400000;
const PALIERS = [3, 7]; // jours après la demande de pièces
const PALIERS_FACTURE = [7, 14]; // jours après l'envoi de la facture : deux rappels au plus
const PALIERS_PROVISION = [3, 7]; // jours après la demande de provision (puis après chaque relance)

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
  // Provision pour frais officiels demandée et pas reçue : relance à J+3 puis J+7 (deux au plus).
  let relancesProvision = 0;
  for (const d of dossiers.filter((x) => ['recu', 'analyse', 'attente', 'depose', 'greffe'].includes(x.statut) && provisionDue(x) && x.provisionDemandeeLe)) {
    const palier = PALIERS_PROVISION[d.relancesProvision];
    if (palier === undefined) continue;
    const depuis = (maintenant - new Date(d.provisionDemandeeLe).getTime()) / JOUR;
    if (depuis < palier) continue;
    const r = await envoyerMail(mailRelanceProvision(d, d.relancesProvision + 1));
    if (r && r.envoye !== false) {
      await modifier(TABLES.dossiers(), d.id, { 'Relances provision': d.relancesProvision + 1, 'Dernière relance provision': new Date(maintenant).toISOString() });
      relancesProvision++;
    }
  }
  // Facture envoyée et pas réglée : rappel à J+7 puis J+14 (deux au plus), jusqu'à règlement.
  let relancesFacture = 0;
  for (const d of dossiers.filter((x) => x.numeroFacture && x.factureLe && !x.facturePayeeLe && x.deposantEmail)) {
    const palier = PALIERS_FACTURE[d.relancesFacture];
    if (palier === undefined) continue;
    const k = calculerFacture(d);
    if (!(k.net > 0)) continue;
    if ((maintenant - new Date(d.factureLe).getTime()) / JOUR < palier) continue;
    const r = await envoyerMail(mailRelanceFacture(d, k, d.relancesFacture + 1));
    if (r && r.envoye !== false) {
      await modifier(TABLES.dossiers(), d.id, { 'Relances facture': d.relancesFacture + 1, 'Dernière relance facture': new Date(maintenant).toISOString() });
      relancesFacture++;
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
  return { relances, relancesProvision, relancesFacture, recap, etape: etapeParId('attente').libelle };
}

export default async () => {
  try {
    const r = await executerRelances();
    console.log('[relances]', JSON.stringify(r));
  } catch (e) { console.error('[relances]', e); }
};

export const config = { schedule: '0 7 * * 1-5' };
