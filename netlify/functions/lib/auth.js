/* Authentification côté fonctions serveur : lecture de la session, contrôle
 * du compte dans Airtable à CHAQUE appel (un compte désactivé ou un mot de
 * passe réinitialisé coupe l'accès immédiatement, sans attendre l'expiration
 * du cookie), contrôle des rôles, et utilitaires de réponse JSON.
 */

import { lireJeton, lireCookie, versionMotDePasse } from '../../lib/session.js';
import { obtenir, TABLES, airtableConfigure } from './airtable.js';
import { magasin } from './stockage.js';

export class ErreurHttp extends Error {
  constructor(statut, code, message) {
    super(message);
    this.statut = statut;
    this.code = code;
  }
}

export function json(corps, statut = 200, entetes = {}) {
  return new Response(JSON.stringify(corps), {
    status: statut,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...entetes }
  });
}

/* Enveloppe commune : transforme les ErreurHttp en réponses JSON propres et
   toute autre exception en 502 (sans jamais renvoyer de pile d'appel). */
export const gerer = (handler) => async (request, context) => {
  try {
    return await handler(request, context);
  } catch (e) {
    if (e instanceof ErreurHttp) return json({ erreur: e.code, message: e.message }, e.statut);
    console.error('[portail]', e);
    // Jamais le message d'exception brut au client (peut contenir du texte
    // interne : erreur Airtable, trace d'une lib...) — toujours générique ici.
    return json({ erreur: 'serveur', message: 'Une erreur est survenue. Réessayez dans un instant.' }, 502);
  }
};

export const secretSession = () => process.env.SESSION_SECRET || '';

export function verifierConfiguration() {
  if (!secretSession() || secretSession().length < 24) {
    throw new ErreurHttp(500, 'configuration', "La variable d'environnement SESSION_SECRET (24 caractères minimum) n'est pas définie sur ce site.");
  }
  if (!airtableConfigure()) {
    throw new ErreurHttp(500, 'configuration', "La variable d'environnement AIRTABLE_TOKEN n'est pas définie sur ce site.");
  }
}

/* Compte administrateur « de secours » défini par variables d'environnement
   (ADMIN_IDENTIFIANT / ADMIN_PASSWORD) : permet la toute première connexion,
   avant qu'aucun utilisateur n'existe dans Airtable. */
export const ID_ADMIN_ENV = 'admin-env';
export async function versionAdminEnv() {
  const pw = process.env.ADMIN_PASSWORD || '';
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('formalys-admin:' + pw));
  return Array.from(new Uint8Array(h)).map((o) => o.toString(16).padStart(2, '0')).join('').slice(-10);
}
/* Profil (prénom, nom, fonction) du compte de secours : il n'a pas de fiche
   dans la table des utilisateurs, on le range dans Netlify Blobs. */
export async function profilAdminEnv() {
  try {
    const p = await (await magasin('profils')).get('admin-env', { type: 'json' });
    return p && typeof p === 'object' ? { prenom: String(p.prenom || ''), nom: String(p.nom || ''), fonction: String(p.fonction || '') } : {};
  } catch (e) { return {}; }
}
export const utilisateurAdminEnv = () => ({
  id: ID_ADMIN_ENV, prenom: 'Administrateur', nom: 'FORMALYS', identifiant: process.env.ADMIN_IDENTIFIANT || 'admin',
  email: process.env.FORMALYS_EMAIL_NOTIF || process.env.SMTP_USER || '', clientId: '', clientNom: 'FORMALYS CONSEIL',
  role: 'admin', actif: true
});

export function versUtilisateur(rec) {
  const f = (rec && rec.fields) || {};
  const role = String((f['Rôle'] && f['Rôle'].name) || f['Rôle'] || 'salarie');
  return {
    id: rec.id,
    prenom: f['Prénom'] || '',
    nom: f['Nom'] || '',
    fonction: f['Fonction'] || '',
    identifiant: f['Identifiant'] || '',
    email: f['Email'] || '',
    clientId: f['Client ID'] || '',
    clientNom: f['Client'] || '',
    role: ['salarie', 'referent', 'admin'].includes(role) ? role : 'salarie',
    actif: !!f['Actif'],
    motDePasseProvisoire: !!f['Mot de passe provisoire'],
    derniereConnexion: f['Dernière connexion'] || '',
    creeLe: f['Créé le'] || '',
    _hash: f['Mot de passe (hash)'] || '',
    deuxFaActif: !!f['2FA Actif'],
    _deuxFaSecret: f['2FA Secret'] || '',
    _deuxFaCodesSecours: f['2FA Codes de secours (JSON)'] || ''
  };
}

export const utilisateurPublic = (u) => {
  const { _hash, _deuxFaSecret, _deuxFaCodesSecours, ...reste } = u; // eslint-disable-line no-unused-vars
  return reste;
};

export async function exigerSession(request, roles) {
  verifierConfiguration();
  const charge = await lireJeton(lireCookie(request), secretSession());
  // Un jeton de réinitialisation de mot de passe (charge.t) n'ouvre jamais de session.
  if (!charge || charge.t) throw new ErreurHttp(401, 'session', 'Session expirée ou absente — merci de vous reconnecter.');

  let u;
  if (charge.u === ID_ADMIN_ENV) {
    if (!process.env.ADMIN_PASSWORD || charge.v !== await versionAdminEnv()) {
      throw new ErreurHttp(401, 'session', 'Session expirée — merci de vous reconnecter.');
    }
    const profil = await profilAdminEnv();
    u = { ...utilisateurAdminEnv(), ...Object.fromEntries(Object.entries(profil).filter(([, v]) => v)) };
  } else {
    const rec = await obtenir(TABLES.utilisateurs(), charge.u);
    if (!rec) throw new ErreurHttp(401, 'session', 'Compte introuvable — merci de vous reconnecter.');
    u = versUtilisateur(rec);
    if (!u.actif) throw new ErreurHttp(401, 'session', 'Ce compte a été désactivé. Contactez FORMALYS CONSEIL.');
    if (charge.v !== versionMotDePasse(u._hash)) throw new ErreurHttp(401, 'session', 'Votre mot de passe a changé — merci de vous reconnecter.');
  }
  if (roles && !roles.includes(u.role)) throw new ErreurHttp(403, 'droits', "Vous n'avez pas accès à cette fonction.");
  return u;
}

export async function lireCorps(request) {
  try {
    return await request.json();
  } catch (e) {
    throw new ErreurHttp(400, 'corps', 'Corps de requête JSON invalide.');
  }
}

export const normaliser = (s) => String(s || '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

export const emailValide = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || '').trim());

/* Comparaison à temps constant (évite qu'une différence de durée de réponse
   laisse deviner, caractère par caractère, un secret attendu — clé d'API,
   jeton...). */
export function egaliteConstante(a, b) {
  a = String(a); b = String(b);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
