/* Connexion et compte de l'utilisateur.
 *
 *   POST /api/connexion      { identifiant, motDePasse }  -> pose le cookie de session
 *   POST /api/deconnexion                                 -> efface le cookie
 *   GET  /api/moi                                          -> l'utilisateur connecté
 *   POST /api/mot-de-passe   { actuel, nouveau }           -> change son mot de passe
 *
 * L'identifiant est soit « prenom.nom » (créé par FORMALYS à l'ouverture du
 * compte), soit l'adresse e-mail du salarié.
 */

import { creerJeton, lireJeton, cookieSession, cookieEffacement, hacherMotDePasse, verifierMotDePasse, versionMotDePasse } from '../lib/session.js';
import { genererSecret, verifierCodeTotp, otpauthUrl, secretLisible, genererCodesSecours } from '../lib/totp.js';
import { lister, obtenir, modifier, formuleTexte, TABLES } from './lib/airtable.js';
import { versDossier } from './lib/modele-dossier.js';
import { envoyerMail, adresseNotificationInterne } from './lib/smtp.js';
import { mailReinitialisation, mailDemandeDroitRgpd, urlSite } from './lib/mails.js';
import {
  gerer, json, ErreurHttp, exigerSession, verifierConfiguration, secretSession, lireCorps,
  versUtilisateur, utilisateurPublic, ID_ADMIN_ENV, versionAdminEnv, utilisateurAdminEnv, egaliteConstante
} from './lib/auth.js';
import { magasin } from './lib/stockage.js';
import { journaliser } from './lib/journal.js';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/* Plafond de tentatives de connexion : protège un identifiant donné (compte
   réel ou non, pour ne pas distinguer les deux à l'attaquant) contre le
   « bourrage » de mots de passe. Même magasin (Netlify Blobs) que le plafond
   de l'assistant. Au-delà de MAX_TENTATIVES échecs sur une fenêtre glissante
   de FENETRE_MS, la connexion est bloquée (429) AVANT toute vérification du
   mot de passe — qu'il s'agisse du bon mot de passe ou non. */
const MAX_TENTATIVES = 6;
const FENETRE_MS = 15 * 60 * 1000;

async function magasinTentatives() {
  return magasin('connexion-throttle');
}

async function verifierPlafondTentatives(id) {
  const magasin = await magasinTentatives();
  const brut = await magasin.get(`tentatives:${id}`, { type: 'json' });
  if (brut && brut.echecs >= MAX_TENTATIVES && Date.now() - brut.premier < FENETRE_MS) {
    const restantes = Math.ceil((FENETRE_MS - (Date.now() - brut.premier)) / 60000);
    throw new ErreurHttp(429, 'trop-de-tentatives', `Trop de tentatives échouées. Réessayez dans ${restantes} minute${restantes > 1 ? 's' : ''}, ou utilisez « Mot de passe oublié ? ».`);
  }
}

async function enregistrerEchecConnexion(id) {
  const magasin = await magasinTentatives();
  const cle = `tentatives:${id}`;
  const brut = await magasin.get(cle, { type: 'json' });
  const frais = !brut || Date.now() - brut.premier >= FENETRE_MS;
  await magasin.setJSON(cle, frais ? { echecs: 1, premier: Date.now() } : { echecs: brut.echecs + 1, premier: brut.premier });
}

async function reinitialiserTentatives(id) {
  await (await magasinTentatives()).delete(`tentatives:${id}`);
}

async function ouvrirSession(u, version) {
  const jeton = await creerJeton({ u: u.id, r: u.role, v: version }, secretSession());
  return json({ utilisateur: utilisateurPublic(u) }, 200, { 'Set-Cookie': cookieSession(jeton) });
}

async function connexion(request) {
  verifierConfiguration();
  const corps = await lireCorps(request);

  // Étape 2 (si le compte a la double authentification active) : le mot de
  // passe a déjà été vérifié à l'étape 1, il reste à valider le code.
  if (corps.jeton2fa) return connexionDeuxiemeFacteur(corps);

  const { identifiant, motDePasse } = corps;
  const id = String(identifiant || '').trim().toLowerCase();
  if (!id || !motDePasse) throw new ErreurHttp(400, 'champs', 'Identifiant et mot de passe requis.');

  await verifierPlafondTentatives(id);

  const adminId = (process.env.ADMIN_IDENTIFIANT || 'admin').toLowerCase();
  if (process.env.ADMIN_PASSWORD && id === adminId) {
    if (egaliteConstante(motDePasse, process.env.ADMIN_PASSWORD)) {
      await reinitialiserTentatives(id);
      // Le compte administrateur de secours n'a pas de double authentification
      // (il n'existe pas dans Airtable — ses identifiants vivent dans Netlify).
      return ouvrirSession(utilisateurAdminEnv(), await versionAdminEnv());
    }
    await Promise.all([pause(600), enregistrerEchecConnexion(id)]);
    throw new ErreurHttp(401, 'identifiants', 'Identifiant ou mot de passe incorrect.');
  }

  const recs = await lister(TABLES.utilisateurs(), {
    formule: `OR(LOWER({Identifiant})=${formuleTexte(id)}, LOWER({Email})=${formuleTexte(id)})`
  });
  const rec = recs[0];
  const u = rec ? versUtilisateur(rec) : null;
  const ok = u ? await verifierMotDePasse(motDePasse, u._hash) : false;
  if (!ok) {
    await Promise.all([pause(600), enregistrerEchecConnexion(id)]); // ralentit les essais en série + comptabilise l'échec
    journaliser('connexion-echec', { cible: id });
    throw new ErreurHttp(401, 'identifiants', 'Identifiant ou mot de passe incorrect.');
  }
  if (!u.actif) throw new ErreurHttp(403, 'inactif', 'Ce compte a été désactivé. Contactez FORMALYS CONSEIL.');
  await reinitialiserTentatives(id);

  if (u.deuxFaActif) {
    // Jeton de courte durée (5 min), porté par le client vers l'étape 2 —
    // jamais un cookie de session : charge.t l'exclut explicitement de exigerSession.
    const jeton2fa = await creerJeton({ t: '2fa', u: u.id, v: versionMotDePasse(u._hash) }, secretSession(), 5 / 1440);
    return json({ deuxFaRequise: true, jeton2fa });
  }

  await modifier(TABLES.utilisateurs(), u.id, { 'Dernière connexion': new Date().toISOString() }).catch(() => {});
  journaliser('connexion', { acteur: u.identifiant || u.id, cible: u.id });
  return ouvrirSession(u, versionMotDePasse(u._hash));
}

async function connexionDeuxiemeFacteur({ jeton2fa, codeTotp, codeSecours }) {
  const invalide = () => new ErreurHttp(400, '2fa-jeton', 'Session de connexion expirée — recommencez depuis le début.');
  const charge = await lireJeton(jeton2fa, secretSession());
  if (!charge || charge.t !== '2fa') throw invalide();
  const rec = await obtenir(TABLES.utilisateurs(), charge.u);
  const u = rec ? versUtilisateur(rec) : null;
  if (!u || !u.actif || !u.deuxFaActif || charge.v !== versionMotDePasse(u._hash)) throw invalide();

  const cleThrottle = `2fa:${u.id}`;
  await verifierPlafondTentatives(cleThrottle);

  let codesRestants = null;
  let ok = false;
  if (codeTotp) {
    ok = await verifierCodeTotp(u._deuxFaSecret, codeTotp);
  } else if (codeSecours) {
    const liste = u._deuxFaCodesSecours ? JSON.parse(u._deuxFaCodesSecours) : [];
    const propre = String(codeSecours).toUpperCase().replace(/\s|-/g, '');
    for (const entree of liste) {
      if (entree.utilise) continue;
      if (await verifierMotDePasse(propre, entree.hash)) { entree.utilise = true; ok = true; codesRestants = liste; break; }
    }
  } else {
    throw new ErreurHttp(400, 'champs', 'Code requis.');
  }

  if (!ok) {
    await Promise.all([pause(600), enregistrerEchecConnexion(cleThrottle)]);
    throw new ErreurHttp(401, '2fa-code', 'Code incorrect.');
  }
  await reinitialiserTentatives(cleThrottle);

  const champs = { 'Dernière connexion': new Date().toISOString() };
  if (codesRestants) champs['2FA Codes de secours (JSON)'] = JSON.stringify(codesRestants);
  await modifier(TABLES.utilisateurs(), u.id, champs).catch(() => {});
  journaliser('connexion', { acteur: u.identifiant || u.id, cible: u.id, details: codeSecours ? '2FA (code de secours)' : '2FA' });
  return ouvrirSession(u, versionMotDePasse(u._hash));
}

/* Double authentification : activer (génère un secret, pas encore actif tant
   que non confirmé) -> confirmer (vérifie un premier code, active, renvoie les
   codes de secours UNE SEULE FOIS) -> désactiver (mot de passe requis). */
async function deuxFa(request) {
  const u = await exigerSession(request);
  if (u.id === ID_ADMIN_ENV) throw new ErreurHttp(400, 'admin-env', "Le compte administrateur de secours n'a pas de double authentification.");
  const { action, code, motDePasse } = await lireCorps(request);

  if (action === 'activer') {
    const secret = genererSecret();
    await modifier(TABLES.utilisateurs(), u.id, { '2FA Secret': secret, '2FA Actif': false, '2FA Codes de secours (JSON)': '' });
    return json({ secret, secretLisible: secretLisible(secret), otpauthUrl: otpauthUrl(secret, u.identifiant || u.email) });
  }

  if (action === 'confirmer') {
    const rec = await obtenir(TABLES.utilisateurs(), u.id);
    const frais = versUtilisateur(rec);
    if (!frais._deuxFaSecret) throw new ErreurHttp(400, '2fa-etat', "Démarrez d'abord l'activation.");
    if (!(await verifierCodeTotp(frais._deuxFaSecret, code))) throw new ErreurHttp(400, '2fa-code', 'Code incorrect — vérifiez l\'heure de votre téléphone.');
    const codes = genererCodesSecours();
    const codesHaches = await Promise.all(codes.map(async (c) => ({ hash: await hacherMotDePasse(c.replace(/-/g, '')), utilise: false })));
    await modifier(TABLES.utilisateurs(), u.id, { '2FA Actif': true, '2FA Codes de secours (JSON)': JSON.stringify(codesHaches) });
    journaliser('2fa-activee', { acteur: u.identifiant || u.id, cible: u.id });
    return json({ ok: true, codesSecours: codes });
  }

  if (action === 'desactiver') {
    if (!(await verifierMotDePasse(motDePasse, u._hash))) throw new ErreurHttp(400, 'mot-de-passe', 'Mot de passe incorrect.');
    await modifier(TABLES.utilisateurs(), u.id, { '2FA Actif': false, '2FA Secret': '', '2FA Codes de secours (JSON)': '' });
    journaliser('2fa-desactivee', { acteur: u.identifiant || u.id, cible: u.id, details: 'par le titulaire du compte' });
    return json({ ok: true });
  }

  throw new ErreurHttp(400, 'action', 'Action inconnue.');
}

async function changerMotDePasse(request) {
  const u = await exigerSession(request);
  if (u.id === ID_ADMIN_ENV) {
    throw new ErreurHttp(400, 'admin-env', "Le mot de passe du compte administrateur de secours se change dans les variables d'environnement Netlify (ADMIN_PASSWORD).");
  }
  const { actuel, nouveau } = await lireCorps(request);
  if (!(await verifierMotDePasse(actuel, u._hash))) throw new ErreurHttp(400, 'actuel', 'Mot de passe actuel incorrect.');
  if (!nouveau || String(nouveau).length < 10) throw new ErreurHttp(400, 'faible', 'Le nouveau mot de passe doit contenir au moins 10 caractères.');
  const hash = await hacherMotDePasse(String(nouveau));
  await modifier(TABLES.utilisateurs(), u.id, { 'Mot de passe (hash)': hash, 'Mot de passe provisoire': false });
  journaliser('mot-de-passe-change', { acteur: u.identifiant || u.id, cible: u.id });
  // Nouvelle session immédiatement (l'ancienne devient invalide avec l'ancien hash).
  return ouvrirSession(u, versionMotDePasse(hash));
}

/* POST /api/profil { prenom, nom, fonction } — l'administrateur renseigne son
   nom d'affichage. L'identifiant de connexion ne change jamais. */
async function modifierProfil(request) {
  const u = await exigerSession(request, ['admin']);
  const c = await lireCorps(request);
  const net = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
  const prenom = net(c.prenom, 60), nom = net(c.nom, 60), fonction = net(c.fonction, 80);
  if (!prenom) throw new ErreurHttp(400, 'prenom', 'Indiquez votre prénom.');
  if (u.id === ID_ADMIN_ENV) {
    await (await magasin('profils')).setJSON('admin-env', { prenom, nom, fonction });
  } else {
    await modifier(TABLES.utilisateurs(), u.id, { 'Prénom': prenom, 'Nom': nom, 'Fonction': fonction });
  }
  journaliser('profil-modifie', { acteur: u.identifiant || u.id, cible: u.id, details: [prenom, nom].filter(Boolean).join(' ') });
  return json({ utilisateur: utilisateurPublic({ ...u, prenom, nom, fonction }) });
}

/* Mot de passe oublié : lien valable 1 heure, à usage unique (il porte la
   « version » du mot de passe actuel, qui change dès qu'on s'en sert). La
   réponse est toujours la même, que le compte existe ou non. */
const REPONSE_OUBLI = { ok: true, message: 'Si un compte correspond, un e-mail avec un lien de réinitialisation vient de vous être envoyé (valable 1 heure).' };
async function motDePasseOublie(request) {
  verifierConfiguration();
  const { identifiant } = await lireCorps(request);
  const id = String(identifiant || '').trim().toLowerCase();
  if (!id) throw new ErreurHttp(400, 'champs', 'Indiquez votre identifiant ou votre adresse e-mail.');
  // Même plafond que la connexion : empêche de noyer une boîte e-mail sous les
  // liens de réinitialisation, ou de faire tourner Airtable/SMTP pour rien.
  await verifierPlafondTentatives('oubli:' + id);
  await enregistrerEchecConnexion('oubli:' + id);
  const recs = await lister(TABLES.utilisateurs(), { formule: `OR(LOWER({Identifiant})=${formuleTexte(id)}, LOWER({Email})=${formuleTexte(id)})` });
  const u = recs[0] ? versUtilisateur(recs[0]) : null;
  if (u && u.actif && u.email && u._hash) {
    const jeton = await creerJeton({ t: 'reinit', u: u.id, v: versionMotDePasse(u._hash) }, secretSession(), 1 / 24);
    const base = urlSite() || new URL(request.url).origin;
    await envoyerMail(mailReinitialisation(u, `${base}/connexion.html?reinit=${encodeURIComponent(jeton)}`));
  } else {
    await pause(300);
  }
  return json(REPONSE_OUBLI);
}

/* Accueil du client qui clique sur « Créer mon espace » : renvoie de quoi
   personnaliser la page (prénom, société, identifiant) SANS rien ouvrir —
   uniquement si le lien est valide. Aucune donnée au-delà de ces 4 champs. */
async function bienvenue(request) {
  verifierConfiguration();
  const jeton = new URL(request.url).searchParams.get('jeton') || '';
  const charge = await lireJeton(jeton, secretSession());
  if (!charge || charge.t !== 'reinit') return json({ valide: false });
  const rec = await obtenir(TABLES.utilisateurs(), charge.u);
  const u = rec ? versUtilisateur(rec) : null;
  if (!u || !u.actif || charge.v !== versionMotDePasse(u._hash)) return json({ valide: false });
  return json({ valide: true, prenom: u.prenom || '', societe: u.clientNom || '', identifiant: u.identifiant || '', email: u.email || '' });
}

async function reinitialiser(request) {
  verifierConfiguration();
  const { jeton, nouveau } = await lireCorps(request);
  const charge = await lireJeton(jeton, secretSession());
  const invalide = () => new ErreurHttp(400, 'lien', 'Ce lien n\'est plus valable (expiré ou déjà utilisé). Demandez-en un nouveau.');
  if (!charge || charge.t !== 'reinit') throw invalide();
  const rec = await obtenir(TABLES.utilisateurs(), charge.u);
  const u = rec ? versUtilisateur(rec) : null;
  if (!u || !u.actif || charge.v !== versionMotDePasse(u._hash)) throw invalide();
  if (!nouveau || String(nouveau).length < 10) throw new ErreurHttp(400, 'faible', 'Le nouveau mot de passe doit contenir au moins 10 caractères.');
  const hash = await hacherMotDePasse(String(nouveau));
  await modifier(TABLES.utilisateurs(), u.id, { 'Mot de passe (hash)': hash, 'Mot de passe provisoire': false });
  journaliser('mot-de-passe-reinitialise', { acteur: u.identifiant || u.id, cible: u.id, details: 'via lien reçu par e-mail' });
  return ouvrirSession(u, versionMotDePasse(hash));
}

/* RGPD — droit à la portabilité : exporte les données personnelles de
   l'utilisateur connecté (son compte, et les dossiers dont il est
   personnellement le déposant — jamais, pour un simple salarié ou un
   référent, l'ensemble des dossiers de la société, qui ne sont pas ses
   données personnelles). L'administrateur FORMALYS exporte uniquement
   son propre compte : les données clients ne lui appartiennent pas non
   plus personnellement. */
async function exporterMesDonnees(request) {
  const u = await exigerSession(request);
  const recs = u.id === ID_ADMIN_ENV ? [] : await lister(TABLES.dossiers(), { formule: `{Déposant ID}=${formuleTexte(u.id)}` });
  const dossiers = recs.map((r) => versDossier(r, { admin: false })).map((d) => ({
    reference: d.reference, formalite: d.formalite, denomination: d.denomination, siren: d.siren,
    statut: d.statutLibelle, creeLe: d.creeLe, deposeLe: d.deposeLe, misAJourLe: d.misAJourLe, commentaire: d.commentaire
  }));
  journaliser('rgpd-export', { acteur: u.identifiant || u.id, cible: u.id });
  return json({
    exporteLe: new Date().toISOString(),
    compte: utilisateurPublic(u),
    dossiersDeposesParMoi: dossiers
  });
}

/* RGPD — demande d'exercice d'un droit (effacement, accès, rectification…) :
   ne supprime ni ne modifie rien automatiquement — chaque demande doit être
   vérifiée au regard des durées de conservation légales (voir la politique
   de confidentialité) — mais la transmet immédiatement au DPO pour
   traitement sous un mois. */
async function demanderDroitRgpd(request) {
  const u = await exigerSession(request);
  const { type } = await lireCorps(request);
  const libelles = { suppression: 'Suppression du compte et des données', acces: 'Accès / copie des données', autre: "Autre demande relative aux données personnelles" };
  const libelle = libelles[type] || libelles.autre;
  const destinataire = adresseNotificationInterne();
  if (destinataire) await envoyerMail({ ...mailDemandeDroitRgpd(u, libelle), to: destinataire });
  journaliser('rgpd-demande', { acteur: u.identifiant || u.id, cible: u.id, details: libelle });
  return json({ ok: true, message: 'Votre demande a été transmise au délégué à la protection des données. Vous recevrez une réponse par e-mail dans un délai maximal d\'un mois.' });
}

export default gerer(async (request) => {
  const chemin = new URL(request.url).pathname;
  if (chemin === '/api/deconnexion') {
    return json({ deconnecte: true }, 200, { 'Set-Cookie': cookieEffacement() });
  }
  if (chemin === '/api/moi' && request.method === 'GET') {
    return json({ utilisateur: utilisateurPublic(await exigerSession(request)) });
  }
  if (chemin === '/api/mes-donnees' && request.method === 'GET') return exporterMesDonnees(request);
  if (chemin === '/api/bienvenue' && request.method === 'GET') return bienvenue(request);
  if (request.method !== 'POST') throw new ErreurHttp(405, 'methode', `Méthode ${request.method} non prise en charge.`);
  if (chemin === '/api/connexion') return connexion(request);
  if (chemin === '/api/2fa') return deuxFa(request);
  if (chemin === '/api/mot-de-passe') return changerMotDePasse(request);
  if (chemin === '/api/profil') return modifierProfil(request);
  if (chemin === '/api/mot-de-passe-oublie') return motDePasseOublie(request);
  if (chemin === '/api/mot-de-passe-reinitialiser') return reinitialiser(request);
  if (chemin === '/api/droits-rgpd') return demanderDroitRgpd(request);
  throw new ErreurHttp(404, 'route', 'Route inconnue.');
});

export const config = { path: ['/api/connexion', '/api/deconnexion', '/api/moi', '/api/profil', '/api/2fa', '/api/mot-de-passe', '/api/mot-de-passe-oublie', '/api/mot-de-passe-reinitialiser', '/api/bienvenue', '/api/mes-donnees', '/api/droits-rgpd'] };
