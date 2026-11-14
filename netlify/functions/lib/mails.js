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
  FORMALYS CONSEIL — SAS au capital de 1 000 € — 173 rue de Courcelles, 75017 Paris<br>Message automatique, merci de ne pas y répondre directement.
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

export function mailConfirmationDepot(d) {
  const pieces = listePieces(d);
  const lien = urlSite() ? urlSite() + '/' : '';
  const prenom = d.deposantPrenom ? ' ' + d.deposantPrenom : '';
  const texte = [
    `Bonjour${prenom},`,
    '',
    `Nous vous confirmons la bonne réception de votre demande de formalité. Elle est enregistrée sous la référence ${d.reference}.`,
    '',
    'VOTRE DEMANDE',
    `Formalité : ${d.formalite}`,
    `Société : ${nomSociete(d)}`,
    `Honoraires : ${euros(d.honoraires)}${d.honoraires != null ? ' (hors frais officiels)' : ''}`,
    `Reçue le : ${dateFr(d.deposeLe)}`,
    `Pièces transmises (${pieces.length}) :`,
    ...pieces.map((p) => '  - ' + p),
    '',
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
    tableau([
      ligne('Formalité', d.formalite),
      ligne('Société', nomSociete(d)),
      ligne('Honoraires', `${euros(d.honoraires)}${d.honoraires != null ? ' (hors frais officiels)' : ''}`),
      ligne('Reçue le', dateFr(d.deposeLe)),
      lignePieces(`Pièces transmises (${pieces.length})`, pieces)
    ]),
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
  const lien = urlSite() ? urlSite() + '/' : '';
  const intro = {
    analyse: 'Nos juristes ont commencé la vérification de vos pièces.',
    attente: 'Pour poursuivre votre formalité, nous avons besoin de pièces ou d\'informations complémentaires. Vous pouvez les ajouter directement depuis votre espace, dans le détail du dossier.',
    depose: 'Votre formalité a été déposée sur le guichet unique de l\'INPI.',
    greffe: 'Votre formalité est en cours d\'instruction par le greffe.',
    valide: 'Bonne nouvelle : votre formalité a été validée. Les documents définitifs sont disponibles dans votre espace dès leur mise en ligne.',
    annule: 'Votre dossier a été annulé.'
  }[nouveauStatut] || 'Le statut de votre dossier a évolué.';
  const texte = [
    `Bonjour ${d.deposantPrenom || ''},`.trim(), '',
    `Votre dossier ${d.reference} (${d.denomination || d.siren || ''} — ${d.formalite}) passe à l'étape : ${etape ? etape.libelle : nouveauStatut}.`, '',
    intro,
    nouveauStatut === 'attente' && (d.piecesARefaire || []).length ? `\nPièces à refaire :\n${d.piecesARefaire.map((p) => `  - ${p.type || p.nom} : ${p.controle.motif}`).join('\n')}` : '',
    message ? `\nMessage de FORMALYS CONSEIL :\n${message}` : '', '',
    lien ? `Suivre mes dossiers : ${lien}` : '', '',
    "L'équipe FORMALYS CONSEIL"
  ].join('\n');
  const html = gabarit(etape ? etape.libelle : 'Mise à jour de votre dossier', [
    para(`Bonjour ${esc(d.deposantPrenom || '')},`),
    para(esc(intro)),
    tableau([ligne('Référence', d.reference), ligne('Société', d.denomination || d.siren || ''), ligne('Formalité', d.formalite), ligne('Nouvelle étape', etape ? etape.libelle : nouveauStatut)]),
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
