/* Intégration sortante générique : notifie une URL tierce (Zapier, Make,
 * Slack via un webhook entrant, CRM interne, etc.) à chaque étape clé d'un
 * dossier. Entièrement optionnel — sans FORMALYS_WEBHOOK_URL, rien ne se
 * passe — et jamais bloquant pour l'utilisateur : un échec d'envoi est
 * journalisé mais ne fait jamais échouer l'action en cours (dépôt,
 * changement de statut...). Un échec réseau ponctuel (timeout, 5xx) est
 * retenté une fois après une courte pause avant d'abandonner, pour
 * absorber les indisponibilités passagères des Zapier/Make/CRM tiers.
 *
 * Si FORMALYS_WEBHOOK_SECRET est défini, chaque requête est signée (HMAC
 * SHA-256, hex) dans l'en-tête X-Formalys-Signature, sur le corps brut
 * envoyé — au récepteur de vérifier la signature avant de faire confiance
 * à la charge utile.
 */

const enc = new TextEncoder();

export const webhookConfigure = () => !!process.env.FORMALYS_WEBHOOK_URL;

async function signerHex(corps, secret) {
  const cle = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', cle, enc.encode(corps));
  return Array.from(new Uint8Array(signature), (o) => o.toString(16).padStart(2, '0')).join('');
}

/* Vue volontairement restreinte du dossier (jamais les pièces, jamais de
   données personnelles de tiers) : juste ce qui sert à déclencher une
   automatisation côté récepteur. */
function vueDossier(d) {
  return {
    id: d.id, reference: d.reference, formalite: d.formalite, codeFormalite: d.codeFormalite,
    denomination: d.denomination, siren: d.siren, statut: d.statut, statutLibelle: d.statutLibelle,
    clientNom: d.clientNom, honoraires: d.honoraires
  };
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function tenterEnvoi(url, corps, entetes) {
  const reponse = await fetch(url, { method: 'POST', headers: entetes, body: corps });
  return { envoye: reponse.ok, statut: reponse.status };
}

export async function notifierWebhook(evenement, dossier) {
  const url = process.env.FORMALYS_WEBHOOK_URL;
  if (!url) return { envoye: false, raison: 'non configuré' };
  const corps = JSON.stringify({ evenement, horodatage: new Date().toISOString(), dossier: vueDossier(dossier) });
  const secret = process.env.FORMALYS_WEBHOOK_SECRET;
  const entetes = { 'Content-Type': 'application/json' };
  if (secret) entetes['X-Formalys-Signature'] = 'sha256=' + await signerHex(corps, secret);
  try {
    return await tenterEnvoi(url, corps, entetes);
  } catch (e) {
    console.error('[webhook] premier essai échoué, nouvelle tentative :', e && e.message);
    await pause(800);
    try {
      return await tenterEnvoi(url, corps, entetes);
    } catch (e2) {
      console.error('[webhook] seconde tentative échouée, abandon :', e2 && e2.message);
      return { envoye: false, raison: e2 && e2.message };
    }
  }
}
