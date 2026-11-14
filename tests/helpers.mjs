/* Petit harnais de test maison — volontairement minimal (pas de framework à
 * installer, juste `assert` + jsdom) pour rester cohérent avec le reste du
 * projet ("aucune dépendance, déployable tel quel"). jsdom est la seule
 * exception, et seulement en devDependency : jamais expédiée au navigateur.
 *
 * Chaque fichier tests/*.test.mjs s'exécute comme un script Node autonome
 * (exactement comme les scripts de vérification ponctuels utilisés pendant
 * le développement) : il déclare ses cas avec `test(nom, fn)`, puis appelle
 * `resumer()` à la fin pour afficher le résultat et sortir avec le bon code.
 */

const resultats = [];

export async function test(nom, fn) {
  try {
    await fn();
    resultats.push({ nom, ok: true });
  } catch (e) {
    resultats.push({ nom, ok: false, erreur: e && e.message ? e.message : String(e) });
  }
}

export function assertEqual(actuel, attendu, message) {
  const a = JSON.stringify(actuel);
  const b = JSON.stringify(attendu);
  if (a !== b) {
    throw new Error(`${message ? message + ' — ' : ''}attendu ${b}, obtenu ${a}`);
  }
}

export function assert(condition, message) {
  if (!condition) throw new Error(message || 'assertion échouée');
}

export function resumer() {
  const echecs = resultats.filter((r) => !r.ok);
  resultats.forEach((r) => {
    console.log((r.ok ? '  ✓ ' : '  ✗ ') + r.nom + (r.ok ? '' : ' — ' + r.erreur));
  });
  console.log(`${resultats.length - echecs.length}/${resultats.length} tests passés`);
  if (echecs.length) process.exit(1);
}

// Petite fabrique de Response minimale, utilisée par tous les tests qui
// simulent les fonctions Netlify (lesquelles renvoient de vrais `Response`
// natifs en production, mais Node n'en fournit pas toujours une version
// utilisable telle quelle selon la version).
export function ReponseTest(corps, init = {}) {
  return {
    ok: init.status === undefined || (init.status >= 200 && init.status < 300),
    status: init.status || 200,
    headers: init.headers || {},
    async json() { return JSON.parse(corps); },
    async text() { return corps; }
  };
}
