/* Facture PDF : calculs (honoraires + TVA, débours hors TVA, provision) et endpoint admin. */
import { test, assertEqual, assert, resumer } from './helpers.mjs';
import { installer, base } from './airtable-simule.mjs';
process.env.SESSION_SECRET = 'secret-de-test-suffisamment-long-0123456789';
process.env.ADMIN_IDENTIFIANT = 'admin'; process.env.ADMIN_PASSWORD = 'MotDePasseAdmin!2026';
process.env.MAIL_MODE = 'journal'; process.env.SITE_URL = 'https://portail.formalys.test';
installer();
const stockage = await import('../netlify/functions/lib/stockage.js');
stockage.definirStockageTest(stockage.magasinMemoire());
stockage.definirStockageTest('connexion-throttle', stockage.magasinMemoire());
const { calculerFacture, genererFacture } = await import('../netlify/functions/lib/facture.js');
const compte = (await import('../netlify/functions/compte.js')).default;
const facture = (await import('../netlify/functions/facture.js')).default;

const d = { honoraires: 150, fraisGreffe: 37.45, fraisAnnonce: 180, autresFrais: 0, provisionEstimee: 285, provisionRecueLe: '2026-11-20', numeroFacture: 'F-2026-001', factureLe: '2026-11-24', formalite: 'Modification du siège', reference: 'FC-TEST', clientNom: 'MOURGREEN', denomination: 'MOURGREEN', siren: '123456789' };

await test('Honoraires + TVA 20 %, débours hors TVA, provision déduite', async () => {
  const k = calculerFacture(d);
  assertEqual(k.tva, 30); assertEqual(k.honorairesTTC, 180);
  assertEqual(k.totalDebours, 217.45); assertEqual(k.totalTTC, 397.45);
  assertEqual(k.provision, 285); assertEqual(k.net, 112.45);
});
await test('Sans provision reçue : rien n\'est déduit ; provision excédentaire : net négatif', async () => {
  assertEqual(calculerFacture({ ...d, provisionRecueLe: '' }).net, 397.45);
  assert(calculerFacture({ ...d, fraisGreffe: 0, fraisAnnonce: 0 }).net < 0, 'excédent à restituer');
});
await test('Remise partenaire : tarif catalogue et remise affichés', async () => {
  const k = calculerFacture({ ...d, honorairesCatalogue: 200, honoraires: 180, remisePourcent: 10 });
  assertEqual(k.catalogue, 200); assertEqual(k.honorairesHT, 180);
});
await test('Le PDF est valide et contient honoraires, débours et net à payer', async () => {
  const { pdf } = genererFacture({ dossier: d });
  const t = Buffer.from(pdf).toString('latin1');
  assert(t.startsWith('%PDF-1.4'), 'en-tête PDF');
  for (const mot of ['FACTURE', 'Honoraires', 'D\\351bours', 'NET \\300 PAYER', 'F-2026-001']) assert(t.includes(mot), 'manque ' + mot);
});
await test('Endpoint : réservé à l\'admin, refuse sans n° de facture, sert un PDF sinon', async () => {
  const H = 'https://portail.formalys.test';
  const r0 = await facture(new Request(H + '/api/facture?dossier=recF1'));
  assertEqual(r0.status, 401);
  const rc = await compte(new Request(H + '/api/connexion', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifiant: 'admin', motDePasse: process.env.ADMIN_PASSWORD }) }));
  const cookie = (rc.headers.get('set-cookie') || '').split(';')[0];
  base.Dossiers.push({ id: 'recF1', createdTime: new Date().toISOString(), fields: { 'Référence': 'FC-T', 'Dénomination': 'Soc', 'Statut': 'Formalité validée', 'Honoraires HT': 150, 'Code formalité': '03' } });
  const r1 = await facture(new Request(H + '/api/facture?dossier=recF1', { headers: { Cookie: cookie } }));
  assertEqual(r1.status, 400);
  base.Dossiers[0].fields['N° de facture'] = 'F-1'; base.Dossiers[0].fields['Facturé le'] = '2026-11-24';
  const r2 = await facture(new Request(H + '/api/facture?dossier=recF1', { headers: { Cookie: cookie } }));
  assertEqual(r2.status, 200); assertEqual(r2.headers.get('content-type'), 'application/pdf');
});
await test('Facture réglée : date posée par l\'admin, retirée si décochée', async () => {
  const dossiers = (await import('../netlify/functions/dossiers.js')).default;
  const H = 'https://portail.formalys.test';
  const rc = await compte(new Request(H + '/api/connexion', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifiant: 'admin', motDePasse: process.env.ADMIN_PASSWORD }) }));
  const cookie = (rc.headers.get('set-cookie') || '').split(';')[0];
  const patch = async (corps) => (await (await dossiers(new Request(H + '/api/dossiers?id=recF1', { method: 'PATCH', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify({ action: 'mettre-a-jour', notifier: false, ...corps }) }))).json());
  let r = await patch({ facturePayee: true });
  assert(/^\d{4}-\d{2}-\d{2}$/.test(r.dossier.facturePayeeLe), 'date de paiement posée');
  r = await patch({ facturePayee: false });
  assertEqual(r.dossier.facturePayeeLe, '');
});
resumer();
