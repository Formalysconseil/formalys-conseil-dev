/* TOTP : conforme au vecteur de test RFC 6238, tolérance d'horloge, et
 * codes de secours. */
import { test, assert, assertEqual, resumer } from './helpers.mjs';
import { genererSecret, verifierCodeTotp, otpauthUrl, genererCodesSecours, secretLisible } from '../netlify/lib/totp.js';

// Secret de test RFC 6238 (SHA1), encodé en base32 : "12345678901234567890" -> GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
const SECRET_RFC = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

await test('Code à T=59s conforme au vecteur de test RFC 6238', async () => {
  assert(await verifierCodeTotp(SECRET_RFC, '287082', 59000), 'code attendu non reconnu');
});

await test('Mauvais code refusé', async () => {
  assert(!(await verifierCodeTotp(SECRET_RFC, '000000', 59000)));
});

await test('Tolérance d’une période avant/après (dérive d’horloge)', async () => {
  // Juste après le changement de période (T=60s, compteur passe à 2) : le code
  // de la période précédente (compteur 1) doit encore être accepté une fois.
  assert(await verifierCodeTotp(SECRET_RFC, '287082', 60500));
});

await test('Secret généré : base32 valide, longueur cohérente', () => {
  const s = genererSecret();
  assert(/^[A-Z2-7]+$/.test(s), s);
  assert(s.length >= 30, s.length);
});

await test('URL otpauth bien formée', () => {
  const url = otpauthUrl(SECRET_RFC, 'julie.lefevre');
  assert(url.startsWith('otpauth://totp/'), url);
  assert(url.includes('secret=' + SECRET_RFC), url);
  assert(url.includes('julie.lefevre'), url);
});

await test('Codes de secours : 8 codes uniques, format XXXX-XXXX', () => {
  const codes = genererCodesSecours();
  assertEqual(codes.length, 8);
  assertEqual(new Set(codes).size, 8);
  codes.forEach((c) => assert(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(c), c));
});

await test('Présentation lisible du secret, par blocs de 4', () => {
  assertEqual(secretLisible('ABCDEFGH'), 'ABCD EFGH');
});

resumer();
