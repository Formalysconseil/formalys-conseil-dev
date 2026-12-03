/* Facture automatique à la validation : modèle « FORMALYS avance les frais, le client paie à la validation »
 * (sans provision). Numérotation sans doublon, PDF + RIB en pièce jointe, rappels à J+7 et J+14. */
import { test, assertEqual, assert, resumer } from './helpers.mjs';
import { installer, base } from './airtable-simule.mjs';
process.env.SESSION_SECRET = 'secret-de-test-suffisamment-long-0123456789';
process.env.MAIL_MODE = 'journal'; process.env.FORMALYS_EMAIL_NOTIF = 'equipe@formalys.test';
process.env.SITE_URL = 'https://portail.formalys.test';
process.env.FORMALYS_IBAN = 'FR76 1234 5678 9012 3456 7890 123'; process.env.FORMALYS_BIC = 'TESTFRPP';
installer();
globalThis.__mailsEnvoyes = [];
const { magasinMemoire, definirStockageTest } = await import('../netlify/functions/lib/stockage.js');
definirStockageTest('factures-numeros', magasinMemoire());
const { emettreFacture, numeroSuivant } = await import('../netlify/functions/lib/facturation.js');
const { executerRelances } = await import('../netlify/functions/relances.js');
const { mailConfirmationDepot } = await import('../netlify/functions/lib/mails.js');
const { provisionPour } = await import('../netlify/functions/lib/catalogue.js');

const dossier = (id, extra = {}) => ({ id, createdTime: '2026-11-01T10:00:00Z', fields: { 'Référence': 'FC-T-' + id, 'Dénomination': 'Soc Test', 'Statut': 'Formalité validée', 'Formalité': 'Changement de président', 'Code formalité': '03b', 'Honoraires HT': 130, 'Email déposant': 'julie@client.test', 'Déposant': 'Julie Test', 'Frais de greffe': 186, "Frais d'annonce légale": 130.8, ...extra } });
const mailsA = (a) => globalThis.__mailsEnvoyes.filter((m) => m.to === a);

await test('Provision désactivée par défaut : aucune estimation, aucun bloc de virement au dépôt', async () => {
  assertEqual(provisionPour('03b'), null);
  const m = mailConfirmationDepot({ reference: 'R', formalite: 'F', denomination: 'S', deposantPrenom: 'J', deposantEmail: 'j@c.test', honoraires: 130, provisionEstimee: null, provisionRecueLe: '', pieces: [] });
  assert(!m.text.includes('PROVISION'), 'pas de provision');
});
await test('Indicateur « frais attendus » exposé au back-office', async () => {
  const { versDossier } = await import('../netlify/functions/lib/modele-dossier.js');
  assertEqual(versDossier(dossier('recX')).fraisAttendus, true);
  assertEqual(versDossier(dossier('recY', { 'Code formalité': 'AUTRE' })).fraisAttendus, false);
});
await test('Numérotation chronologique sans doublon, même en parallèle', async () => {
  const numeros = await Promise.all(Array.from({ length: 12 }, () => numeroSuivant(2026)));
  assertEqual(new Set(numeros).size, 12, 'tous différents');
  assert(numeros.every((n) => /^FA-2026-\d{4}$/.test(n)));
  assertEqual(await numeroSuivant(2026), 'FA-2026-0013');
  assertEqual(await numeroSuivant(2027), 'FA-2027-0001', 'repart à 1 chaque année');
});
await test('Validation : facture émise, PDF joint, RIB et référence dans le mail, montant net exact', async () => {
  base.Dossiers.length = 0; base.Dossiers.push(dossier('recA')); globalThis.__mailsEnvoyes = [];
  const r = await emettreFacture(base.Dossiers[0]);
  assertEqual(r.etat, 'envoyee'); assert(/^FA-\d{4}-\d{4}$/.test(r.numero));
  assertEqual(r.net, 472.8, 'honoraires TTC 156 + débours 316,80, rien déjà payé');
  const m = mailsA('julie@client.test')[0];
  assert(m.subject.includes(r.numero), 'objet');
  for (const x of ['472,80 €', 'FR76 1234 5678 9012 3456 7890 123', 'TESTFRPP', r.numero]) assert(m.text.includes(x) && m.html.includes(x), 'manque ' + x);
  assertEqual(m.attachments.length, 1); assertEqual(m.attachments[0].contentType, 'application/pdf');
  assert(Buffer.from(m.attachments[0].base64, 'base64').subarray(0, 4).toString() === '%PDF', 'PDF valide');
  assertEqual(base.Dossiers[0].fields['N° de facture'], r.numero); assert(base.Dossiers[0].fields['Facturé le']);
});
await test('Déjà facturé : pas de second envoi ni de second numéro ; renvoi possible, même numéro', async () => {
  globalThis.__mailsEnvoyes = [];
  const numero = base.Dossiers[0].fields['N° de facture'];
  assertEqual((await emettreFacture(base.Dossiers[0])).etat, 'deja'); assertEqual(globalThis.__mailsEnvoyes.length, 0);
  const r = await emettreFacture(base.Dossiers[0], { renvoyer: true });
  assertEqual(r.etat, 'envoyee'); assertEqual(r.numero, numero); assertEqual(mailsA('julie@client.test').length, 1);
});
await test('Frais réels non saisis : la facture ne part pas (éviter une facture fausse)', async () => {
  base.Dossiers.length = 0; base.Dossiers.push(dossier('recB', { 'Frais de greffe': null, "Frais d'annonce légale": null })); globalThis.__mailsEnvoyes = [];
  assertEqual((await emettreFacture(base.Dossiers[0])).etat, 'frais-manquants');
  assertEqual(globalThis.__mailsEnvoyes.length, 0); assert(!base.Dossiers[0].fields['N° de facture'], 'pas de numéro consommé');
  assertEqual((await emettreFacture(base.Dossiers[0], { sansFrais: true })).etat, 'envoyee', 'forçage explicite par l\'admin');
  base.Dossiers.length = 0; base.Dossiers.push(dossier('recB0', { 'Frais de greffe': 0, "Frais d'annonce légale": 0 }));
  assertEqual((await emettreFacture(base.Dossiers[0])).etat, 'envoyee', '0 saisi = aucun frais, la facture part');
});
await test('Formalité sur devis (sans honoraires) : pas de facture automatique', async () => {
  base.Dossiers.length = 0; base.Dossiers.push(dossier('recC', { 'Honoraires HT': null }));
  assertEqual((await emettreFacture(base.Dossiers[0])).etat, 'honoraires-absents');
});
await test('Rappels de paiement à J+7 puis J+14, deux au plus, et stop dès règlement', async () => {
  const J = 86400000, t0 = Date.parse('2026-11-10T08:00:00Z');
  base.Dossiers.length = 0; base.Dossiers.push(dossier('recD', { 'N° de facture': 'FA-2026-0099', 'Facturé le': '2026-11-10' })); globalThis.__mailsEnvoyes = [];
  assertEqual((await executerRelances(t0 + 3 * J)).relancesFacture, 0, 'trop tôt');
  assertEqual((await executerRelances(t0 + 8 * J)).relancesFacture, 1, 'J+7');
  assertEqual((await executerRelances(t0 + 9 * J)).relancesFacture, 0, 'pas deux fois');
  assertEqual((await executerRelances(t0 + 15 * J)).relancesFacture, 1, 'J+14');
  assertEqual((await executerRelances(t0 + 40 * J)).relancesFacture, 0, 'deux au plus');
  const m = mailsA('julie@client.test'); assertEqual(m.length, 2);
  assert(m[0].text.includes('FA-2026-0099') && m[0].text.includes('TESTFRPP') && m[1].subject.startsWith('Rappel'));
  base.Dossiers[0].fields['Relances facture'] = 0; base.Dossiers[0].fields['Facture payée le'] = '2026-11-20'; globalThis.__mailsEnvoyes = [];
  assertEqual((await executerRelances(t0 + 60 * J)).relancesFacture, 0, 'payée : plus de rappel');
});
resumer();
