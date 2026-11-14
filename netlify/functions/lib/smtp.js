/* Envoi d'e-mails en SMTP direct (TLS implicite, port 465), sans dépendance.
 * Repris de l'application d'origine (send-mail.js), avec en plus une version
 * HTML du message (multipart/alternative) pour des mails clients plus soignés.
 *
 * Variables d'environnement (Netlify) :
 *   SMTP_HOST       défaut : ssl0.ovh.net
 *   SMTP_PORT       défaut : 465
 *   SMTP_USER       adresse complète de la boîte d'envoi (ex. dossiers@formalys-conseil.fr)
 *   SMTP_PASSWORD   mot de passe de cette boîte
 *   SMTP_FROM_NAME  défaut : FORMALYS CONSEIL
 *
 * Sans SMTP configuré, aucun mail ne part : envoyerMail() renvoie
 * { envoye: false } et le dépôt du dossier n'est PAS bloqué pour autant.
 * MAIL_MODE=journal (tests / serveur local) : les mails sont stockés dans
 * globalThis.__mailsEnvoyes au lieu d'être envoyés.
 */

import { connect } from 'node:tls';

const DELAI_MAX_MS = 20000;

const cfg = () => ({
  host: process.env.SMTP_HOST || 'ssl0.ovh.net',
  port: Number(process.env.SMTP_PORT || 465),
  user: process.env.SMTP_USER,
  password: process.env.SMTP_PASSWORD,
  fromName: process.env.SMTP_FROM_NAME || 'FORMALYS CONSEIL'
});

export const smtpConfigure = () => process.env.MAIL_MODE === 'journal' || Boolean(cfg().user && cfg().password);

const b64 = (s) => Buffer.from(String(s), 'utf8').toString('base64');
const encoderEntete = (s) => '=?UTF-8?B?' + b64(s || '') + '?=';
// Défense en profondeur : même si tous les appelants valident déjà les adresses en amont
// (emailValide(), qui rejette tout espace donc tout \r/\n), ces en-têtes sont insérés tels
// quels dans le message brut — un futur appelant qui oublierait cette validation amont ne
// doit pas pouvoir injecter d'en-têtes SMTP supplémentaires via To/Cc/Reply-To.
const sansSautDeLigne = (s) => String(s || '').replace(/[\r\n]+/g, ' ').trim();
const pointsDoubles = (m) => m.split('\r\n').map((l) => (l.startsWith('.') ? '.' + l : l)).join('\r\n');
const decouper = (t) => (t.match(/.{1,76}/g) || []).join('\r\n');
const crlf = (s) => String(s || '').replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');

/* inlineImages : [{ cid, contentType, base64 }] — images incorporées dans le message (Content-ID),
   référencées dans le HTML via src="cid:<cid>". Évite le blocage par défaut des images distantes
   (Outlook, etc.) puisque l'image fait partie du message, sans requête externe. */
function construireMessage({ to, cc, subject, text, html, replyTo, inlineImages }) {
  const c = cfg();
  const domaine = (c.user || 'formalys.local').split('@')[1] || 'formalys.local';
  const frontiereAlt = 'FORMALYS-ALT-' + Date.now().toString(36) + Math.random().toString(36).slice(2);
  const frontiereRel = 'FORMALYS-REL-' + Date.now().toString(36) + Math.random().toString(36).slice(2);
  const avecImages = html && inlineImages && inlineImages.length;
  const entetes = [
    `From: ${encoderEntete(c.fromName)} <${c.user}>`,
    `To: ${sansSautDeLigne(to)}`,
    cc && cc.length ? `Cc: ${sansSautDeLigne(cc.join(', '))}` : null,
    replyTo ? `Reply-To: ${sansSautDeLigne(replyTo)}` : null,
    `Subject: ${encoderEntete(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${Date.now()}.${Math.random().toString(36).slice(2)}@${domaine}>`,
    'MIME-Version: 1.0',
    avecImages
      ? `Content-Type: multipart/related; type="multipart/alternative"; boundary="${frontiereRel}"`
      : `Content-Type: multipart/alternative; boundary="${frontiereAlt}"`
  ].filter(Boolean).join('\r\n');
  const parties = [
    [`--${frontiereAlt}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', decouper(b64(crlf(text)))].join('\r\n')
  ];
  if (html) {
    parties.push([`--${frontiereAlt}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', decouper(b64(html))].join('\r\n'));
  }
  const corpsAlternative = parties.join('\r\n') + `\r\n--${frontiereAlt}--`;
  if (!avecImages) {
    return entetes + '\r\n\r\n' + corpsAlternative + '\r\n';
  }
  const images = inlineImages.map((img) => [
    `--${frontiereRel}`,
    `Content-Type: ${img.contentType}`,
    'Content-Transfer-Encoding: base64',
    `Content-ID: <${img.cid}>`,
    'Content-Disposition: inline',
    '', decouper(img.base64)
  ].join('\r\n')).join('\r\n');
  const corps = [
    `--${frontiereRel}`,
    `Content-Type: multipart/alternative; boundary="${frontiereAlt}"`,
    '',
    corpsAlternative,
    images,
    `--${frontiereRel}--`
  ].join('\r\n');
  return entetes + '\r\n\r\n' + corps + '\r\n';
}

function envoyerSMTP({ to, cc, subject, text, html, replyTo, inlineImages }) {
  const c = cfg();
  return new Promise((resolve, reject) => {
    let termine = false;
    let tampon = '';
    let etape = 'connexion';
    const destinataires = [to].concat(cc || []).filter(Boolean);
    let iRcpt = 0;
    const socket = connect({ host: c.host, port: c.port, servername: c.host });
    const finir = (err) => {
      if (termine) return;
      termine = true;
      clearTimeout(minuteur);
      try { socket.end(); } catch (e) { /* déjà fermé */ }
      if (err) reject(err); else resolve();
    };
    const minuteur = setTimeout(() => finir(new Error('Délai SMTP dépassé')), DELAI_MAX_MS);
    const ecrire = (l) => socket.write(l + '\r\n');
    socket.on('data', (morceau) => {
      tampon += morceau.toString('utf8');
      const lignes = tampon.split('\r\n').filter(Boolean);
      const derniere = lignes[lignes.length - 1] || '';
      if (!/^\d{3} /.test(derniere)) return;
      const code = derniere.slice(0, 3);
      tampon = '';
      try {
        switch (etape) {
          case 'connexion': if (code !== '220') throw new Error('Accueil SMTP : ' + derniere); ecrire('EHLO formalys'); etape = 'ehlo'; break;
          case 'ehlo': if (code !== '250') throw new Error('EHLO : ' + derniere); ecrire('AUTH LOGIN'); etape = 'auth'; break;
          case 'auth': if (code !== '334') throw new Error('AUTH : ' + derniere); ecrire(b64(c.user)); etape = 'user'; break;
          case 'user': if (code !== '334') throw new Error('Utilisateur SMTP refusé : ' + derniere); ecrire(b64(c.password)); etape = 'pass'; break;
          case 'pass': if (code !== '235') throw new Error('Authentification SMTP refusée : ' + derniere); ecrire(`MAIL FROM:<${c.user}>`); etape = 'from'; break;
          case 'from': if (code !== '250') throw new Error('MAIL FROM : ' + derniere); ecrire(`RCPT TO:<${destinataires[0]}>`); iRcpt = 1; etape = 'rcpt'; break;
          case 'rcpt':
            if (code !== '250' && code !== '251') throw new Error('Destinataire refusé : ' + derniere);
            if (iRcpt < destinataires.length) { ecrire(`RCPT TO:<${destinataires[iRcpt++]}>`); } else { ecrire('DATA'); etape = 'data'; }
            break;
          case 'data': if (code !== '354') throw new Error('DATA : ' + derniere); ecrire(pointsDoubles(construireMessage({ to, cc, subject, text, html, replyTo, inlineImages })) + '\r\n.'); etape = 'envoi'; break;
          case 'envoi': if (code !== '250') throw new Error('Envoi refusé : ' + derniere); ecrire('QUIT'); etape = 'fin'; break;
          case 'fin': finir(null); break;
        }
      } catch (e) { finir(e); }
    });
    socket.on('error', finir);
  });
}

/* Point d'entrée unique : ne lève jamais d'exception (un mail raté ne doit
   pas faire échouer le dépôt d'un dossier), renvoie un compte rendu. */
export async function envoyerMail(message) {
  if (!message || !message.to) return { envoye: false, raison: 'destinataire manquant' };
  if (process.env.MAIL_MODE === 'journal') {
    (globalThis.__mailsEnvoyes = globalThis.__mailsEnvoyes || []).push(message);
    return { envoye: true, journal: true };
  }
  if (!smtpConfigure()) {
    console.warn(`[mail] SMTP non configuré — mail non envoyé à ${message.to} : ${message.subject}`);
    return { envoye: false, raison: 'SMTP non configuré' };
  }
  try {
    await envoyerSMTP(message);
    return { envoye: true };
  } catch (e) {
    console.error('[mail] échec :', e.message);
    return { envoye: false, raison: e.message };
  }
}

export const adresseNotificationInterne = () => process.env.FORMALYS_EMAIL_NOTIF || process.env.SMTP_USER || '';
