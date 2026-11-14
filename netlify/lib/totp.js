/* TOTP (RFC 6238) pour la double authentification du portail.
 *
 * Implémentation minimale en Web Crypto (crypto.subtle), sans dépendance,
 * compatible avec toute application d'authentification standard (Google
 * Authenticator, Authy, 1Password, Apple Mots de passe…). Partagée entre
 * l'edge function et les fonctions Node comme le reste de netlify/lib/.
 */

const ALPHABET_B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PERIODE_S = 30;

export function genererSecret(octets = 20) {
  return versBase32(crypto.getRandomValues(new Uint8Array(octets)));
}

function versBase32(octets) {
  let bits = '';
  for (const o of octets) bits += o.toString(2).padStart(8, '0');
  let sortie = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) sortie += ALPHABET_B32[parseInt(bits.slice(i, i + 5), 2)];
  const reste = bits.length % 5;
  if (reste) sortie += ALPHABET_B32[parseInt(bits.slice(-reste).padEnd(5, '0'), 2)];
  return sortie;
}

function depuisBase32(texte) {
  const propre = String(texte || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const c of propre) {
    const v = ALPHABET_B32.indexOf(c);
    if (v !== -1) bits += v.toString(2).padStart(5, '0');
  }
  const octets = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) octets.push(parseInt(bits.slice(i, i + 8), 2));
  return new Uint8Array(octets);
}

async function hotp(secretOctets, compteur) {
  const cle = await crypto.subtle.importKey('raw', secretOctets, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const tampon = new ArrayBuffer(8);
  new DataView(tampon).setBigUint64(0, BigInt(compteur), false);
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC', cle, tampon));
  const decalage = digest[digest.length - 1] & 0x0f;
  const code = ((digest[decalage] & 0x7f) << 24) | (digest[decalage + 1] << 16) | (digest[decalage + 2] << 8) | digest[decalage + 3];
  return String(code % 1000000).padStart(6, '0');
}

/* Calcule le code TOTP courant pour un secret donné — utilisé par les tests
   (qui n'ont pas d'application d'authentification sous la main) et, en
   pratique, implicitement par verifierCodeTotp ci-dessous. */
export async function calculerCodeTotp(secretBase32, maintenant = Date.now()) {
  const octets = depuisBase32(secretBase32);
  const compteur = Math.floor(maintenant / 1000 / PERIODE_S);
  return hotp(octets, compteur);
}

/* Vérifie un code à 6 chiffres, avec une tolérance d'une période (30 s) avant
   et après pour absorber un léger décalage d'horloge entre les appareils. */
export async function verifierCodeTotp(secretBase32, code, maintenant = Date.now()) {
  const propre = String(code || '').replace(/\D/g, '');
  if (propre.length !== 6 || !secretBase32) return false;
  const octets = depuisBase32(secretBase32);
  const compteurActuel = Math.floor(maintenant / 1000 / PERIODE_S);
  for (const delta of [0, -1, 1]) {
    if (await hotp(octets, compteurActuel + delta) === propre) return true;
  }
  return false;
}

export function otpauthUrl(secretBase32, identifiant, emetteur = 'FORMALYS CONSEIL') {
  const params = new URLSearchParams({ secret: secretBase32, issuer: emetteur, algorithm: 'SHA1', digits: '6', period: String(PERIODE_S) });
  return `otpauth://totp/${encodeURIComponent(emetteur)}:${encodeURIComponent(identifiant)}?${params}`;
}

/* Présentation du secret par blocs de 4 pour la saisie manuelle (quand la
   caméra/QR n'est pas pratique). */
export const secretLisible = (secretBase32) => String(secretBase32 || '').replace(/(.{4})/g, '$1 ').trim();

/* Codes de secours à usage unique, si l'appareil d'authentification est perdu. */
export function genererCodesSecours(n = 8) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans 0/O/1/I
  return Array.from({ length: n }, () =>
    Array.from(crypto.getRandomValues(new Uint8Array(8)), (o) => alphabet[o % alphabet.length]).join('').replace(/(.{4})(.{4})/, '$1-$2')
  );
}
