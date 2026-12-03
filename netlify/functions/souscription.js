/* POST /api/souscription — souscription en ligne (page /souscrire.html).
 * Route publique, sans session.
 *
 * Parcours : le client choisit une formalité, renseigne sa société, coche l'acceptation
 * de la convention-cadre et de la Commande, puis clique « Je valide et je m'engage à
 * payer ». Le serveur
 *   1. contrôle tout (le tarif vient du CATALOGUE serveur, jamais du navigateur),
 *   2. génère la convention-cadre + récapitulatif de la Commande en PDF,
 *   3. conclut la Convention : le clic de validation vaut acceptation. Journal de preuve
 *      (horodatage UTC, IP, navigateur, e-mail, version, empreinte SHA-256, cases
 *      cochées) enregistré dans Netlify Blobs et Airtable,
 *   4. ouvre l'espace client (société + compte référent) et envoie l'accusé de
 *      réception par e-mail, PDF joint, avec le bouton « Créer mon espace » : un lien
 *      à usage unique qui laisse choisir son mot de passe (il prouve aussi que
 *      l'adresse e-mail est bien celle du client),
 *   5. prévient l'équipe.
 * Les opérations « sur devis » (code AUTRE) ne génèrent pas de contrat : la
 * demande est enregistrée et l'équipe répond avec un devis.
 *
 * Rien n'est bloquant : si Airtable ou le SMTP ne sont pas configurés (ou en panne),
 * la demande est tout de même acceptée et le statut indique à l'équipe ce qu'il
 * reste à faire à la main.
 */
import { gerer, json, ErreurHttp, lireCorps, emailValide } from './lib/auth.js';
import { creer, modifier, lister, formuleTexte, televerser, airtableConfigure, TABLES } from './lib/airtable.js';
import { envoyerMail, adresseNotificationInterne } from './lib/smtp.js';
import { formaliteParCode } from './lib/catalogue.js';
import { createHash, randomBytes } from 'node:crypto';
import { hacherMotDePasse, creerJeton, versionMotDePasse } from '../lib/session.js';
import { verifierConfiguration, secretSession, versUtilisateur } from './lib/auth.js';
import { urlSite } from './lib/mails.js';
import { genererContrat, VERSION_CONVENTION } from './lib/contrat.js';
import { stripeConfigure } from './lib/stripe.js';
import { calculerCommande, formaterEuros } from './lib/commande.js';
import { magasin } from './lib/stockage.js';
import { enveloppe, tableau, liste, echapper } from './lib/mails-souscription.js';

const texte = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const QUALITES = { dirigeant: 'représentant légal', futur: 'futur dirigeant', mandataire: 'mandataire' };
const FORMES = ['SAS', 'SASU', 'SARL', 'EURL', 'SCI', 'SA', 'SNC', 'Autre'];

/* Limite d'abus : cette route déclenche l'envoi d'un e-mail à une adresse saisie
   par le visiteur. Compteurs horaires par adresse IP et par adresse e-mail (hachées,
   on ne conserve ni l'IP ni l'e-mail en clair). Si le stockage est indisponible, on
   laisse passer plutôt que de bloquer un vrai client. */
async function hacher(valeur) {
  const empreinte = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(valeur));
  return [...new Uint8Array(empreinte)].slice(0, 16).map((o) => o.toString(16).padStart(2, '0')).join('');
}
async function autorise(cle, max) {
  try {
    const m = await magasin('souscription-limite');
    const maintenant = Date.now();
    const etat = (await m.get(cle, { type: 'json' })) || { debut: maintenant, n: 0 };
    if (maintenant - etat.debut > 3600 * 1000) { etat.debut = maintenant; etat.n = 0; }
    if (etat.n >= max) return false;
    etat.n += 1;
    await m.setJSON(cle, etat);
    return true;
  } catch (e) {
    console.warn('[souscription] limiteur indisponible :', e.message);
    return true;
  }
}

/* Ouvre l'espace client de la société : fiche Clients (réutilisée si le SIREN existe déjà) et
   compte « référent » dont le mot de passe est choisi par le client via un lien à usage unique
   (le même mécanisme que « mot de passe oublié », valable 14 jours). Ne lève jamais d'exception :
   en cas de souci (variables d'environnement, Airtable), l'équipe est alertée et crée l'espace à la main. */
async function ouvrirEspace({ prenom, nom, email, denomination, siren, reference, origine }) {
  try {
    verifierConfiguration();
    const deja = await lister(TABLES.utilisateurs(), { formule: `LOWER({Email})=${formuleTexte(email)}` });
    if (deja.length) return { etat: 'existant', lien: `${origine}/connexion.html` };
    let soc = siren ? (await lister(TABLES.clients(), { formule: `{SIREN}=${formuleTexte(siren)}` }))[0] : null;
    if (!soc) soc = await creer(TABLES.clients(), { Nom: denomination, SIREN: siren, 'Email facturation': email, Notes: `Créé automatiquement à la souscription ${reference}.`, Actif: true });
    const societe = { id: soc.id, nom: soc.fields['Nom'] || denomination };
    const compte = await creerCompte({ prenom, nom, email, societe, role: 'referent', origine });
    return { ...compte, societe };
  } catch (e) {
    console.error('[souscription] ouverture de l\'espace client :', e.message);
    return { etat: 'manuel', lien: '', raison: String(e && e.message || e).slice(0, 400) };
  }
}

/* Crée un compte rattaché à la société, avec un identifiant « prénom.nom » (suffixe numérique en cas
   d'homonyme) et une adresse e-mail unique ; le mot de passe est choisi par la personne via un lien
   à usage unique, valable 14 jours. */
async function creerCompte({ prenom, nom, email, societe, role, origine }) {
  const base = `${normaliserId(prenom)}.${normaliserId(nom)}`.replace(/^\.|\.$/g, '') || 'utilisateur';
  const pris = new Set((await lister(TABLES.utilisateurs(), { champs: ['Identifiant'] })).map((r) => String(r.fields['Identifiant'] || '').toLowerCase()));
  let identifiant = base; for (let i = 2; pris.has(identifiant); i++) identifiant = base + i;
  const aleatoire = Array.from(globalThis.crypto.getRandomValues(new Uint8Array(24)), (o) => o.toString(16).padStart(2, '0')).join('');
  const rec = await creer(TABLES.utilisateurs(), {
    'Prénom': prenom, 'Nom': nom, 'Identifiant': identifiant, 'Email': email,
    'Client ID': societe.id, 'Client': societe.nom, 'Rôle': role, 'Actif': true,
    'Mot de passe (hash)': await hacherMotDePasse(aleatoire), 'Mot de passe provisoire': true,
    'Créé le': new Date().toISOString(), 'Créé par': 'Souscription en ligne'
  });
  const u = versUtilisateur(rec);
  const jeton = await creerJeton({ t: 'reinit', u: u.id, v: versionMotDePasse(u._hash) }, secretSession(), 14);
  return { etat: 'cree', identifiant, lien: `${origine}/connexion.html?reinit=${encodeURIComponent(jeton)}&creation=1` };
}

/* Comptes des autres personnes qui doivent accéder à l'espace : une adresse e-mail = un compte, une
   invitation personnelle chacune. Ne lève jamais d'exception ; renvoie l'état de chaque invitation. */
async function inviterCollegues({ collegues, societe, referent, reference, origine }) {
  const resultats = [];
  for (const c of collegues) {
    try {
      const deja = await lister(TABLES.utilisateurs(), { formule: `LOWER({Email})=${formuleTexte(c.email)}` });
      if (deja.length) { resultats.push({ ...c, etat: 'existant' }); continue; }
      const compte = await creerCompte({ prenom: c.prenom, nom: c.nom, email: c.email, societe, role: 'salarie', origine });
      const intro = `${referent.prenom} ${referent.nom} vous a ouvert un accès à l'espace de ${societe.nom} sur le portail FORMALYS CONSEIL, pour déposer et suivre des formalités.`;
      const suite = 'Choisissez votre mot de passe pour activer votre accès. Ce lien est personnel, valable 14 jours et ne fonctionne qu\'une fois.';
      const envoi = await envoyerMail({
        to: c.email, subject: `Votre accès à l'espace ${societe.nom} — FORMALYS CONSEIL`,
        text: `Bonjour ${c.prenom},\n\n${intro}\n\n${suite}\nCréer mon accès : ${compte.lien}\n\nVotre identifiant de connexion sera : ${compte.identifiant}\n\nSi vous ne connaissez pas ${referent.prenom} ${referent.nom}, ignorez ce message.\n\nL'équipe FORMALYS CONSEIL`,
        html: enveloppe('Votre accès au portail',
          `<p style="margin:0 0 16px;">Bonjour ${echapper(c.prenom)},</p><p style="margin:0 0 16px;">${echapper(intro)}</p><p style="margin:0 0 16px;">${echapper(suite)}</p>` +
          `<p style="margin:24px 0;"><a href="${echapper(compte.lien)}" style="background:#9c7a3c;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:6px;font-weight:600;display:inline-block;">Créer mon accès</a></p>` +
          `<p style="margin:0 0 16px;">Votre identifiant de connexion sera : <strong>${echapper(compte.identifiant)}</strong></p>` +
          `<p style="margin:0 0 16px;font-size:12px;color:#5a6072;">Si vous ne connaissez pas ${echapper(referent.prenom)} ${echapper(referent.nom)}, ignorez ce message.</p><p style="margin:16px 0 0;">L’équipe FORMALYS CONSEIL</p>`)
      });
      resultats.push({ ...c, etat: envoi.envoye ? 'invite' : 'mail-non-envoye' });
    } catch (e) {
      console.error('[souscription] invitation :', e.message);
      resultats.push({ ...c, etat: 'echec' });
    }
  }
  return resultats;
}
const normaliserId = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

const referenceDossier = () => {
  const d = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const alea = Array.from(globalThis.crypto.getRandomValues(new Uint8Array(3)), (o) => o.toString(36).toUpperCase().padStart(2, '0')).join('').slice(0, 4);
  return `FC-${d}-${alea}`;
};

export default gerer(async (request) => {
  if (request.method !== 'POST') throw new ErreurHttp(405, 'methode', 'Méthode non autorisée.');
  const corps = await lireCorps(request);

  // Piège à robots : ce champ est invisible pour un humain.
  if (texte(corps.site, 200)) return json({ recue: true, mode: 'manuel' });

  const formalite = formaliteParCode(texte(corps.formalite, 20));
  if (!formalite) throw new ErreurHttp(400, 'formalite', 'Formalité inconnue : choisissez-en une dans la liste.');
  const surDevis = typeof formalite.honoraires !== 'number';

  const prenom = texte(corps.prenom, 100), nom = texte(corps.nom, 100);
  const email = texte(corps.email, 200).toLowerCase();
  const telephone = texte(corps.telephone, 30);
  const denomination = texte(corps.societe, 200);
  const siren = texte(corps.siren, 20).replace(/\s+/g, '');
  const forme = FORMES.includes(corps.forme) ? corps.forme : '';
  const qualite = QUALITES[corps.qualite] || '';
  // Autres personnes devant accéder à l'espace : une adresse e-mail = un compte (9 au plus en ligne).
  const brutes = Array.isArray(corps.collegues) ? corps.collegues.slice(0, 9) : [];
  const collegues = brutes.map((c) => ({ prenom: texte(c && c.prenom, 100), nom: texte(c && c.nom, 100), email: texte(c && c.email, 200).toLowerCase() }))
    .filter((c) => c.prenom || c.nom || c.email);
  const message = texte(corps.message, 2000);

  if (!prenom || !nom || !denomination) throw new ErreurHttp(400, 'champs', 'Indiquez votre prénom, votre nom et le nom de la société.');
  if (!emailValide(email)) throw new ErreurHttp(400, 'email', 'Indiquez une adresse e-mail valide : le contrat y sera envoyé.');
  if (!surDevis && collegues.length) {
    if (collegues.some((c) => !c.prenom || !c.nom || !emailValide(c.email))) throw new ErreurHttp(400, 'collegues', 'Pour chaque personne ajoutée, indiquez le prénom, le nom et une adresse e-mail valide (un compte = une adresse e-mail).');
    const mails = [email, ...collegues.map((c) => c.email)];
    if (new Set(mails).size !== mails.length) throw new ErreurHttp(400, 'collegues', 'Chaque personne doit avoir sa propre adresse e-mail : une adresse ne peut servir qu\'à un seul compte.');
  }
  const nbComptes = String(1 + (surDevis ? 0 : collegues.length));
  if (siren && !/^\d{9}$/.test(siren)) throw new ErreurHttp(400, 'siren', 'Le SIREN comporte 9 chiffres (laissez vide pour une société en cours de création).');
  if (!surDevis && (corps.cgu !== true || corps.pro !== true)) {
    throw new ErreurHttp(400, 'consentements', 'Cochez les deux cases pour continuer : acceptation de la convention et déclaration d\'activité professionnelle.');
  }

  const ip = request.headers.get('x-nf-client-connection-ip') || (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'inconnue';
  if (!(await autorise('ip-' + await hacher(ip), 8)) || !(await autorise('mail-' + await hacher(email), 3))) {
    throw new ErreurHttp(429, 'limite', 'Trop de demandes en peu de temps. Réessayez dans une heure ou écrivez-nous à contact@formalysconseil.fr.');
  }

  // Paiement en ligne (si Stripe est configuré) : le prix est recalculé ICI, jamais lu depuis le navigateur.
  let commande = null;
  if (!surDevis && stripeConfigure()) {
    try { commande = await calculerCommande({ code: formalite.code, promoCode: texte(corps.promo, 40) }); }
    catch (e) { throw new ErreurHttp(400, e.promo ? 'promo' : 'formalite', e.message); }
  }

  const reference = referenceDossier();
  const date = new Date();
  const client = { prenom, nom, email, qualite };
  const agent = texte(request.headers.get('user-agent'), 300);
  const societe = { denomination, forme, siren: siren ? siren.replace(/(\d{3})(?=\d)/g, '$1 ') : '' };

  const champsAirtable = {
    Nom: `${prenom} ${nom}`,
    Société: denomination,
    'E-mail': email,
    Besoin: surDevis ? `Devis — ${formalite.libelle}` : `Souscription — ${formalite.libelle}`,
    Message: message,
    'Reçu le': date.toISOString(),
    Statut: surDevis ? 'Demande de devis' : 'Convention conclue',
    'Téléphone': telephone,
    'Référence': reference,
    'Code formalité': formalite.code,
    'Forme juridique': forme,
    SIREN: siren,
    'Qualité': qualite,
    'Nb comptes': nbComptes
  };
  if (!surDevis) champsAirtable['Honoraires HT'] = commande ? commande.honorairesHT / 100 : formalite.honoraires;
  if (commande) {
    champsAirtable['Montant total (centimes)'] = commande.total;
    champsAirtable['Commande (JSON)'] = JSON.stringify(commande);
    champsAirtable['Statut paiement'] = 'À payer';
  }

  let enregistrement = null;
  if (airtableConfigure()) {
    try { enregistrement = await creer(TABLES.prospects(), champsAirtable); }
    catch (e) { console.error('[souscription] Airtable :', e.message); }
  }
  const majStatut = async (champs) => {
    if (!enregistrement) return;
    try { await modifier(TABLES.prospects(), enregistrement.id, champs); } catch (e) { console.error('[souscription] mise à jour Airtable :', e.message); }
  };

  let mode = 'devis', contrat = null, espace = { etat: 'manuel', lien: '' }, invites = [], lienPaiement = '';
  if (!surDevis) {
    contrat = genererContrat({ reference, date, client, societe, formalite, nbComptes });
    const nomFichier = `Convention-${reference}.pdf`;
    const sha256 = createHash('sha256').update(contrat.pdf).digest('hex');

    // Journal de preuve (Netlify Blobs) : tout ce qui établit qui a accepté, quand, et quel texte.
    // La Convention est conclue au clic de validation ; l'e-mail du client est ensuite confirmé
    // quand il crée son espace (lien à usage unique).
    const preuve = {
      reference, version: VERSION_CONVENTION, formalite: formalite.code, honorairesHT: formalite.honoraires,
      client: { prenom, nom, email, qualite }, societe: { denomination, forme, siren },
      acceptation: { horodatageUtc: date.toISOString(), ip, navigateur: agent, cases: { convention: true, activiteProfessionnelle: true } },
      empreinteTexte: contrat.empreinte, empreintePdfSha256: sha256,
      airtableId: enregistrement ? enregistrement.id : '', statut: 'convention conclue'
    };
    try {
      const m = await magasin('souscription-preuves');
      await m.setJSON(reference, preuve);
      await m.set(reference + '.pdf', contrat.pdf.buffer.slice(contrat.pdf.byteOffset, contrat.pdf.byteOffset + contrat.pdf.byteLength));
    } catch (e) { console.error('[souscription] journal de preuve indisponible :', e.message); }

    await majStatut({ 'Empreinte contrat': sha256, 'Accepté le': date.toISOString(), 'Preuve (JSON)': JSON.stringify(preuve) });
    if (enregistrement) {
      try { await televerser(enregistrement.id, 'Contrat (PDF)', { filename: nomFichier, contentType: 'application/pdf', contentBase64: Buffer.from(contrat.pdf).toString('base64') }, TABLES.prospects()); }
      catch (e) { console.warn('[souscription] PDF non joint à la fiche :', e.message); }
    }
    const origine = urlSite() || new URL(request.url).origin;
    espace = await ouvrirEspace({ prenom, nom, email, denomination, siren, reference, origine });
    if (commande) {
      try { lienPaiement = `${origine}/api/paiement?jeton=${encodeURIComponent(await creerJeton({ t: 'paiement', ref: reference }, secretSession(), 30))}`; }
      catch (e) { console.error('[souscription] lien de paiement :', e.message); }
    }
    if (collegues.length) {
      invites = espace.etat === 'cree'
        ? await inviterCollegues({ collegues, societe: espace.societe, referent: { prenom, nom }, reference, origine })
        : collegues.map((c) => ({ ...c, etat: 'a-creer' }));
    }
  }

  const recap = [
    ['Référence', echapper(reference)],
    ['Formalité', echapper(formalite.libelle)],
    ['Honoraires', surDevis ? 'Sur devis' : `${(commande ? commande.honorairesHT / 100 : formalite.honoraires).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} € HT`],
    ...(formalite.provision ? [['Provision frais officiels', `${formalite.provision.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} € TTC (estimée, ajustée au réel à la validation)`]] : []),
    ['Société', echapper(denomination) + (forme ? ' (' + echapper(forme) + ')' : '')],
    ['SIREN', siren ? echapper(siren) : '—'],
    ['Accès portail', echapper(nbComptes) + (nbComptes === '1' ? ' personne' : ' personnes')],
    ['Contact', `${echapper(prenom)} ${echapper(nom)}${qualite ? ' — ' + echapper(qualite) : ''}`],
    ['E-mail', `<a href="mailto:${echapper(email)}">${echapper(email)}</a>`],
    ['Téléphone', telephone ? echapper(telephone) : '—']
  ];
  const resumeTexte = `Référence : ${reference}\nFormalité : ${formalite.libelle}\nSociété : ${denomination}\nAccès portail : ${nbComptes}\nContact : ${prenom} ${nom} <${email}> ${telephone}\n\n${message || '(aucune précision)'}`;

  // E-mail au client : devis, ou contrat conclu (PDF joint) avec le bouton « Créer mon espace ».
  let resultatClient;
  if (surDevis) {
    const intro = "Nous avons bien reçu votre demande de devis et revenons vers vous sous 24 h ouvrées.";
    resultatClient = await envoyerMail({
      to: email, subject: `Votre demande de devis — FORMALYS CONSEIL (${reference})`,
      text: `Bonjour ${prenom},\n\n${intro}\n\nRécapitulatif :\n${resumeTexte}\n\nL'équipe FORMALYS CONSEIL`,
      html: enveloppe('Votre demande est bien reçue', `<p style="margin:0 0 16px;">Bonjour ${echapper(prenom)},</p><p style="margin:0 0 16px;">${echapper(intro)}</p>${tableau(recap.slice(0, 5))}<p style="margin:16px 0 0;">L’équipe FORMALYS CONSEIL</p>`)
    });
  } else {
    const quand = date.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' });
    const intro = `Votre convention-cadre et votre commande sont conclues (${quand}). Le contrat est joint à ce message en PDF.`;
    const suite = {
      cree: "Créez maintenant l'espace de votre société : choisissez votre mot de passe, puis déposez vos pièces et suivez votre dossier.",
      existant: "Un espace existe déjà à cette adresse e-mail : connectez-vous pour déposer vos pièces et suivre votre dossier.",
      manuel: "Nous créons l'espace de votre société sur le portail et vous écrivons sous 24 h ouvrées avec vos accès."
    }[espace.etat];
    const bouton = { cree: 'Créer mon espace', existant: 'Me connecter' }[espace.etat];
    resultatClient = await envoyerMail({
      to: email, subject: `Votre convention est conclue — FORMALYS CONSEIL (${reference})`,
      attachments: [{ filename: nomFichierContrat(reference), contentType: 'application/pdf', base64: Buffer.from(contrat.pdf).toString('base64') }],
      text: `Bonjour ${prenom},\n\n${intro}\n\n${suite}${espace.lien ? `\n${bouton} : ${espace.lien}` : ''}${lienPaiement ? `\n\nRÉGLER MA COMMANDE (${formaterEuros(commande.total)} TTC, par carte, paiement sécurisé Stripe) : ${lienPaiement}` : ''}\n\nRécapitulatif :\n${resumeTexte}\n\nSi vous n'êtes pas à l'origine de cette souscription, répondez à ce message : nous annulerons la commande.\n\nL'équipe FORMALYS CONSEIL`,
      html: enveloppe('Votre convention est conclue',
        `<p style="margin:0 0 16px;">Bonjour ${echapper(prenom)},</p><p style="margin:0 0 16px;">${echapper(intro)}</p>${tableau(recap.slice(0, 5))}` +
        `<p style="margin:0 0 16px;">${echapper(suite)}</p>` +
        (espace.lien ? `<p style="margin:24px 0;"><a href="${echapper(espace.lien)}" style="background:#9c7a3c;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:6px;font-weight:600;display:inline-block;">${bouton}</a></p>` : '') +
        (lienPaiement ? `<p style="margin:0 0 8px;">Pour démarrer, réglez votre commande en ligne : <strong>${echapper(formaterEuros(commande.total))} TTC</strong> (honoraires, TVA et provision pour frais officiels). Paiement par carte sécurisé par Stripe.</p><p style="margin:8px 0 24px;"><a href="${echapper(lienPaiement)}" style="background:#17273d;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:6px;font-weight:600;display:inline-block;">Régler ma commande</a></p>` : '') +
        (espace.etat === 'cree' ? `<p style="margin:0 0 16px;font-size:12px;color:#5a6072;">Ce lien est personnel, valable 14 jours et ne fonctionne qu’une fois.</p>` : '') +
        (invites.length ? `<p style="margin:0 0 16px;">Les autres personnes ont reçu chacune leur propre invitation par e-mail : ${invites.map((c) => echapper(`${c.prenom} ${c.nom}`)).join(', ')}.</p>` : '') +
        `<p style="margin:0 0 16px;font-size:12px;color:#5a6072;">Si vous n’êtes pas à l’origine de cette souscription, répondez à ce message : nous annulerons la commande.</p>` +
        '<p style="margin:16px 0 0;">L’équipe FORMALYS CONSEIL</p>')
    });
    mode = resultatClient.envoye ? 'conclue' : 'manuel';
    await majStatut({ Statut: resultatClient.envoye ? 'Convention conclue' : 'À traiter — e-mail au client non envoyé' });
  }

  const consigne = {
    conclue: espace.etat === 'cree'
      ? "Convention conclue au clic du client. Son espace est créé : il a reçu le contrat (PDF) et le bouton « Créer mon espace »."
      : espace.etat === 'existant'
        ? "Convention conclue. Un compte existe déjà avec cette adresse e-mail : le client a reçu le contrat et un lien de connexion. Vérifiez qu'il est rattaché à la bonne société."
        : "Convention conclue. ACTION REQUISE : l'espace client n'a PAS pu être créé automatiquement (voir les journaux) : créez la société et le compte référent à la main." + (espace.raison ? ` Cause : ${espace.raison}` : ''),
    manuel: "ACTION REQUISE : l'e-mail au client n'a PAS pu être envoyé. La convention est conclue (journal de preuve enregistré, PDF dans la fiche Airtable) : contactez le client.",
    devis: "Opération sur devis : aucun contrat généré. Répondez au client avec un devis."
  }[mode];
  const interne = adresseNotificationInterne();
  if (interne) {
    const libelleEtat = { invite: 'invitation envoyée', existant: 'compte déjà existant', 'a-creer': 'À CRÉER à la main (espace non créé)', 'mail-non-envoye': 'compte créé, e-mail NON envoyé', echec: 'ÉCHEC, à créer à la main' };
    const invitations = !surDevis && invites.length ? `<p style="margin:0 0 16px;">Accès demandés : <strong>${echapper(nbComptes)}</strong> —<br>${invites.map((c) => echapper(`${c.prenom} ${c.nom} <${c.email}> : ${libelleEtat[c.etat] || c.etat}`)).join('<br>')}</p>` : '';
    await envoyerMail({
      to: interne, replyTo: email,
      attachments: contrat ? [{ filename: nomFichierContrat(reference), contentType: 'application/pdf', base64: Buffer.from(contrat.pdf).toString('base64') }] : undefined,
      subject: `${mode === 'manuel' || (mode === 'conclue' && espace.etat === 'manuel') ? '[À traiter] ' : ''}${surDevis ? 'Demande de devis' : 'Convention conclue'} — ${denomination} (${reference})`,
      text: `${consigne}\n\n${resumeTexte}`,
      html: enveloppe(surDevis ? 'Nouvelle demande de devis' : 'Convention conclue', `<p style="margin:0 0 16px;"><strong>${echapper(consigne)}</strong></p>${invitations}${tableau(recap)}${message ? `<p style="margin:0 0 6px;color:#5a6072;font-size:13px;">Précisions du client</p><div style="background:#faf9f6;border:1px solid #e7e4dd;border-radius:6px;padding:12px 14px;">${echapper(message).replace(/\n/g, '<br>')}</div>` : ''}`)
    });
  }

  if (!enregistrement && !interne) console.warn('[souscription] reçue mais ni Airtable ni SMTP configurés :', resumeTexte);
  return json({ recue: true, mode, espace: espace.etat, reference, email, ...(lienPaiement ? { paiement: lienPaiement, total: formaterEuros(commande.total) } : {}) });
});

const nomFichierContrat = (reference) => `Convention-${reference}.pdf`;
export const config = { path: '/api/souscription' };
