/* Moteur de données sur Netlify Blobs (le vrai chemin de production, avec un magasin en mémoire). */
import { test, assertEqual, assert, resumer } from './helpers.mjs';
import { definirStockageTest, magasinMemoire } from '../netlify/functions/lib/stockage.js';
import { lister, obtenir, creer, modifier, supprimer, televerser, formuleTexte, TABLES } from '../netlify/functions/lib/airtable.js';

definirStockageTest('donnees', magasinMemoire());
const docs = magasinMemoire();
definirStockageTest('documents-dossiers', docs);

await test('Créer, relire, filtrer par formule (casse, OR, guillemets), trier, limiter', async () => {
  const a = await creer(TABLES.utilisateurs(), { Identifiant: 'lea.dupont', Email: 'Lea@Example.fr', Actif: true, Vide: '', Faux: false });
  await creer(TABLES.utilisateurs(), { Identifiant: 'bob.martin', Email: 'bob@example.fr' });
  assert(/^rec[a-z0-9]{14}$/.test(a.id), 'identifiant de ligne');
  assertEqual(Object.keys(a.fields).sort(), ['Actif', 'Email', 'Identifiant'], 'valeurs vides non stockées');
  assertEqual((await obtenir(TABLES.utilisateurs(), a.id)).fields.Identifiant, 'lea.dupont');
  assertEqual(await obtenir(TABLES.utilisateurs(), 'recINCONNU'), null);
  assertEqual((await lister(TABLES.utilisateurs(), { formule: `LOWER({Email})=${formuleTexte('lea@example.fr')}` })).length, 1);
  assertEqual((await lister(TABLES.utilisateurs(), { formule: `OR(LOWER({Identifiant})=${formuleTexte('bob.martin')}, LOWER({Email})=${formuleTexte('x')})` })).length, 1);
  assertEqual((await lister(TABLES.utilisateurs(), { formule: 'TRUE()' })).length, 2);
  assertEqual((await lister(TABLES.utilisateurs(), { maxRecords: 1 })).length, 1);
  assertEqual((await lister(TABLES.utilisateurs(), { champs: ['Identifiant'] }))[0].fields.Email, undefined);
  assertEqual((await lister(TABLES.utilisateurs(), { tri: { champ: 'Identifiant', sens: 'asc' } }))[0].fields.Identifiant, 'bob.martin');
  assertEqual((await lister(TABLES.clients())).length, 0, 'tables indépendantes');
});

await test('Modifier fusionne, une valeur vide efface le champ, supprimer retire la ligne', async () => {
  const r = await creer(TABLES.clients(), { Nom: 'Atelier', SIREN: '123456789' });
  const m = await modifier(TABLES.clients(), r.id, { Nom: 'Atelier 2', SIREN: '' });
  assertEqual(m.fields, { Nom: 'Atelier 2' });
  assertEqual(await supprimer(TABLES.clients(), r.id), { id: r.id, deleted: true });
  assertEqual(await obtenir(TABLES.clients(), r.id), null);
  let erreur = null; try { await modifier(TABLES.clients(), r.id, { Nom: 'x' }); } catch (e) { erreur = e; }
  assertEqual(erreur && erreur.statut, 404);
});

await test('Pièce jointe : binaire sur Blobs, métadonnées dans la ligne, lien de téléchargement protégé', async () => {
  const d = await creer(TABLES.dossiers(), { Référence: 'FC-1' });
  const res = await televerser(d.id, 'Documents finaux', { filename: '[Kbis] kbis.pdf', contentType: 'application/pdf', contentBase64: Buffer.from('%PDF-contenu').toString('base64') });
  const pj = res.fields['Documents finaux'][0];
  assertEqual(pj.size, 12); assert(pj.url.startsWith('/api/fichier?dossier=' + d.id + '&doc=att'));
  assertEqual((await obtenir(TABLES.dossiers(), d.id)).fields['Documents finaux'].length, 1);
  assertEqual(Buffer.from(await docs.get(`${d.id}/${pj.id}`)).toString(), '%PDF-contenu');
});

resumer();
