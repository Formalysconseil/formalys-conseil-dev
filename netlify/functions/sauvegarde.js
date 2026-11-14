/* Sauvegarde automatique — fonction planifiée, tous les jours à 3 h UTC.
 *
 * Exporte l'intégralité des tables Airtable (Clients, Utilisateurs, Dossiers)
 * vers un instantané JSON daté, rangé sur Netlify Blobs (magasin « sauvegardes »,
 * distinct des pièces et des compteurs). Les 30 instantanés les plus récents
 * sont conservés, les plus anciens sont supprimés automatiquement.
 *
 * Limite importante à connaître : Airtable attribue ses identifiants de ligne
 * lui-même et ne permet pas de les réimposer à la création. Un instantané
 * restaure donc les VALEURS (utile après une suppression ou une corruption
 * accidentelle), mais une ligne supprimée puis recréée aura un nouvel
 * identifiant — pas l'ancien. Voir DEPLOIEMENT.md pour la procédure de
 * restauration manuelle.
 */
import { lister, airtableConfigure, TABLES } from './lib/airtable.js';
import { magasin } from './lib/stockage.js';
import { envoyerMail, smtpConfigure, adresseNotificationInterne } from './lib/smtp.js';

const RETENTION = 30; // jours d'historique conservés

export async function executerSauvegarde(maintenant = new Date()) {
  if (!airtableConfigure()) return { ok: false, raison: 'configuration' };

  const [clients, utilisateurs, dossiers] = await Promise.all([
    lister(TABLES.clients()),
    lister(TABLES.utilisateurs()),
    lister(TABLES.dossiers())
  ]);

  const instantane = {
    date: maintenant.toISOString(),
    clients, utilisateurs, dossiers,
    compte: { clients: clients.length, utilisateurs: utilisateurs.length, dossiers: dossiers.length }
  };

  const m = await magasin('sauvegardes');
  const cle = `sauvegarde-${maintenant.toISOString().slice(0, 10)}.json`;
  await m.setJSON(cle, instantane);

  // Purge des instantanés au-delà de la rétention.
  const { blobs } = await m.list();
  const cles = blobs.map((b) => b.key).filter((k) => k.startsWith('sauvegarde-')).sort();
  const aSupprimer = cles.slice(0, Math.max(0, cles.length - RETENTION));
  await Promise.all(aSupprimer.map((k) => m.delete(k)));

  return { ok: true, cle, compte: instantane.compte, purges: aSupprimer.length };
}

export default async () => {
  try {
    const r = await executerSauvegarde();
    console.log('[sauvegarde]', JSON.stringify(r));
    if (!r.ok && smtpConfigure() && adresseNotificationInterne()) {
      await envoyerMail({
        to: adresseNotificationInterne(),
        subject: 'FORMALYS CONSEIL — échec de la sauvegarde automatique',
        text: `La sauvegarde quotidienne n'a pas pu s'exécuter (raison : ${r.raison}). Vérifiez la configuration Airtable.`
      });
    }
  } catch (e) {
    console.error('[sauvegarde]', e);
    if (smtpConfigure() && adresseNotificationInterne()) {
      await envoyerMail({
        to: adresseNotificationInterne(),
        subject: 'FORMALYS CONSEIL — échec de la sauvegarde automatique',
        text: `La sauvegarde quotidienne a échoué avec une erreur : ${e && e.message ? e.message : String(e)}.`
      }).catch(() => {});
    }
  }
};

export const config = { schedule: '0 3 * * *' };
