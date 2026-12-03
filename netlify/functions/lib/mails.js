/* Modèles des e-mails envoyés par le portail (texte + HTML). */

import { etapeParId } from './catalogue.js';
import { LOGO_EMAIL_CID, LOGO_EMAIL_TYPE, LOGO_EMAIL_B64 } from './logo-email.js';

const LOGO_INLINE = { cid: LOGO_EMAIL_CID, contentType: LOGO_EMAIL_TYPE, base64: LOGO_EMAIL_B64 };
const avecLogo = (message) => ({ ...message, inlineImages: [LOGO_INLINE] });

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const euros = (n) => (n == null || n === '' ? 'sur devis' : Number(n).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' € HT');
const dateFr = (iso) => (iso ? new Date(iso).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'long', timeStyle: 'short' }) : '');

export const urlSite = () => (process.env.SITE_URL || process.env.URL || '').replace(/\/$/, '');

function gabarit(titre, blocsHtml, lien) {
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#f6f3ec;font-family:Georgia,'Times New Roman',serif;color:#0f1e36;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f3ec;padding:28px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#ffffff;border:1px solid #e9e3d7;border-radius:4px;overflow:hidden;">
<tr><td align="center" style="background:#ffffff;padding:26px 28px 20px;border-bottom:3px solid #b48642;">
  <img src="cid:${LOGO_EMAIL_CID}" alt="FORMALYS CONSEIL" width="150" style="display:block;width:150px;max-width:150px;height:auto;margin:0 auto;">
</td></tr>
<tr><td style="padding:28px;font-family:Helvetica,Arial,sans-serif;">
  <h1 style="font-family:Georgia,serif;font-weight:normal;font-size:20px;margin:0 0 16px;color:#0f1d35;">${esc(titre)}</h1>
  ${blocsHtml}
  ${lien ? `<p style="margin:26px 0 6px;"><a href="${esc(lien)}" style="display:inline-block;background:#b48642;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:4px;font-size:14px;font-weight:bold;">Suivre mes dossiers</a></p>` : ''}
</td></tr>
<tr><td style="padding:16px 28px;background:#faf8f3;border-top:1px solid #e9e3d7;font-size:11.5px;color:#48566f;font-family:Helvetica,Arial,sans-serif;">
  <a href="https://formalysconseil.fr" style="color:#48566f;text-decoration:none;">FORMALYS CONSEIL — SAS au capital de 1&nbsp;000&nbsp;€ — 173&nbsp;rue de Courcelles, 75017&nbsp;Paris</a><br><span style="color:#48566f;">Message automatique, merci de ne pas y répondre directement.</span>
</td></tr></table></td></tr></table></body></html>`;
}

const ligne = (label, valeur) => `<tr><td style="padding:7px 0;color:#48566f;font-size:13px;width:42%;vertical-align:top;font-family:Helvetica,Arial,sans-serif;">${esc(label)}</td><td style="padding:7px 0;font-size:13.5px;font-weight:bold;font-family:Helvetica,Arial,sans-serif;">${esc(valeur)}</td></tr>`;
const lignePieces = (label, pieces) => `<tr><td style="padding:7px 0;color:#48566f;font-size:13px;width:42%;vertical-align:top;font-family:Helvetica,Arial,sans-serif;">${esc(label)}</td><td style="padding:7px 0;font-size:13.5px;font-weight:bold;line-height:1.6;font-family:Helvetica,Arial,sans-serif;">${pieces.length ? pieces.map(esc).join('<br>') : '—'}</td></tr>`;
const tableau = (lignes) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e9e3d7;border-bottom:1px solid #e9e3d7;margin:6px 0 14px;">${lignes.join('')}</table>`;
const para = (t) => `<p style="font-size:14px;line-height:1.6;margin:0 0 12px;font-family:Helvetica,Arial,sans-serif;">${t}</p>`;

function lignesDossier(d) {
  return [
    ['Référence', d.reference],
    ['Société', d.denomination ? `${d.denomination}${d.siren ? ' — SIREN ' + d.siren : ''}` : (d.siren ? 'SIREN ' + d.siren : '')],
    ['Formalité', d.formalite],
    ['Honoraires', `${euros(d.honoraires)}${d.honoraires != null ? ' (hors frais officiels)' : ''}`],
    ['Déposé le', dateFr(d.deposeLe)]
  ].filter(([, v]) => v);
}

const ETAPES_SUIVI = [
  ['1', 'Vérification des pièces', 'nos juristes contrôlent votre dossier ; s\'il manque un élément, nous vous le demandons par e-mail.'],
  ['2', 'Annonce légale et dépôt au guichet unique (INPI)', 'nous publions l\'annonce légale lorsqu\'elle est requise, puis déposons la formalité pour le compte de la société.'],
  ['3', 'Instruction par le greffe', 'le greffe examine le dossier et procède à l\'inscription.'],
  ['4', 'Formalité validée', 'les documents définitifs (Kbis, récépissé…) sont mis à votre disposition dans votre espace.']
];
const nomSociete = (d) => d.denomination ? `${d.denomination}${d.siren ? ' (SIREN ' + d.siren + ')' : ''}` : (d.siren ? 'SIREN ' + d.siren : '—');
const listePieces = (d) => (d.pieces || []).map((p) => p.type || p.nom);

/* ── Provision pour frais officiels : instructions de virement ─────────────
   Affichées dans la confirmation de dépôt et dans les relances, tant que la
   provision n'est pas reçue. IBAN/BIC : variables FORMALYS_IBAN / FORMALYS_BIC. */
export const provisionDue = (d) => typeof d.provisionEstimee === 'number' && d.provisionEstimee > 0 && !d.provisionRecueLe;
function lignesVirement(d) {
  const l = [['Bénéficiaire', 'FORMALYS CONSEIL']];
  if (process.env.FORMALYS_IBAN) l.push(['IBAN', process.env.FORMALYS_IBAN]);
  if (process.env.FORMALYS_BIC) l.push(['BIC', process.env.FORMALYS_BIC]);
  l.push(['Référence à indiquer', d.reference]);
  return l;
}
function blocProvision(d) {
  if (!provisionDue(d)) return { texte: [], html: '' };
  const montant = euros(d.provisionEstimee).replace(' HT', '');
  const lignes = lignesVirement(d);
  const sansIban = !process.env.FORMALYS_IBAN;
  const texte = ['', 'PROVISION POUR FRAIS OFFICIELS',
    `Pour déposer votre formalité, nous avons besoin d'une provision de ${montant} TTC correspondant aux frais officiels estimés (greffe, annonce légale). Elle est avancée pour votre compte, sans marge : le réel est refacturé sur justificatifs, et tout excédent est déduit de votre facture ou restitué.`,
    ...lignes.map(([a, b]) => `${a} : ${b}`),
    ...(sansIban ? ["Nos coordonnées bancaires vous sont communiquées sur simple demande à contact@formalysconseil.fr."] : []), ''];
  const html = `<h2 style="font-size:15px;margin:18px 0 6px;color:#0f1d35;font-family:Georgia,serif;font-weight:normal;">Provision pour frais officiels</h2>`
    + para(`Pour déposer votre formalité, nous avons besoin d'une provision de <strong>${esc(montant)} TTC</strong> correspondant aux frais officiels estimés (greffe, annonce légale). Elle est avancée pour votre compte, sans marge : le réel est refacturé sur justificatifs, et tout excédent est déduit de votre facture ou restitué.`)
    + tableau(lignes.map(([a, b]) => ligne(a, b)))
    + (sansIban ? para('<span style="color:#48566f;font-size:12.5px;">Nos coordonnées bancaires vous sont communiquées sur simple demande à contact@formalysconseil.fr.</span>') : '');
  return { texte, html };
}

export function mailConfirmationDepot(d) {
  const pieces = listePieces(d);
  const lien = urlSite() ? urlSite() + '/connexion.html?suite=%2F' : '';
  const prenom = d.deposantPrenom ? ' ' + d.deposantPrenom : '';
  const texte = [
    `Bonjour${prenom},`,
    '',
    `Nous vous confirmons la bonne réception de votre demande de formalité. Elle est enregistrée sous la référence ${d.reference}.`,
    '',
    ...(d.honoraires != null ? ['Cette commande est régie par la convention-cadre FORMALYS CONSEIL que vous avez acceptée. Vous vous êtes engagé à payer les honoraires indiqués ci-dessous : la facture vous est adressée et payable par virement à réception.', ''] : []),
    'VOTRE DEMANDE',
    `Formalité : ${d.formalite}`,
    `Société : ${nomSociete(d)}`,
    `Honoraires : ${euros(d.honoraires)}${d.honoraires != null ? ' (hors frais officiels)' : ''}`,
    `Reçue le : ${dateFr(d.deposeLe)}`,
    `Pièces transmises (${pieces.length}) :`,
    ...pieces.map((p) => '  - ' + p),
    '',
    ...blocProvision(d).texte,
    'LE TRAITEMENT DE VOTRE DOSSIER',
    ...ETAPES_SUIVI.map(([n, t, x]) => `${n}. ${t} : ${x}`),
    '',
    "Vous pouvez suivre l'avancement à tout moment depuis votre espace" + (lien ? ` : ${lien}` : '.'),
    '',
    'Les frais officiels (greffe, annonce légale, INPI) sont avancés par FORMALYS CONSEIL et refacturés sur justificatifs.',
    '',
    'Pour toute question, rappelez la référence ' + d.reference + '.',
    '',
    'Bien cordialement,',
    "L'équipe FORMALYS CONSEIL"
  ].join('\n');
  const etapesHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 14px;">${ETAPES_SUIVI.map(([n, t, x]) =>
    `<tr><td style="width:34px;vertical-align:top;padding:6px 0;"><div style="width:24px;height:24px;border-radius:12px;background:rgba(180,134,66,.11);color:#946a2b;font-size:12px;font-weight:bold;text-align:center;line-height:24px;font-family:Helvetica,Arial,sans-serif;">${n}</div></td>
     <td style="padding:6px 0;font-size:13.5px;line-height:1.5;font-family:Helvetica,Arial,sans-serif;"><strong>${esc(t)}</strong> : ${esc(x)}</td></tr>`).join('')}</table>`;
  const html = gabarit('Nous avons bien reçu votre formalité', [
    para(`Bonjour${esc(prenom)},`),
    para(`Nous vous confirmons la bonne réception de votre demande de formalité. Elle est enregistrée sous la référence <strong>${esc(d.reference)}</strong>.`),
    ...(d.honoraires != null ? [para('Cette commande est régie par la <strong>convention-cadre FORMALYS CONSEIL</strong> que vous avez acceptée. Vous vous êtes engagé à payer les honoraires indiqués ci-dessous : la facture vous est adressée et payable par virement à réception.')] : []),
    tableau([
      ligne('Formalité', d.formalite),
      ligne('Société', nomSociete(d)),
      ligne('Honoraires', `${euros(d.honoraires)}${d.honoraires != null ? ' (hors frais officiels)' : ''}`),
      ligne('Reçue le', dateFr(d.deposeLe)),
      lignePieces(`Pièces transmises (${pieces.length})`, pieces)
    ]),
    blocProvision(d).html,
    `<h2 style="font-size:15px;margin:18px 0 6px;color:#0f1d35;font-family:Georgia,serif;font-weight:normal;">Le traitement de votre dossier</h2>`,
    etapesHtml,
    para('Vous pouvez suivre l\'avancement à tout moment depuis votre espace.'),
    para(`<span style="color:#48566f;font-size:12.5px;">Les frais officiels (greffe, annonce légale, INPI) sont avancés par FORMALYS CONSEIL et refacturés sur justificatifs. Pour toute question, rappelez la référence ${esc(d.reference)}.</span>`),
    para('Bien cordialement,<br>L\'équipe FORMALYS CONSEIL')
  ].join(''), lien);
  return avecLogo({ to: d.deposantEmail, subject: `Nous avons bien reçu votre formalité — ${d.formalite} — ${d.denomination || d.siren || ''} (${d.reference})`, text: texte, html });
}

export function mailNotificationInterne(d, objet) {
  const pieces = listePieces(d);
  const lienAdmin = urlSite() ? `${urlSite()}/admin.html#${d.id}` : '';
  const lignes = [
    ['Référence', d.reference],
    ['Formalité', d.formalite],
    ['Société', nomSociete(d)],
    ['Forme sociale', d.formeSociale],
    ['Client', d.clientNom],
    ['Envoyée par', `${d.deposantNom || ''}${d.deposantEmail ? ' — ' + d.deposantEmail : ''}`],
    ['Honoraires', euros(d.honoraires)],
    ['Reçue le', dateFr(d.deposeLe)]
  ].filter(([, v]) => v);
  const texte = [
    `${objet} sur le portail.`,
    '',
    ...lignes.map(([l, v]) => `${l} : ${v}`),
    `Pièces (${pieces.length}) :`,
    ...pieces.map((p) => '  - ' + p),
    d.commentaire ? `\nPrécisions du client :\n${d.commentaire}` : '',
    '',
    lienAdmin ? `Ouvrir le dossier : ${lienAdmin}` : '',
    'Pour répondre au client, répondez simplement à cet e-mail.'
  ].join('\n');
  const html = gabarit(objet, [
    para(`${esc(objet)} sur le portail. Elle apparaît dans la file <strong>« À traiter »</strong> du back-office.`),
    tableau(lignes.map(([l, v]) => ligne(l, v)).concat(lignePieces(`Pièces (${pieces.length})`, pieces))),
    d.commentaire ? `<div style="background:#faf8f3;border-left:3px solid #0f1d35;padding:12px 14px;margin:6px 0 4px;font-size:13.5px;line-height:1.55;white-space:pre-line;font-family:Helvetica,Arial,sans-serif;"><strong>Précisions du client</strong><br>${esc(d.commentaire)}</div>` : '',
    para('<span style="color:#48566f;font-size:12.5px;">Pour répondre au client, répondez simplement à cet e-mail.</span>')
  ].join(''), lienAdmin).replace('Suivre mes dossiers', 'Ouvrir le dossier').replace('Message automatique, merci de ne pas y répondre directement.', 'Alerte interne du portail client.');
  return avecLogo({ subject: `${objet} — ${d.formalite} — ${d.denomination || d.siren || ''} — ${d.clientNom || ''} (${d.reference})`, text: texte, html, replyTo: d.deposantEmail });
}

export function mailChangementStatut(d, nouveauStatut, message) {
  const etape = etapeParId(nouveauStatut);
  const lien = urlSite() ? urlSite() + '/connexion.html?suite=%2F' : '';
  const intro = {
    recu: 'Nous avons bien reçu votre dossier.',
    analyse: 'Nos juristes ont commencé la vérification de vos pièces.',
    attente: 'Pour poursuivre votre formalité, nous avons besoin de pièces ou d\'informations complémentaires. Vous pouvez les ajouter directement depuis votre espace, dans le détail du dossier.',
    depose: 'Votre formalité a été déposée sur le guichet unique de l\'INPI.',
    greffe: 'Votre formalité est en cours d\'instruction par le greffe.',
    valide: 'Bonne nouvelle : votre formalité a été validée. Votre Kbis et vos documents définitifs sont joints à cet e-mail ; vous les retrouvez aussi dans votre espace, rubrique « Mes dossiers ».',
    annule: 'Votre dossier a été annulé.'
  }[nouveauStatut] || 'Le statut de votre dossier a évolué.';
  const texte = [
    `Bonjour ${d.deposantPrenom || ''},`.trim(), '',
    `Votre dossier ${d.reference} (${d.denomination || d.siren || ''} — ${d.formalite}) passe à l'étape : ${etape ? etape.libelle : nouveauStatut}.`, '',
    intro,
    nouveauStatut === 'attente' && (d.piecesARefaire || []).length ? `\nPièces à refaire :\n${d.piecesARefaire.map((p) => `  - ${p.type || p.nom} : ${p.controle.motif}`).join('\n')}` : '',
    d.numeroInpi && ['depose','greffe','valide'].includes(nouveauStatut) ? `\nN° de dossier INPI : ${d.numeroInpi}` : '',
    message ? `\nMessage de FORMALYS CONSEIL :\n${message}` : '', '',
    lien ? `Suivre mes dossiers : ${lien}` : '', '',
    "L'équipe FORMALYS CONSEIL"
  ].join('\n');
  const html = gabarit(etape ? etape.libelle : 'Mise à jour de votre dossier', [
    para(`Bonjour ${esc(d.deposantPrenom || '')},`),
    para(esc(intro)),
    tableau([ligne('Référence', d.reference), ligne('Société', d.denomination || d.siren || ''), ligne('Formalité', d.formalite), ligne('Nouvelle étape', etape ? etape.libelle : nouveauStatut), ...(d.numeroInpi && ['depose','greffe','valide'].includes(nouveauStatut) ? [ligne('N° de dossier INPI', d.numeroInpi)] : [])]),
    nouveauStatut === 'attente' && (d.piecesARefaire || []).length ? `<div style="background:rgba(201,120,26,.12);border-left:3px solid #c9781a;padding:12px 14px;margin:6px 0 10px;font-size:13.5px;line-height:1.55;font-family:Helvetica,Arial,sans-serif;"><strong>Pièces à refaire</strong><br>${d.piecesARefaire.map((p) => `${esc(p.type || p.nom)} : ${esc(p.controle.motif)}`).join('<br>')}</div>` : '',
    message ? `<div style="background:#faf8f3;border-left:3px solid #0f1d35;padding:12px 14px;margin:6px 0 4px;font-size:13.5px;line-height:1.55;white-space:pre-line;font-family:Helvetica,Arial,sans-serif;"><strong>Message de FORMALYS CONSEIL</strong><br>${esc(message)}</div>` : ''
  ].join(''), lien);
  return avecLogo({ to: d.deposantEmail, subject: `${etape ? etape.libelle : 'Mise à jour'} — ${d.reference} — ${d.denomination || d.siren || ''}`, text: texte, html });
}

export function mailCreationCompte(u, motDePasse, reinitialisation) {
  const lien = urlSite() ? urlSite() + '/connexion.html' : '';
  const titre = reinitialisation ? 'Votre mot de passe a été réinitialisé' : 'Votre accès au portail FORMALYS CONSEIL';
  const texte = [
    `Bonjour ${u.prenom},`, '',
    reinitialisation
      ? 'Votre mot de passe d\'accès au portail FORMALYS CONSEIL a été réinitialisé.'
      : `Un accès au portail de dépôt de formalités FORMALYS CONSEIL vous a été ouvert${u.clientNom ? ' dans le cadre de l\'accord entre ' + u.clientNom + ' et FORMALYS CONSEIL' : ''}.`,
    '',
    `Identifiant : ${u.identifiant}  (ou votre adresse e-mail)`,
    `Mot de passe provisoire : ${motDePasse}`, '',
    'Pour votre sécurité, changez ce mot de passe dès votre première connexion (menu « Mon compte »).',
    lien ? `\nSe connecter : ${lien}` : '', '',
    "L'équipe FORMALYS CONSEIL"
  ].join('\n');
  const html = gabarit(titre, [
    para(`Bonjour ${esc(u.prenom)},`),
    para(reinitialisation
      ? 'Votre mot de passe d\'accès au portail a été réinitialisé.'
      : `Un accès au portail de dépôt de formalités vous a été ouvert${u.clientNom ? ' dans le cadre de l\'accord entre <strong>' + esc(u.clientNom) + '</strong> et FORMALYS CONSEIL' : ''}. Vous pourrez y déposer vos formalités (SIREN, type de formalité, pièces) et suivre leur avancement.`),
    tableau([ligne('Identifiant', u.identifiant), ligne('ou adresse e-mail', u.email), ligne('Mot de passe provisoire', motDePasse)]),
    para('Pour votre sécurité, changez ce mot de passe dès votre première connexion (menu « Mon compte »).')
  ].join(''), lien).replace('Suivre mes dossiers', 'Se connecter');
  return avecLogo({ to: u.email, subject: titre, text: texte, html });
}

export function mailReinitialisation(u, lien) {
  const texte = [
    `Bonjour ${u.prenom},`, '',
    'Vous avez demandé à réinitialiser votre mot de passe du portail FORMALYS CONSEIL.',
    `Choisissez-en un nouveau en suivant ce lien (valable 1 heure, une seule fois) :`, lien, '',
    "Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail : votre mot de passe actuel reste valable.", '',
    "L'équipe FORMALYS CONSEIL"
  ].join('\n');
  const html = gabarit('Réinitialiser votre mot de passe', [
    para(`Bonjour ${esc(u.prenom)},`),
    para('Vous avez demandé à réinitialiser votre mot de passe du portail. Cliquez sur le bouton ci-dessous pour en choisir un nouveau. Le lien est valable <strong>1 heure</strong> et ne fonctionne qu\'une fois.'),
    para('<span style="color:#48566f;font-size:12.5px;">Si vous n\'êtes pas à l\'origine de cette demande, ignorez cet e-mail : votre mot de passe actuel reste valable.</span>')
  ].join(''), lien).replace('Suivre mes dossiers', 'Choisir un nouveau mot de passe');
  return avecLogo({ to: u.email, subject: 'Réinitialisation de votre mot de passe — FORMALYS CONSEIL', text: texte, html });
}

export function mailRelanceProvision(d, numero) {
  const lien = urlSite() ? urlSite() + '/connexion.html?suite=%2F' : '';
  const bloc = blocProvision(d);
  const montant = euros(d.provisionEstimee).replace(' HT', '');
  const texte = [
    `Bonjour ${d.deposantPrenom || ''},`.trim(), '',
    `Nous n'avons pas encore reçu la provision de ${montant} TTC pour les frais officiels de votre formalité « ${d.formalite} » (réf. ${d.reference}). Nous ne pouvons pas la déposer sans elle.`,
    ...bloc.texte.slice(2), '',
    'Si le virement est déjà parti, merci de ne pas tenir compte de ce message.', '',
    'Bien cordialement,', "L'équipe FORMALYS CONSEIL"
  ].join('\n');
  const html = gabarit(numero > 1 ? 'Votre provision est toujours attendue' : 'Provision pour frais officiels', [
    para(`Bonjour ${esc(d.deposantPrenom || '')},`),
    para(`Nous n'avons pas encore reçu la provision de <strong>${esc(montant)} TTC</strong> pour les frais officiels de votre formalité <strong>${esc(d.formalite)}</strong> (réf. ${esc(d.reference)}). Nous ne pouvons pas la déposer sans elle.`),
    bloc.html.replace(/^<h2[^>]*>.*?<\/h2>/, '').replace(/^<p[^>]*>.*?<\/p>/, ''),
    para('<span style="color:#48566f;font-size:12.5px;">Si le virement est déjà parti, merci de ne pas tenir compte de ce message.</span>'),
    para("Bien cordialement,<br>L'équipe FORMALYS CONSEIL")
  ].join(''), lien);
  return avecLogo({ to: d.deposantEmail, subject: `${numero > 1 ? 'Rappel : ' : ''}provision attendue — ${d.formalite} — ${d.denomination || ''} (${d.reference})`, text: texte, html });
}

export function mailRelance(d, numero) {
  const lien = urlSite() ? urlSite() + '/#' + d.id : '';
  const pieces = (d.piecesARefaire || []).map((p) => `${p.type || p.nom} : ${p.controle.motif}`);
  const texte = [
    `Bonjour ${d.deposantPrenom || ''},`.trim(), '',
    `Votre formalité « ${d.formalite} » pour ${d.denomination || 'la société'} (réf. ${d.reference}) est en attente : nous avons besoin d'éléments complémentaires pour la poursuivre.`,
    pieces.length ? `\nÀ transmettre :\n${pieces.map((p) => '  - ' + p).join('\n')}` : (d.messageClient ? `\nNotre demande :\n${d.messageClient}` : ''), '',
    `Vous pouvez les ajouter directement depuis votre espace${lien ? ' : ' + lien : '.'}`, '',
    'Bien cordialement,', "L'équipe FORMALYS CONSEIL"
  ].join('\n');
  const html = gabarit(numero > 1 ? 'Votre dossier est toujours en attente' : 'Votre dossier attend vos pièces', [
    para(`Bonjour ${esc(d.deposantPrenom || '')},`),
    para(`Votre formalité <strong>${esc(d.formalite)}</strong> pour <strong>${esc(d.denomination || 'la société')}</strong> (réf. ${esc(d.reference)}) est en attente : nous avons besoin d'éléments complémentaires pour la poursuivre.`),
    pieces.length ? `<div style="background:rgba(201,120,26,.12);border-left:3px solid #c9781a;padding:12px 14px;margin:6px 0 10px;font-size:13.5px;line-height:1.55;font-family:Helvetica,Arial,sans-serif;"><strong>À transmettre</strong><br>${pieces.map(esc).join('<br>')}</div>`
      : d.messageClient ? `<div style="background:#faf8f3;border-left:3px solid #0f1d35;padding:12px 14px;margin:6px 0 10px;font-size:13.5px;line-height:1.55;white-space:pre-line;font-family:Helvetica,Arial,sans-serif;"><strong>Notre demande</strong><br>${esc(d.messageClient)}</div>` : '',
    para('Vous pouvez les ajouter directement depuis votre espace, dans le détail du dossier.'),
    para('Bien cordialement,<br>L\'équipe FORMALYS CONSEIL')
  ].join(''), lien).replace('Suivre mes dossiers', 'Transmettre les pièces');
  return avecLogo({ to: d.deposantEmail, subject: `${numero > 1 ? 'Rappel : ' : ''}pièces attendues — ${d.formalite} — ${d.denomination || ''} (${d.reference})`, text: texte, html });
}

export function mailRecapInterne(aTraiter, attente, maintenant = Date.now()) {
  const jours = (iso) => Math.floor((maintenant - new Date(iso).getTime()) / 86400000);
  const l1 = aTraiter.map((d) => `${d.reference} · ${d.denomination} · ${d.formalite} · ${d.clientNom} · déposé il y a ${jours(d.deposeLe)} j`);
  const l2 = attente.map((d) => `${d.reference} · ${d.denomination} · ${d.formalite} · ${d.clientNom} · en attente depuis ${jours(d.misAJourLe || d.deposeLe)} j${d.relances ? ` (${d.relances} relance${d.relances > 1 ? 's' : ''})` : ''}`);
  const lien = urlSite() ? urlSite() + '/admin.html' : '';
  const texte = [
    aTraiter.length ? `À TRAITER DEPUIS PLUS DE 2 JOURS (${aTraiter.length})\n${l1.map((x) => '  - ' + x).join('\n')}` : '',
    attente.length ? `\nEN ATTENTE DU CLIENT DEPUIS PLUS DE 7 JOURS (${attente.length})\n${l2.map((x) => '  - ' + x).join('\n')}` : '',
    lien ? `\nBack-office : ${lien}` : ''
  ].join('\n');
  const bloc = (titre, lignes) => lignes.length ? `<h2 style="font-size:15px;margin:16px 0 6px;">${esc(titre)} (${lignes.length})</h2>${para(lignes.map(esc).join('<br>'))}` : '';
  const html = gabarit('Récapitulatif du jour', [bloc('À traiter depuis plus de 2 jours', l1), bloc('En attente du client depuis plus de 7 jours', l2)].join(''), lien)
    .replace('Suivre mes dossiers', 'Ouvrir le back-office').replace('Message automatique, merci de ne pas y répondre directement.', 'Alerte interne du portail client.');
  return avecLogo({ subject: `[Portail] Récapitulatif : ${aTraiter.length} à traiter, ${attente.length} en attente client`, text: texte, html });
}

/* Demande d'exercice d'un droit RGPD (suppression, accès, etc.) formulée
   depuis le portail — notifiée au délégué à la protection des données /
   adresse interne pour traitement manuel (l'effacement n'est jamais
   automatique : il doit tenir compte des durées de conservation légales). */
export function mailDemandeDroitRgpd(u, typeDemande) {
  const lignes = [
    ['Demande', typeDemande],
    ['Utilisateur', `${u.nom || u.id}${u.email ? ' — ' + u.email : ''}`],
    ['Identifiant', u.id],
    ['Rôle', u.role],
    ['Société', u.clientNom || u.clientId || '—'],
    ['Reçue le', new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'long', timeStyle: 'short' })]
  ].filter(([, v]) => v);
  const texte = [
    `Demande d'exercice d'un droit RGPD reçue depuis le portail : ${typeDemande}.`,
    '',
    ...lignes.map(([l, v]) => `${l} : ${v}`),
    '',
    "Délai légal de réponse : un mois. Traiter manuellement (vérifier les obligations de conservation avant toute suppression)."
  ].join('\n');
  const html = gabarit('Demande RGPD reçue', [
    para(`Un utilisateur a formulé une demande d'exercice de droit : <strong>${esc(typeDemande)}</strong>.`),
    tableau(lignes.map(([l, v]) => ligne(l, v))),
    para('<span style="color:#48566f;font-size:12.5px;">Délai légal de réponse : un mois. Vérifier les obligations de conservation applicables avant toute suppression effective.</span>')
  ].join(''))
    .replace('Suivre mes dossiers', '')
    .replace('Message automatique, merci de ne pas y répondre directement.', 'Alerte interne du portail client.');
  return avecLogo({ subject: `[Portail] Demande RGPD — ${typeDemande} — ${u.nom || u.id}`, text: texte, html });
}

/* ── Facture envoyée automatiquement à la validation de la formalité ─────── */
const montant = (n) => Number(n).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
function lignesVirementFacture(d) {
  const l = [['Bénéficiaire', 'FORMALYS CONSEIL']];
  if (process.env.FORMALYS_IBAN) l.push(['IBAN', process.env.FORMALYS_IBAN]);
  if (process.env.FORMALYS_BIC) l.push(['BIC', process.env.FORMALYS_BIC]);
  l.push(['Référence à indiquer', d.numeroFacture]);
  return l;
}
function blocReglement(d, k) {
  const lignes = lignesVirementFacture(d);
  const sansIban = !process.env.FORMALYS_IBAN;
  return {
    texte: [`NET À PAYER : ${montant(k.net)} TTC, par virement à réception.`, ...lignes.map(([a, b]) => `${a} : ${b}`),
      ...(sansIban ? ['Nos coordonnées bancaires vous sont communiquées sur simple demande à contact@formalysconseil.fr.'] : [])],
    html: tableau(lignes.map(([a, b]) => ligne(a, b))) + (sansIban ? para('<span style="color:#48566f;font-size:12.5px;">Nos coordonnées bancaires vous sont communiquées sur simple demande à contact@formalysconseil.fr.</span>') : '')
  };
}
const recapFacture = (d, k) => [
  ['Facture', d.numeroFacture],
  ['Formalité', d.formalite],
  ['Honoraires HT', montant(k.honorairesHT)],
  ['TVA 20 %', montant(k.tva)],
  ...(k.totalDebours > 0 ? [['Frais officiels avancés (greffe, annonce légale…)', montant(k.totalDebours) + ' (au réel, sans marge, hors TVA)']] : []),
  ['Total TTC', montant(k.totalTTC)],
  ...(k.acompte + k.provision > 0 ? [['Déjà réglé', montant(k.acompte + k.provision)]] : []),
  ['Net à payer', montant(Math.max(k.net, 0))]
];

export function mailFacture(d, k, pdf, { piecesJointes = [], message = '' } = {}) {
  const lien = urlSite() ? urlSite() + '/connexion.html?suite=%2F' : '';
  const prenom = d.deposantPrenom ? ' ' + d.deposantPrenom : '';
  const due = k.net > 0;
  const avecDocs = piecesJointes.length > 0;
  const intro = avecDocs
    ? `Bonne nouvelle : votre formalité « ${d.formalite} »${d.denomination ? ' pour ' + d.denomination : ''} est validée. Vous trouverez en pièces jointes ${piecesJointes.length > 1 ? 'vos documents définitifs (dont le Kbis)' : 'votre Kbis'} et votre facture (PDF), également disponibles dans votre espace.`
    : `Votre formalité « ${d.formalite} »${d.denomination ? ' pour ' + d.denomination : ''} est validée. Vous trouverez votre facture en pièce jointe (PDF), également disponible dans votre espace.`;
  const bloc = due ? blocReglement(d, k) : { texte: ['Aucun solde à régler : votre facture est entièrement acquittée.'], html: para('Aucun solde à régler : votre facture est entièrement acquittée.') };
  const recap = recapFacture(d, k);
  const texte = [`Bonjour${prenom},`, '', intro, '', ...recap.map(([a, b]) => `${a} : ${b}`), '', ...bloc.texte, '',
    ...(k.totalDebours > 0 ? ['Les frais officiels ont été avancés par FORMALYS CONSEIL pour votre compte et vous sont refacturés au réel, sans marge.', ''] : []),
    'Bien cordialement,', "L'équipe FORMALYS CONSEIL"].join('\n');
  const html = gabarit(avecDocs ? 'Votre formalité est validée' : `Votre facture ${d.numeroFacture}`, [
    para(`Bonjour${esc(prenom)},`), para(esc(intro)),
    message ? `<div style="background:#faf8f3;border-left:3px solid #0f1d35;padding:12px 14px;margin:6px 0 10px;font-size:13.5px;line-height:1.55;white-space:pre-line;font-family:Helvetica,Arial,sans-serif;"><strong>Message de FORMALYS CONSEIL</strong><br>${esc(message)}</div>` : '',
    tableau(recap.map(([a, b]) => ligne(a, b))),
    due ? `<h2 style="font-size:15px;margin:18px 0 6px;color:#0f1d35;font-family:Georgia,serif;font-weight:normal;">Règlement par virement</h2>` : '',
    bloc.html,
    k.totalDebours > 0 ? para('<span style="color:#48566f;font-size:12.5px;">Les frais officiels ont été avancés par FORMALYS CONSEIL pour votre compte et vous sont refacturés au réel, sans marge.</span>') : '',
    para("Bien cordialement,<br>L'équipe FORMALYS CONSEIL")
  ].join(''), lien);
  return avecLogo({
    to: d.deposantEmail, subject: avecDocs ? `Formalité validée — Kbis et facture ${d.numeroFacture} — ${d.reference} — ${d.denomination || d.siren || ''}` : `Votre facture ${d.numeroFacture} — ${d.formalite}${d.denomination ? ' — ' + d.denomination : ''}`, text: (message ? texte.replace(intro, intro + '\n\nMessage de FORMALYS CONSEIL :\n' + message) : texte), html,
    attachments: [...piecesJointes, { filename: `Facture-${d.numeroFacture}.pdf`, contentType: 'application/pdf', base64: Buffer.from(pdf).toString('base64') }]
  });
}

export function mailRelanceFacture(d, k, numero) {
  const lien = urlSite() ? urlSite() + '/connexion.html?suite=%2F' : '';
  const bloc = blocReglement(d, k);
  const texte = [`Bonjour ${d.deposantPrenom || ''},`.trim(), '',
    `Sauf erreur de notre part, la facture ${d.numeroFacture} de ${montant(k.net)} TTC (formalité « ${d.formalite} ») n'est pas encore réglée.`, '',
    ...bloc.texte, '', 'Si le virement est déjà parti, merci de ne pas tenir compte de ce message.', '', 'Bien cordialement,', "L'équipe FORMALYS CONSEIL"].join('\n');
  const html = gabarit(numero > 1 ? 'Votre facture est toujours en attente' : 'Rappel de paiement', [
    para(`Bonjour ${esc(d.deposantPrenom || '')},`),
    para(`Sauf erreur de notre part, la facture <strong>${esc(d.numeroFacture)}</strong> de <strong>${esc(montant(k.net))} TTC</strong> (formalité ${esc(d.formalite)}) n'est pas encore réglée.`),
    bloc.html, para('<span style="color:#48566f;font-size:12.5px;">Si le virement est déjà parti, merci de ne pas tenir compte de ce message.</span>'),
    para("Bien cordialement,<br>L'équipe FORMALYS CONSEIL")].join(''), lien);
  return avecLogo({ to: d.deposantEmail, subject: `${numero > 1 ? 'Rappel : ' : ''}facture ${d.numeroFacture} à régler — ${d.formalite}`, text: texte, html });
}


/* ── Dépôt groupé : un seul e-mail pour N formalités ── */
const totalHonoraires = (ds) => ds.reduce((t, d) => t + (typeof d.honoraires === 'number' ? d.honoraires : 0), 0);
const nbDevis = (ds) => ds.filter((d) => typeof d.honoraires !== 'number').length;

export function mailRecapDepot(ds) {
  const lien = urlSite() ? urlSite() + '/connexion.html?suite=%2F' : '';
  const d0 = ds[0];
  const prenom = d0.deposantPrenom ? ' ' + d0.deposantPrenom : '';
  const total = totalHonoraires(ds), devis = nbDevis(ds);
  const sommeTxt = `${euros(total)}${devis ? ` + ${devis} formalité${devis > 1 ? 's' : ''} sur devis` : ''}`;
  const texte = [`Bonjour${prenom},`, '',
    `Nous vous confirmons la bonne réception de vos ${ds.length} formalités. Chacune est enregistrée sous sa propre référence et suivie séparément.`, '',
    ...ds.flatMap((d, i) => [`${i + 1}. ${d.formalite} — ${nomSociete(d)} — réf. ${d.reference} — ${euros(d.honoraires)} (${listePieces(d).length} pièce${listePieces(d).length > 1 ? 's' : ''})`]), '',
    `Total des honoraires : ${sommeTxt} (hors frais officiels).`, '',
    'Cette commande est régie par la convention-cadre FORMALYS CONSEIL que vous avez acceptée. Une facture vous est adressée pour chaque formalité, à sa validation, payable par virement.', '',
    'Vous suivez chaque dossier depuis votre espace' + (lien ? ` : ${lien}` : '.'), '',
    'Les frais officiels (greffe, annonce légale, INPI) sont avancés par FORMALYS CONSEIL et refacturés sur justificatifs.', '',
    'Bien cordialement,', "L'équipe FORMALYS CONSEIL"].join('\n');
  const lignes = ds.map((d, i) => `<tr><td style="padding:9px 0;border-bottom:1px solid #e9e3d7;font-family:Helvetica,Arial,sans-serif;font-size:13.5px;line-height:1.5;vertical-align:top;"><strong>${i + 1}. ${esc(d.formalite)}</strong><br><span style="color:#48566f;font-size:12.5px;">${esc(nomSociete(d))} · réf. ${esc(d.reference)} · ${listePieces(d).length} pièce${listePieces(d).length > 1 ? 's' : ''}</span></td><td align="right" style="padding:9px 0;border-bottom:1px solid #e9e3d7;font-family:Helvetica,Arial,sans-serif;font-size:13.5px;font-weight:bold;white-space:nowrap;vertical-align:top;">${esc(euros(d.honoraires))}</td></tr>`).join('');
  const html = gabarit(`Nous avons bien reçu vos ${ds.length} formalités`, [
    para(`Bonjour${esc(prenom)},`),
    para(`Nous vous confirmons la bonne réception de vos <strong>${ds.length} formalités</strong>. Chacune est enregistrée sous sa propre référence et suivie séparément.`),
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e9e3d7;margin:6px 0 4px;">${lignes}</table>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;"><tr><td style="padding:10px 0;font-family:Helvetica,Arial,sans-serif;font-size:14px;font-weight:bold;">Total des honoraires (hors frais officiels)</td><td align="right" style="padding:10px 0;font-family:Helvetica,Arial,sans-serif;font-size:14px;font-weight:bold;white-space:nowrap;">${esc(sommeTxt)}</td></tr></table>`,
    para('Cette commande est régie par la <strong>convention-cadre FORMALYS CONSEIL</strong> que vous avez acceptée. Une facture vous est adressée pour <strong>chaque formalité, à sa validation</strong>, payable par virement.'),
    para('Vous suivez l\'avancement de chaque dossier depuis votre espace.'),
    para('<span style="color:#48566f;font-size:12.5px;">Les frais officiels (greffe, annonce légale, INPI) sont avancés par FORMALYS CONSEIL et refacturés sur justificatifs.</span>'),
    para('Bien cordialement,<br>L\'équipe FORMALYS CONSEIL')
  ].join(''), lien);
  return avecLogo({ to: d0.deposantEmail, subject: `Nous avons bien reçu vos ${ds.length} formalités — ${nomSociete(d0)}${ds.some((d) => nomSociete(d) !== nomSociete(d0)) ? ' et autres' : ''}`, text: texte, html });
}

export function mailRecapDepotInterne(ds) {
  const d0 = ds[0];
  const lienAdmin = urlSite() ? `${urlSite()}/admin.html` : '';
  const texte = [`${ds.length} formalités reçues d'un seul dépôt sur le portail.`, '',
    `Client : ${d0.clientNom || ''}`, `Envoyées par : ${d0.deposantNom || ''}${d0.deposantEmail ? ' — ' + d0.deposantEmail : ''}`, '',
    ...ds.map((d, i) => `${i + 1}. ${d.reference} — ${d.formalite} — ${nomSociete(d)} — ${euros(d.honoraires)} — ${listePieces(d).length} pièce(s)${lienAdmin ? ` — ${lienAdmin}#${d.id}` : ''}`), '',
    'Pour répondre au client, répondez simplement à cet e-mail.'].join('\n');
  const lignes = ds.map((d) => ligne(`${d.reference}`, `${d.formalite} — ${nomSociete(d)} — ${euros(d.honoraires)}`));
  const html = gabarit(`${ds.length} formalités reçues`, [
    para(`${ds.length} formalités reçues d'un seul dépôt. Elles apparaissent dans la file <strong>« À traiter »</strong> du back-office.`),
    tableau([ligne('Client', d0.clientNom || ''), ligne('Envoyées par', `${d0.deposantNom || ''}${d0.deposantEmail ? ' — ' + d0.deposantEmail : ''}`), ...lignes]),
    para('<span style="color:#48566f;font-size:12.5px;">Pour répondre au client, répondez simplement à cet e-mail.</span>')
  ].join(''), lienAdmin).replace('Suivre mes dossiers', 'Ouvrir le back-office').replace('Message automatique, merci de ne pas y répondre directement.', 'Alerte interne du portail client.');
  return avecLogo({ subject: `${ds.length} formalités reçues — ${d0.clientNom || ''} (${ds.map((d) => d.reference).join(', ')})`, text: texte, html, replyTo: d0.deposantEmail });
}
