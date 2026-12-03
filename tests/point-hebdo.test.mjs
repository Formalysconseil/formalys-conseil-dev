import { test, assertEqual, assert, resumer } from './helpers.mjs';
const { calculerPoint, mailPoint } = await import('../netlify/functions/lib/point-hebdo.js');
const now = Date.parse('2026-11-23T08:00:00Z'), j = (n) => new Date(now - n * 86400000).toISOString();
const d = (ref, statut, dep, maj) => ({ ref, denomination: 'X', statut, deposeLe: j(dep), misAJourLe: j(maj), creeLe: j(dep) });
await test('Chiffres et anomalies', () => {
  const p = calculerPoint([d('A', 'recu', 1, 1), d('B', 'attente', 12, 8), d('C', 'valide', 6, 2), d('D', 'greffe', 20, 15), d('E', 'brouillon', 1, 1), d('F', 'recu', 4, 4)], now);
  assertEqual(p.deposes, 3); assertEqual(p.valides, 1); assertEqual(p.delaiMoyenJours, 4); assertEqual(p.enCours, 4); assertEqual(p.anomalies.length, 3);
  assert(/Point de la semaine — 3 déposé/.test(mailPoint(p, '', 'a@b.fr').subject));
});
resumer();
