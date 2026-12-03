/* Vérification de l'état du portail — pour un outil de supervision externe
 * (UptimeRobot, StatusCake…) ou un simple contrôle manuel.
 *
 *   GET /api/sante           -> contrôle rapide (présence des variables
 *                                d'environnement uniquement, aucun appel
 *                                réseau externe : toujours répond en quelques
 *                                millisecondes, même si Airtable est en panne)
 *   GET /api/sante?profond=1 -> en plus, un vrai aller-retour vers Airtable
 *                                (lecture d'un seul enregistrement maximum)
 *
 * Ne révèle jamais la valeur d'un secret, seulement s'il est défini. Répond
 * 200 même en cas de configuration manquante — c'est le corps de la réponse
 * qui porte le diagnostic, pour rester simple à interpréter par un outil de
 * supervision basique qui ne regarderait que le code HTTP.
 */
import { lister, airtableConfigure, TABLES } from './lib/airtable.js';
import { smtpConfigure } from './lib/smtp.js';
import { rneConfigure } from './lib/siren.js';
import { webhookConfigure } from './lib/webhook.js';
import { gerer, json, secretSession, exigerSession } from './lib/auth.js';

export default gerer(async (request) => {
  const url = new URL(request.url);
  const debut = Date.now();

  const verifications = {
    session: secretSession().length >= 24,
    airtable: airtableConfigure(),
    smtp: smtpConfigure(),
    inpiRne: rneConfigure(),
    webhook: webhookConfigure()
  };

  let airtableJoignable = null;
  if (url.searchParams.get('profond') && verifications.airtable && (await exigerSession(request, ['admin']).then(() => true, () => false))) {
    try {
      await lister(TABLES.utilisateurs(), { formule: 'TRUE()', maxRecords: 1 });
      airtableJoignable = true;
    } catch (e) {
      airtableJoignable = false;
    }
  }

  // Obligatoires au fonctionnement minimal (connexion + base) : sans elles,
  // le portail n'est pas utilisable, même si les e-mails ou l'INPI manquent.
  const ok = verifications.session && verifications.airtable && airtableJoignable !== false;
  // Sans session administrateur : seulement « ok », jamais le détail de la configuration.
  let admin = false;
  try { admin = (await exigerSession(request, ['admin'])).role === 'admin'; } catch (e) { admin = false; }
  if (!admin) return json({ ok });

  return json({
    ok,
    horodatage: new Date().toISOString(),
    dureeMs: Date.now() - debut,
    verifications: airtableJoignable === null ? verifications : { ...verifications, airtableJoignable }
  });
});

export const config = { path: '/api/sante' };
