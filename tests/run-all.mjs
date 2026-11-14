/* Lance tous les tests de fumée (tests/*.test.mjs), chacun dans son propre
 * processus Node — nécessaire car plusieurs fichiers modifient des variables
 * d'environnement ou des globals (fetch, Response) qui ne doivent pas fuiter
 * d'un fichier de test à l'autre.
 *
 *   npm test            (ou : node tests/run-all.mjs)
 *
 * Avant de lancer, vérifie aussi la syntaxe de tous les fichiers .js/.mjs du
 * projet (netlify/functions/**, tests eux-mêmes) — un filet de sécurité
 * minimal qui aurait attrapé la plupart des erreurs bêtes rencontrées
 * pendant le développement.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const racine = join(__dirname, '..');

function trouverFichiers(dossier, extensions, exclure = ['node_modules', '.netlify']) {
  const resultats = [];
  for (const entree of readdirSync(dossier)) {
    if (exclure.includes(entree)) continue;
    const chemin = join(dossier, entree);
    const info = statSync(chemin);
    if (info.isDirectory()) resultats.push(...trouverFichiers(chemin, extensions, exclure));
    else if (extensions.some((ext) => entree.endsWith(ext))) resultats.push(chemin);
  }
  return resultats;
}

console.log('── Vérification syntaxique ──');
const fichiersJs = trouverFichiers(racine, ['.js', '.mjs']);
let erreursSyntaxe = 0;
for (const fichier of fichiersJs) {
  try {
    execFileSync('node', ['--check', fichier], { stdio: 'pipe' });
  } catch (e) {
    erreursSyntaxe++;
    console.log(`  ✗ ${fichier.replace(racine + '/', '')}`);
    console.log('    ' + e.stderr.toString().split('\n').slice(0, 5).join('\n    '));
  }
}
console.log(erreursSyntaxe === 0 ? `  ✓ ${fichiersJs.length} fichiers, aucune erreur de syntaxe` : `  ${erreursSyntaxe} fichier(s) en erreur`);

console.log('\n── Tests de fumée ──');
const fichiersTest = readdirSync(__dirname)
  .filter((f) => f.endsWith('.test.mjs'))
  .sort()
  .map((f) => join(__dirname, f));

let echecs = 0;
for (const fichier of fichiersTest) {
  const nom = fichier.split('/').pop();
  console.log(`\n${nom}`);
  try {
    const sortie = execFileSync('node', [fichier], { stdio: 'pipe', encoding: 'utf-8' });
    console.log(sortie.trimEnd());
  } catch (e) {
    echecs++;
    console.log((e.stdout || '').trimEnd());
    console.log((e.stderr || '').trimEnd());
  }
}

console.log('\n──────────────────────────');
if (erreursSyntaxe > 0 || echecs > 0) {
  console.log(`ÉCHEC — ${erreursSyntaxe} erreur(s) de syntaxe, ${echecs}/${fichiersTest.length} fichier(s) de test en échec.`);
  process.exit(1);
} else {
  console.log(`OK — ${fichiersTest.length} fichiers de test, aucune erreur de syntaxe.`);
}
