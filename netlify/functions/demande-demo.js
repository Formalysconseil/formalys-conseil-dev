/* POST /api/demande-demo — formulaire public "Demander un accès de
 * démonstration" / "Nous contacter" (page /decouvrir.html, section #contact).
 * Route publique, sans session : n'importe quel visiteur du site peut la
 * solliciter.
 *
 * Ce n'est pas une prise de rendez-vous automatique : la demande est
 * enregistrée dans Airtable (table Prospects) pour ne perdre aucun lead, et
 * un collaborateur FORMALYS CONSEIL recontacte ensuite le prospect par
 * e-mail ou téléphone pour convenir d'un créneau.
 *
 * Ni Airtable ni le SMTP ne sont bloquants : si l'un des deux n'est pas
 * configuré, la demande est tout de même acceptée (comme ailleurs dans ce
 * portail — un outil interne manquant ne doit jamais empêcher un visiteur
 * de déposer sa demande).
 */
import { gerer, json, ErreurHttp, lireCorps, emailValide } from './lib/auth.js';
import { sirenValide, nettoyerSiren } from './lib/siren.js';
import { creer, airtableConfigure, TABLES } from './lib/airtable.js';
import { envoyerMail, adresseNotificationInterne, smtpConfigure } from './lib/smtp.js';

const texte = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const echapper = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nl2br = (v) => echapper(v).replace(/\n/g, '<br>');

const COULEUR_OR = '#9c7a3c';
const COULEUR_TEXTE = '#1f2430';
const COULEUR_TEXTE_2 = '#5a6072';
const COULEUR_FILET = '#e7e4dd';

function enteteMail(titre) {
  return `
    <div style="font-family:Georgia,'Times New Roman',serif;background:#f7f5f1;padding:32px 16px;">
      <table role="presentation" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid ${COULEUR_FILET};border-radius:8px;overflow:hidden;">
        <tr><td style="padding:24px 32px;border-bottom:2px solid ${COULEUR_OR};">
          <span style="font-size:18px;letter-spacing:1px;color:${COULEUR_TEXTE};font-weight:bold;">FORMALYS</span>
          <span style="font-size:11px;letter-spacing:2px;color:${COULEUR_TEXTE_2};text-transform:uppercase;margin-left:8px;">Conseil</span>
        </td></tr>
        <tr><td style="padding:28px 32px;font-family:Helvetica,Arial,sans-serif;color:${COULEUR_TEXTE};">
          <h1 style="font-size:17px;margin:0 0 20px;font-weight:600;">${titre}</h1>`;
}
function piedMail() {
  return `
        </td></tr>
        <tr><td style="padding:16px 32px;background:#faf9f6;border-top:1px solid ${COULEUR_FILET};font-family:Helvetica,Arial,sans-serif;font-size:11px;color:${COULEUR_TEXTE_2};">
          FORMALYS CONSEIL — SAS au capital de 1 000 € — SIREN 104 941 323 — RCS Paris<br>
          173 rue de Courcelles, 75017 Paris
        </td></tr>
      </table>
    </div>`;
}
function ligneChamp(etiquette, valeurHtml) {
  return `<tr>
    <td style="padding:7px 12px 7px 0;font-size:13px;color:${COULEUR_TEXTE_2};white-space:nowrap;vertical-align:top;">${etiquette}</td>
    <td style="padding:7px 0;font-size:13px;color:${COULEUR_TEXTE};">${valeurHtml}</td>
  </tr>`;
}

export default gerer(async (request) => {
  if (request.method !== 'POST') throw new ErreurHttp(405, 'methode', 'Méthode non autorisée.');

  const corps = await lireCorps(request);
  const nom = texte(corps.nom, 200);
  const societe = texte(corps.societe, 200);
  const email = texte(corps.email, 200);
  const besoin = texte(corps.besoin, 200);
  const siren = nettoyerSiren(corps.siren);
  if (siren && !sirenValide(siren)) throw new ErreurHttp(400, 'siren', 'SIREN invalide : 9 chiffres attendus (ou laissez le champ vide).');
  const message = texte(corps.message, 2000);

  if (!nom || !emailValide(email)) {
    throw new ErreurHttp(400, 'champs', 'Indiquez au moins votre nom et une adresse e-mail valide.');
  }

  let enregistre = false;
  if (airtableConfigure()) {
    try {
      await creer(TABLES.prospects(), {
        Nom: nom,
        Société: societe,
        ...(siren ? { SIREN: siren } : {}),
        'E-mail': email,
        Besoin: besoin,
        Message: message,
        'Reçu le': new Date().toISOString(),
        Statut: 'Nouveau'
      });
      enregistre = true;
    } catch (e) {
      console.error('[demande-demo] Airtable :', e.message);
    }
  }

  const champsTableau =
    ligneChamp('Nom', echapper(nom)) +
    ligneChamp('Société', societe ? echapper(societe) : '—') +
    ligneChamp('SIREN', siren ? echapper(siren) : '—') +
    ligneChamp('E-mail', `<a href="mailto:${echapper(email)}" style="color:${COULEUR_OR};">${echapper(email)}</a>`) +
    ligneChamp('Besoin', besoin ? echapper(besoin) : '—');

  const resumeTexte = `Nom : ${nom}\nSociété : ${societe || '—'}\nSIREN : ${siren || '—'}\nE-mail : ${email}\nBesoin : ${besoin || '—'}\n\n${message || '(aucun message)'}`;

  const interne = adresseNotificationInterne();
  let notifie = false;
  if (interne) {
    const r = await envoyerMail({
      to: interne,
      replyTo: email,
      subject: `Nouvelle demande — ${societe || nom}`,
      text: resumeTexte,
      html: enteteMail('Nouvelle demande de démonstration') +
        `<table role="presentation" style="width:100%;border-collapse:collapse;margin-bottom:18px;">${champsTableau}</table>` +
        `<p style="font-size:13px;color:${COULEUR_TEXTE_2};margin:0 0 6px;">Message</p>` +
        `<div style="font-size:14px;line-height:1.6;background:#faf9f6;border:1px solid ${COULEUR_FILET};border-radius:6px;padding:14px 16px;">${message ? nl2br(message) : '<em>(aucun message)</em>'}</div>` +
        piedMail()
    });
    notifie = r.envoye;
  }

  await envoyerMail({
    to: email,
    subject: 'Votre demande — FORMALYS CONSEIL',
    text: `Bonjour ${nom},\n\nNous avons bien reçu votre demande et revenons vers vous sous 24h ouvrées pour convenir d'un créneau.\n\nRécapitulatif :\n${resumeTexte}\n\nL'équipe FORMALYS CONSEIL`,
    html: enteteMail('Votre demande est bien reçue') +
      `<p style="font-size:14px;line-height:1.6;margin:0 0 18px;">Bonjour ${echapper(nom)},<br><br>Nous avons bien reçu votre demande et revenons vers vous <strong>sous 24&nbsp;h ouvrées</strong> pour convenir d’un créneau.</p>` +
      `<p style="font-size:13px;color:${COULEUR_TEXTE_2};margin:0 0 6px;">Récapitulatif de votre demande</p>` +
      `<table role="presentation" style="width:100%;border-collapse:collapse;margin-bottom:6px;">${champsTableau}</table>` +
      (message ? `<div style="font-size:14px;line-height:1.6;background:#faf9f6;border:1px solid ${COULEUR_FILET};border-radius:6px;padding:14px 16px;margin-top:10px;">${nl2br(message)}</div>` : '') +
      `<p style="font-size:14px;margin-top:24px;">L’équipe FORMALYS CONSEIL</p>` +
      piedMail()
  });

  if (!enregistre && !notifie) {
    console.warn('[demande-demo] reçue mais ni Airtable ni SMTP ne sont configurés — demande non tracée côté serveur :', resumeTexte);
  }

  return json({ recue: true });
});

export const config = { path: '/api/demande-demo' };
