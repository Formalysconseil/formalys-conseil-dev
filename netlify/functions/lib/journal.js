/* Journal des accès et actions sensibles — traçabilité RGPD (qui a fait
 * quoi, quand, sur quel compte), consultable par l'équipe FORMALYS dans
 * admin.html -> Journal des accès.
 *
 * Volontairement limité aux événements sensibles (connexion, échec de
 * connexion, export ou demande RGPD, réinitialisation de mot de passe/2FA,
 * activation/désactivation d'un compte, téléchargement d'une pièce) — pas
 * chaque lecture de page, pour rester lisible et ne pas devenir lui-même un
 * fichier de données personnelles disproportionné.
 *
 * Stocké comme une seule liste JSON dans Netlify Blobs (magasin « journal-
 * acces »), les 500 entrées les plus récentes conservées — même logique de
 * purge que les instantanés de sauvegarde (lib/sauvegarde.js).
 */
import { magasin } from './stockage.js';

const CLE = 'journal';
const MAX_ENTREES = 500;

export async function journaliser(evenement, { acteur, cible, details } = {}) {
  try {
    const m = await magasin('journal-acces');
    const liste = (await m.getJSON(CLE)) || [];
    liste.unshift({
      date: new Date().toISOString(),
      evenement,
      acteur: acteur || '',
      cible: cible || '',
      details: details || ''
    });
    await m.setJSON(CLE, liste.slice(0, MAX_ENTREES));
  } catch (e) {
    // Jamais bloquant pour l'action en cours : une panne de journalisation
    // ne doit jamais empêcher une connexion ou un export légitime.
    console.error('[journal]', e && e.message);
  }
}

export async function lireJournal({ limite = 100 } = {}) {
  try {
    const m = await magasin('journal-acces');
    const liste = (await m.getJSON(CLE)) || [];
    return liste.slice(0, Math.min(limite, MAX_ENTREES));
  } catch (e) {
    console.error('[journal]', e && e.message);
    return [];
  }
}
