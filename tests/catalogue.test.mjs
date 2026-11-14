/* Le catalogue reprend fidèlement la grille tarifaire 2026 de FORMALYS CONSEIL. */
import { test, assertEqual, assert, resumer } from './helpers.mjs';
import { FORMALITES, ETAPES, formaliteParCode } from '../netlify/functions/lib/catalogue.js';

const GRILLE = { '01': 155.40, '01b': 120, '02': 82.20, '03': 144, '03b': 117, '03c': 144, '04': 120, '05': 180, '06': 117, '07': 130, '08': 35, '09': 45 };

await test('Honoraires HT identiques à la grille tarifaire (exercice 2026)', () => {
  for (const [code, prix] of Object.entries(GRILLE)) assertEqual(formaliteParCode(code).honoraires, prix, code);
});
await test('Toutes les prestations de la grille sont dans le menu, plus « sur devis »', () => {
  for (const code of Object.keys(GRILLE)) assert(formaliteParCode(code), code);
  assertEqual(formaliteParCode('AUTRE').honoraires, null);
  assertEqual(new Set(FORMALITES.map((f) => f.code)).size, FORMALITES.length);
  FORMALITES.filter((f) => f.code !== 'AUTRE').forEach((f) => assert(f.honoraires > 0, f.code));
});
await test('Seules les immatriculations de société se déposent sans SIREN', () => {
  assertEqual(FORMALITES.filter((f) => f.creation).map((f) => f.code), ['01', '01b']);
});
await test('Chaque formalité propose des pièces conseillées', () => {
  FORMALITES.forEach((f) => assert(f.pieces.length > 0, f.code));
});
await test('Étapes : identifiants et libellés uniques', () => {
  assertEqual(new Set(ETAPES.map((e) => e.id)).size, ETAPES.length);
  assertEqual(new Set(ETAPES.map((e) => e.libelle)).size, ETAPES.length);
});
resumer();
