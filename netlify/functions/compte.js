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
import { lister, obtenir, modifier, formuleTexte, TABLES } from './lib/airtable.js';
import { envoyerMail } from './lib/smtp.js';
import { mailReinitialisation, urlSite } from './lib/mails.js';
import {
  gerer, json, ErreurHttp, exigerSession, verifierConfiguration, secretSession, lireCorps,
  versUtilisateur, utilisateurPublic, ID_ADMIN_ENV, versionAdminEnv, utilisateurAdminEnv
} from './lib/auth.js';
import { magasin } from './lib/stockage.js';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

function egaliteConstante(a, b) {
  a = String(a); b = String(b);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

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
  const { identifiant, motDePasse } = await lireCorps(request);
  const id = String(identifiant || '').trim().toLowerCase();
  if (!id || !motDePasse) throw new ErreurHttp(400, 'champs', 'Identifiant et mot de passe requis.');

  await verifierPlafondTentatives(id);

  const adminId = (process.env.ADMIN_IDENTIFIANT || 'admin').toLowerCase();
  if (process.env.ADMIN_PASSWORD && id === adminId) {
    if (egaliteConstante(motDePasse, process.env.ADMIN_PASSWORD)) {
      await reinitialiserTentatives(id);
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
    throw new ErreurHttp(401, 'identifiants', 'Identifiant ou mot de passe incorrect.');
  }
  if (!u.actif) throw new ErreurHttp(403, 'inactif', 'Ce compte a été désactivé. Contactez FORMALYS CONSEIL.');
  await reinitialiserTentatives(id);
  await modifier(TABLES.utilisateurs(), u.id, { 'Dernière connexion': new Date().toISOString() }).catch(() => {});
  return ouvrirSession(u, versionMotDePasse(u._hash));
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
  // Nouvelle session immédiatement (l'ancienne devient invalide avec l'ancien hash).
  return ouvrirSession(u, versionMotDePasse(hash));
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
  return ouvrirSession(u, versionMotDePasse(hash));
}

export default gerer(async (request) => {
  const chemin = new URL(request.url).pathname;
  if (chemin === '/api/deconnexion') {
    return json({ deconnecte: true }, 200, { 'Set-Cookie': cookieEffacement() });
  }
  if (chemin === '/api/moi' && request.method === 'GET') {
    return json({ utilisateur: utilisateurPublic(await exigerSession(request)) });
  }
  if (request.method !== 'POST') throw new ErreurHttp(405, 'methode', `Méthode ${request.method} non prise en charge.`);
  if (chemin === '/api/connexion') return connexion(request);
  if (chemin === '/api/mot-de-passe') return changerMotDePasse(request);
  if (chemin === '/api/mot-de-passe-oublie') return motDePasseOublie(request);
  if (chemin === '/api/mot-de-passe-reinitialiser') return reinitialiser(request);
  throw new ErreurHttp(404, 'route', 'Route inconnue.');
});

export const config = { path: ['/api/connexion', '/api/deconnexion', '/api/moi', '/api/mot-de-passe', '/api/mot-de-passe-oublie', '/api/mot-de-passe-reinitialiser'] };
