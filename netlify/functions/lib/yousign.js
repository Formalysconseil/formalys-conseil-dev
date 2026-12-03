/* Client minimal de l'API de signature électronique Yousign (v3).
 *
 * Variables d'environnement (Netlify) :
 *   YOUSIGN_API_KEY         clé d'API (sandbox ou production) — sans elle, aucune signature n'est envoyée
 *   YOUSIGN_ENV             "production" pour la vraie signature ; toute autre valeur = bac à sable (défaut)
 *   YOUSIGN_AUTH_MODE       mode d'authentification du signataire (défaut : no_otp = lien reçu par e-mail ;
 *                           à durcir, ex. otp_email, après essai en bac à sable)
 *   YOUSIGN_WEBHOOK_SECRET  secret placé dans l'URL du webhook (voir yousign-webhook.js)
 *
 * Déroulé : créer la demande de signature -> y déposer le PDF -> ajouter le
 * signataire avec son cadre de signature -> activer (Yousign envoie alors
 * l'e-mail d'invitation au signataire).
 */

const URL_BAC_A_SABLE = 'https://api-sandbox.yousign.app/v3';
const URL_PRODUCTION = 'https://api.yousign.app/v3';

export const yousignConfigure = () => Boolean(process.env.YOUSIGN_API_KEY);
export const yousignProduction = () => process.env.YOUSIGN_ENV === 'production';
const base = () => (yousignProduction() ? URL_PRODUCTION : URL_BAC_A_SABLE);

async function appel(chemin, { methode = 'POST', json, formulaire } = {}) {
  const entetes = { Authorization: `Bearer ${process.env.YOUSIGN_API_KEY}` };
  let corps;
  if (json !== undefined) { entetes['Content-Type'] = 'application/json'; corps = JSON.stringify(json); }
  else if (formulaire) corps = formulaire;
  const reponse = await fetch(base() + chemin, { method: methode, headers: entetes, body: corps });
  const texte = await reponse.text();
  if (!reponse.ok) throw new Error(`Yousign ${reponse.status} sur ${chemin} : ${texte.slice(0, 300)}`);
  return texte ? JSON.parse(texte) : {};
}

/* signataire : { prenom, nom, email } (pas de téléphone : inutile sans code SMS, et son format E.164 est strict) ; champ : { page, x, y, largeur }.
   Renvoie { id } de la demande de signature. */
export async function envoyerPourSignature({ nom, referenceExterne, pdf, nomFichier, signataire, champ }) {
  const demande = await appel('/signature_requests', {
    json: { name: nom, delivery_mode: 'email', timezone: 'Europe/Paris', external_id: referenceExterne }
  });

  const formulaire = new FormData();
  formulaire.append('file', new Blob([pdf], { type: 'application/pdf' }), nomFichier);
  formulaire.append('nature', 'signable_document');
  const document = await appel(`/signature_requests/${demande.id}/documents`, { formulaire });

  const info = { first_name: signataire.prenom, last_name: signataire.nom, email: signataire.email, locale: 'fr' };
  await appel(`/signature_requests/${demande.id}/signers`, {
    json: {
      info,
      signature_level: 'electronic_signature',
      signature_authentication_mode: process.env.YOUSIGN_AUTH_MODE || 'no_otp',
      fields: [{ type: 'signature', document_id: document.id, page: champ.page, x: Math.round(champ.x), y: Math.round(champ.y), width: Math.round(champ.largeur) }]
    }
  });

  await appel(`/signature_requests/${demande.id}/activate`);
  return { id: demande.id };
}
