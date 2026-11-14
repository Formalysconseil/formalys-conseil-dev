/* Sessions et mots de passe — module partagé entre le portique edge (Deno,
 * netlify/edge-functions/portique.js) et les fonctions serveur (Node,
 * netlify/functions/*). Il n'utilise que des API web standard (crypto.subtle,
 * TextEncoder, btoa/atob) disponibles dans les deux environnements : aucune
 * dépendance, aucun accès aux variables d'environnement ici (le secret est
 * toujours passé en paramètre par l'appelant).
 *
 * Mots de passe : PBKDF2-SHA256, 210 000 itérations, sel aléatoire de 16 octets.
 * Format stocké dans Airtable : "pbkdf2$<itérations>$<sel b64>$<empreinte b64>".
 * Le mot de passe en clair n'est JAMAIS stocké ni journalisé.
 *
 * Sessions : jeton "<charge utile base64url>.<signature HMAC base64url>" posé
 * dans un cookie HttpOnly. La charge utile contient l'identité de l'utilisateur
 * et une date d'expiration ; la signature empêche toute falsification.
 */

export const COOKIE_SESSION = 'formalys_session';
export const DUREE_SESSION_JOURS = 7;
const ITERATIONS = 210000;

const enc = new TextEncoder();

function versB64(octets) {
  let s = '';
  const tab = new Uint8Array(octets);
  for (let i = 0; i < tab.length; i++) s += String.fromCharCode(tab[i]);
  return btoa(s);
}
function depuisB64(b64) {
  const s = atob(b64);
  const tab = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) tab[i] = s.charCodeAt(i);
  return tab;
}
const versB64url = (octets) => versB64(octets).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const depuisB64url = (s) => depuisB64(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));

// Comparaison à temps constant : évite qu'un attaquant devine une signature
// ou une empreinte octet par octet en mesurant les temps de réponse.
function egaliteConstante(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function pbkdf2(motDePasse, sel, iterations) {
  const cle = await crypto.subtle.importKey('raw', enc.encode(motDePasse), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sel, iterations }, cle, 256);
}

export async function hacherMotDePasse(motDePasse) {
  const sel = crypto.getRandomValues(new Uint8Array(16));
  const empreinte = await pbkdf2(motDePasse, sel, ITERATIONS);
  return `pbkdf2$${ITERATIONS}$${versB64(sel)}$${versB64(empreinte)}`;
}

export async function verifierMotDePasse(motDePasse, stocke) {
  if (!stocke || typeof stocke !== 'string') return false;
  const [algo, iter, selB64, empreinteB64] = stocke.split('$');
  if (algo !== 'pbkdf2' || !iter || !selB64 || !empreinteB64) return false;
  const calcule = await pbkdf2(String(motDePasse || ''), depuisB64(selB64), Number(iter));
  return egaliteConstante(versB64(calcule), empreinteB64);
}

/* Empreinte courte du hachage du mot de passe, glissée dans la session :
   quand le mot de passe change (réinitialisation par FORMALYS, changement par
   l'utilisateur), toutes les sessions ouvertes avec l'ancien deviennent
   invalides au prochain appel API. */
export function versionMotDePasse(stocke) {
  return String(stocke || '').slice(-10);
}

async function signer(texte, secret) {
  const cle = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return versB64url(await crypto.subtle.sign('HMAC', cle, enc.encode(texte)));
}

export async function creerJeton(charge, secret, dureeJours = DUREE_SESSION_JOURS) {
  const complete = { ...charge, exp: Date.now() + dureeJours * 86400000 };
  const corps = versB64url(enc.encode(JSON.stringify(complete)));
  return `${corps}.${await signer(corps, secret)}`;
}

export async function lireJeton(jeton, secret) {
  if (!jeton || !secret) return null;
  const [corps, signature] = String(jeton).split('.');
  if (!corps || !signature) return null;
  const attendue = await signer(corps, secret);
  if (!egaliteConstante(attendue, signature)) return null;
  try {
    const charge = JSON.parse(new TextDecoder().decode(depuisB64url(corps)));
    if (!charge || typeof charge.exp !== 'number' || charge.exp < Date.now()) return null;
    return charge;
  } catch (e) {
    return null;
  }
}

export function lireCookie(request, nom = COOKIE_SESSION) {
  const brut = (request.headers.get && request.headers.get('cookie')) || '';
  const m = brut.match(new RegExp('(?:^|;\\s*)' + nom + '=([^;]+)'));
  return m ? m[1] : null;
}

export function cookieSession(jeton) {
  return `${COOKIE_SESSION}=${jeton}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${DUREE_SESSION_JOURS * 86400}`;
}
export function cookieEffacement() {
  return `${COOKIE_SESSION}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}
