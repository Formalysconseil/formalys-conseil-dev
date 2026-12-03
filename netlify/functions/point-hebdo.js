/* Chaque lundi matin : point de la semaine envoyé à l'équipe. */
import { lister, TABLES, airtableConfigure } from './lib/airtable.js';
import { versDossier } from './lib/modele-dossier.js';
import { envoyerMail, smtpConfigure, adresseNotificationInterne } from './lib/smtp.js';
import { calculerPoint, commenter, mailPoint } from './lib/point-hebdo.js';

export async function executerPointHebdo() {
  const to = adresseNotificationInterne();
  if (!airtableConfigure() || !smtpConfigure() || !to) return { envoye: false };
  const point = calculerPoint((await lister(TABLES.dossiers())).map((r) => versDossier(r, { admin: true })));
  await envoyerMail(mailPoint(point, await commenter(point), to));
  return { envoye: true, anomalies: point.anomalies.length };
}
export default async () => { console.log('[point-hebdo]', JSON.stringify(await executerPointHebdo())); };
export const config = { schedule: '30 6 * * 1' };
