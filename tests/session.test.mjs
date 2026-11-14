/* Mots de passe et jetons de session (netlify/lib/session.js). */
import { test, assertEqual, assert, resumer } from './helpers.mjs';
import { hacherMotDePasse, verifierMotDePasse, creerJeton, lireJeton } from '../netlify/lib/session.js';

const S = 'secret-de-test-0123456789-abcdef';
await test('Hachage PBKDF2 salé : deux hachages différents, tous deux vérifiables', async () => {
  const a = await hacherMotDePasse('Bonjour2026!');
  const b = await hacherMotDePasse('Bonjour2026!');
  assert(a !== b, 'sel aléatoire');
  assert(await verifierMotDePasse('Bonjour2026!', a));
  assert(!(await verifierMotDePasse('bonjour2026!', a)));
  assert(!(await verifierMotDePasse('x', '')));
});
await test('Jeton : lu avec le bon secret, refusé avec un autre ou modifié', async () => {
  const j = await creerJeton({ u: 'rec1', r: 'salarie' }, S);
  assertEqual((await lireJeton(j, S)).u, 'rec1');
  assertEqual(await lireJeton(j, S + 'x'), null);
  const [corps, sig] = j.split('.');
  const falsifie = Buffer.from(JSON.stringify({ u: 'rec1', r: 'admin', exp: Date.now() + 1e9 })).toString('base64url');
  assertEqual(await lireJeton(falsifie + '.' + sig, S), null);
  assertEqual(await lireJeton(corps, S), null);
});
await test('Jeton expiré refusé', async () => {
  const j = await creerJeton({ u: 'rec1' }, S, -1);
  assertEqual(await lireJeton(j, S), null);
});
resumer();
