/* Paiement en ligne (Stripe Checkout) — tout est simulé : AUCUN paiement réel, aucun appel réseau.
 * Couvre : prix recalculé serveur, prix falsifié, promo, signature des webhooks, doublons,
 * montant incohérent, refus/expiration, remboursements, panne puis reprise, facture avec acomptes. */
import { test, assertEqual, assert, resumer } from './helpers.mjs';
import { installer, base } from './airtable-simule.mjs';
process.env.SESSION_SECRET = 'secret-de-test-suffisamment-long-0123456789';
process.env.MAIL_MODE = 'journal'; process.env.FORMALYS_EMAIL_NOTIF = 'equipe@formalys.test';
process.env.SITE_URL = 'https://portail.formalys.test';
process.env.STRIPE_SECRET_KEY = 'sk_test_simule'; process.env.STRIPE_WEBHOOK_SECRET = 'whsec_simule';
process.env.FORMALYS_PROVISION = 'oui';
installer();
const { magasinMemoire, definirStockageTest } = await import('../netlify/functions/lib/stockage.js');
for (const n of ['souscription-limite', 'souscription-preuves', 'stripe-evenements', 'promos', 'tarifs']) definirStockageTest(n, magasinMemoire());
const { definirMoteurTest, moteurMemoire } = await import('../netlify/functions/lib/airtable.js');
const { magasin } = await import('../netlify/functions/lib/stockage.js');

// Faux Stripe : enregistre les sessions demandées, renvoie une URL de paiement.
const reseau = globalThis.fetch; const sessions = [];
globalThis.fetch = async (entree, opts = {}) => {
  const url = String(typeof entree === 'string' ? entree : entree.url);
  if (url.startsWith('https://api.stripe.com/v1/checkout/sessions') && opts.method === 'POST') {
    const p = new URLSearchParams(opts.body); sessions.push(p);
    return new Response(JSON.stringify({ id: 'cs_test_' + sessions.length, url: 'https://checkout.stripe.com/c/pay/cs_test_' + sessions.length }), { status: 200 });
  }
  return reseau(entree, opts);
};

const { calculerCommande } = await import('../netlify/functions/lib/commande.js');
const { verifierWebhook, signerPourTest, encoderForm } = await import('../netlify/functions/lib/stripe.js');
const souscription = (await import('../netlify/functions/souscription.js')).default;
const paiement = (await import('../netlify/functions/paiement.js')).default;
const webhook = (await import('../netlify/functions/stripe-webhook.js')).default;
const { calculerFacture } = await import('../netlify/functions/lib/facture.js');

const valide = (extra = {}) => ({ formalite: '03b', prenom: 'Léa', nom: 'Dupont', email: 'lea@example.fr', societe: 'Atelier Test', forme: 'SAS', siren: '123456789', qualite: 'dirigeant', cgu: true, pro: true, ...extra });
let ip = 10;
const demande = (corps) => souscription(new Request('http://localhost/api/souscription', { method: 'POST', headers: { 'x-nf-client-connection-ip': '198.51.100.' + (ip++) }, body: JSON.stringify(corps) }));
const reset = () => { for (const t of Object.keys(base)) base[t].length = 0; sessions.length = 0; globalThis.__mailsEnvoyes = []; };
const frais = (p) => base.Prospects.find((x) => x.id === p.id);   // le simulateur remplace les objets : on relit
const envoyerWebhook = async (evt, { secret = 'whsec_simule', t } = {}) => {
  const brut = JSON.stringify(evt);
  return webhook(new Request('http://localhost/api/stripe-webhook', { method: 'POST', headers: { 'stripe-signature': await signerPourTest(brut, secret, t) }, body: brut }));
};
const evenementPaye = (prospect, extra = {}, id = 'evt_1') => {
  const c = JSON.parse(prospect.fields['Commande (JSON)']);
  return { id, type: 'checkout.session.completed', data: { object: { id: 'cs_test_1', payment_status: 'paid', amount_total: c.total, currency: 'eur', payment_intent: 'pi_test_1', client_reference_id: prospect.fields['Référence'], metadata: { reference: prospect.fields['Référence'] }, ...extra } } };
};
async function commander(extra) {
  const r = await demande(valide(extra)); const corps = await r.json();
  return { r, corps, prospect: base.Prospects[base.Prospects.length - 1] };
}

await test('Commande : calcul en centimes entiers (honoraires + TVA + provision)', async () => {
  const c = await calculerCommande({ code: '03b' });
  assertEqual(c.honorairesHT, 13000); assertEqual(c.tva, 2600); assertEqual(c.provision, 35000);
  assertEqual(c.total, 13000 + 2600 + c.provision);
  for (const k of ['honorairesHT', 'tva', 'provision', 'total']) assert(Number.isInteger(c[k]), k + ' doit être entier');
});
await test('Formalité sur devis ou inconnue : refusée', async () => {
  let m = ''; try { await calculerCommande({ code: 'AUTRE' }); } catch (e) { m = e.message; }
  assert(m, 'AUTRE doit être refusée');
  m = ''; try { await calculerCommande({ code: 'ZZ' }); } catch (e) { m = e.message; }
  assert(m.includes('inconnue'));
});
await test('Tarif modifiable sans toucher au code (surcharge) et désactivation', async () => {
  const m = await magasin('tarifs');
  await m.setJSON('surcharges', { '03b': { honoraires: 99.5 } });
  assertEqual((await calculerCommande({ code: '03b' })).honorairesHT, 9950);
  await m.setJSON('surcharges', { '03b': { actif: false } });
  let refus = false; try { await calculerCommande({ code: '03b' }); } catch (e) { refus = true; }
  assert(refus, 'formalité désactivée');
  await m.setJSON('surcharges', {});
});
await test('Codes promo : pourcentage, montant, expiré, plafonné, inconnu', async () => {
  const p = await magasin('promos');
  await p.setJSON('BIENVENUE10', { type: 'pourcent', valeur: 10 });
  await p.setJSON('MOINS20', { type: 'montant', valeur: 20 });
  await p.setJSON('VIEUX', { type: 'pourcent', valeur: 10, fin: '2020-01-01' });
  await p.setJSON('UNSEUL', { type: 'pourcent', valeur: 10, maxUtilisations: 1, utilisations: 1 });
  assertEqual((await calculerCommande({ code: '03b', promoCode: 'bienvenue10' })).honorairesHT, 11700);
  assertEqual((await calculerCommande({ code: '03b', promoCode: 'MOINS20' })).honorairesHT, 11000);
  for (const code of ['VIEUX', 'UNSEUL', 'INCONNU']) {
    let refus = false; try { await calculerCommande({ code: '03b', promoCode: code }); } catch (e) { refus = !!e.promo; }
    assert(refus, code + ' doit être refusé');
  }
});
await test('Signature du webhook : valide, falsifiée, trop ancienne, secret absent', async () => {
  const brut = '{"id":"evt_x","type":"ping"}';
  assertEqual((await verifierWebhook(brut, await signerPourTest(brut, 'whsec_simule'), 'whsec_simule')).id, 'evt_x');
  for (const [nom, entete, secret] of [['corps falsifié', await signerPourTest('{"id":"autre"}', 'whsec_simule'), 'whsec_simule'], ['mauvais secret', await signerPourTest(brut, 'autre'), 'whsec_simule'], ['rejeu ancien', await signerPourTest(brut, 'whsec_simule', 1000), 'whsec_simule'], ['sans signature', '', 'whsec_simule'], ['sans secret', await signerPourTest(brut, 'whsec_simule'), '']]) {
    let refus = false; try { await verifierWebhook(brut, entete, secret); } catch (e) { refus = true; }
    assert(refus, nom + ' doit être refusé');
  }
  assertEqual(encoderForm({ a: { b: [1, { c: 2 }] } }).map((p) => p.join('=')), ['a[b][0]=1', 'a[b][1][c]=2']);
});

reset();
let ctx;
await test('Souscription avec Stripe : montant calculé par le serveur, prix du navigateur ignoré', async () => {
  ctx = await commander({ prix: 1, total: 1, honoraires: 1, montant: 1 });
  assertEqual(ctx.r.status, 200);
  assert(ctx.corps.paiement && ctx.corps.paiement.includes('/api/paiement?jeton='), 'lien de paiement renvoyé');
  const c = JSON.parse(ctx.prospect.fields['Commande (JSON)']);
  assertEqual(c.total, 13000 + 2600 + 35000);
  assertEqual(ctx.prospect.fields['Montant total (centimes)'], c.total);
  assertEqual(ctx.prospect.fields['Statut paiement'], 'À payer');
  const mail = globalThis.__mailsEnvoyes.find((m) => m.to === 'lea@example.fr');
  assert(mail.html.includes('Régler ma commande') && mail.text.includes('/api/paiement?jeton='), 'bouton de paiement dans le mail');
});
await test('Souscription avec code promo invalide : refusée (400), rien d\'enregistré', async () => {
  const avant = base.Prospects.length;
  const r = await demande(valide({ email: 'autre@example.fr', promo: 'FAUX' }));
  assertEqual(r.status, 400); assertEqual(base.Prospects.length, avant);
});
await test('Lien de paiement : session Stripe aux montants serveur, redirection vers Stripe', async () => {
  const r = await paiement(new Request(ctx.corps.paiement));
  assertEqual(r.status, 303);
  assert(r.headers.get('location').startsWith('https://checkout.stripe.com/'));
  const s = sessions[0], c = JSON.parse(ctx.prospect.fields['Commande (JSON)']);
  const somme = [0, 1, 2].reduce((t, i) => t + Number(s.get(`line_items[${i}][price_data][unit_amount]`) || 0), 0);
  assertEqual(somme, c.total, 'les lignes Stripe totalisent la commande');
  assertEqual(s.get('metadata[reference]'), ctx.prospect.fields['Référence']);
  assertEqual(s.get('client_reference_id'), ctx.prospect.fields['Référence']);
  assertEqual(frais(ctx.prospect).fields['Session Stripe'], 'cs_test_1');
});
await test('Lien falsifié ou commande modifiée à la main : aucune session Stripe', async () => {
  const n = sessions.length;
  let r = await paiement(new Request(ctx.corps.paiement.slice(0, -4) + 'abcd'));
  assertEqual(r.status, 303); assert(r.headers.get('location').includes('erreur=lien'));
  const f = frais(ctx.prospect).fields, ancien = f['Montant total (centimes)'];
  f['Montant total (centimes)'] = 100;                        // altération du montant stocké
  r = await paiement(new Request(ctx.corps.paiement));
  assert(r.headers.get('location').includes('erreur=commande'));
  f['Montant total (centimes)'] = ancien;
  assertEqual(sessions.length, n, 'aucune session créée');
});
await test('Webhook sans signature valide : refusé, rien n\'est modifié', async () => {
  const evt = evenementPaye(ctx.prospect);
  let r = await envoyerWebhook(evt, { secret: 'whsec_pirate' });
  assertEqual(r.status, 400);
  r = await webhook(new Request('http://localhost/api/stripe-webhook', { method: 'POST', body: JSON.stringify(evt) }));
  assertEqual(r.status, 400);
  assertEqual(frais(ctx.prospect).fields['Statut paiement'], 'En attente de paiement'); assertEqual(base.Dossiers.length, 0);
});
await test('Retour de Stripe sans webhook : jamais une preuve de paiement', async () => {
  const r = await (await paiement(new Request('http://localhost/api/paiement?statut=1&ref=' + ctx.prospect.fields['Référence']))).json();
  assertEqual(r.statut, 'En attente de paiement'); assertEqual(base.Dossiers.length, 0);
});
await test('Montant incohérent : aucune activation, alerte équipe', async () => {
  globalThis.__mailsEnvoyes = [];
  const evt = evenementPaye(ctx.prospect, { amount_total: 100 }, 'evt_fraude');
  const r = await envoyerWebhook(evt);
  assertEqual(r.status, 200);
  assertEqual(frais(ctx.prospect).fields['Statut paiement'], 'Montant à vérifier'); assertEqual(base.Dossiers.length, 0);
  assert(globalThis.__mailsEnvoyes.some((m) => m.to === 'equipe@formalys.test' && m.subject.includes('Montant incohérent')));
  frais(ctx.prospect).fields['Statut paiement'] = 'En attente de paiement';
});
await test('Paiement confirmé : commande payée, dossier créé et rattaché, provision reçue, mails', async () => {
  globalThis.__mailsEnvoyes = [];
  const r = await envoyerWebhook(evenementPaye(ctx.prospect));
  assertEqual(r.status, 200);
  const f = frais(ctx.prospect).fields;
  assertEqual(f['Statut paiement'], 'Payé'); assertEqual(f['Montant payé (centimes)'], 50600);
  assertEqual(base.Dossiers.length, 1);
  const d = base.Dossiers[0].fields;
  assertEqual(d['Code formalité'], '03b'); assertEqual(d['Provision payée'], 350); assert(d['Provision reçue le']);
  assertEqual(d['Acompte honoraires TTC'], 156); assertEqual(d['Dénomination'], 'Atelier Test');
  const u = base.Utilisateurs.find((x) => x.fields.Email === 'lea@example.fr');
  assertEqual(d['Client ID'], u.fields['Client ID'], 'rattaché au compte du client');
  assertEqual(f['Dossier ID'], base.Dossiers[0].id);
  assert(globalThis.__mailsEnvoyes.some((m) => m.to === 'lea@example.fr' && m.subject.startsWith('Paiement reçu')), 'mail client');
  assert(globalThis.__mailsEnvoyes.some((m) => m.to === 'equipe@formalys.test' && m.subject.includes('Paiement reçu')), 'mail équipe');
});
await test('Même événement reçu deux fois : un seul dossier, un seul mail', async () => {
  globalThis.__mailsEnvoyes = [];
  const r = await envoyerWebhook(evenementPaye(ctx.prospect));
  assertEqual((await r.json()).doublon, true); assertEqual(base.Dossiers.length, 1);
  assertEqual(globalThis.__mailsEnvoyes.length, 0);
});
await test('Autre événement Stripe pour la même commande : toujours un seul dossier', async () => {
  const r = await envoyerWebhook(evenementPaye(ctx.prospect, {}, 'evt_async'));
  assertEqual(r.status, 200); assertEqual(base.Dossiers.length, 1);
});
await test('Facture finale : honoraires payés et provision déduits, frais réels refacturés', async () => {
  const { versDossier } = await import('../netlify/functions/lib/modele-dossier.js');
  const rec = base.Dossiers[0]; rec.fields['Frais de greffe'] = 100; rec.fields["Frais d'annonce légale"] = 200;
  const k = calculerFacture(versDossier(rec));
  assertEqual(k.honorairesTTC, 156); assertEqual(k.totalDebours, 300); assertEqual(k.totalTTC, 456);
  assertEqual(k.acompte, 156); assertEqual(k.provision, 350); assertEqual(k.net, -50, 'excédent de provision à restituer');
});
await test('Expiration, échec et remboursements', async () => {
  reset();
  const a = (await commander({ email: 'b@example.fr' })).prospect;
  await paiement(new Request((await (await demande(valide({ email: 'c@example.fr' }))).json()).paiement));
  const expire = { id: 'evt_exp', type: 'checkout.session.expired', data: { object: { id: 'cs_x', metadata: { reference: a.fields['Référence'] } } } };
  await envoyerWebhook(expire);
  assertEqual(frais(a).fields['Statut paiement'], 'Expiré'); assertEqual(base.Dossiers.length, 0);
  await envoyerWebhook(evenementPaye(a, {}, 'evt_ok'));
  assertEqual(frais(a).fields['Statut paiement'], 'Payé');
  await envoyerWebhook({ id: 'evt_exp2', type: 'checkout.session.expired', data: { object: { id: 'cs_x', metadata: { reference: a.fields['Référence'] } } } });
  assertEqual(frais(a).fields['Statut paiement'], 'Payé', 'un paiement confirmé ne repasse jamais en « Expiré »');
  globalThis.__mailsEnvoyes = [];
  await envoyerWebhook({ id: 'evt_r1', type: 'charge.refunded', data: { object: { id: 'ch_1', payment_intent: 'pi_test_1', amount_refunded: 5000 } } });
  assertEqual(frais(a).fields['Statut paiement'], 'Partiellement remboursé'); assertEqual(frais(a).fields['Remboursé (centimes)'], 5000);
  await envoyerWebhook({ id: 'evt_r2', type: 'charge.refunded', data: { object: { id: 'ch_1', payment_intent: 'pi_test_1', amount_refunded: frais(a).fields['Montant payé (centimes)'] } } });
  assertEqual(frais(a).fields['Statut paiement'], 'Remboursé');
  assert(globalThis.__mailsEnvoyes.some((m) => m.subject.includes('Remboursement total')), 'alerte équipe');
});
await test('Panne temporaire puis reprise : Stripe retente, le dossier est créé une seule fois', async () => {
  reset();
  const p = (await commander({ email: 'd@example.fr' })).prospect;
  const bon = moteurMemoire(base);
  definirMoteurTest(new Proxy(bon, { get: (t, k) => (typeof t[k] === 'function' ? async () => { throw new Error('base indisponible'); } : t[k]) }));
  const evt = evenementPaye(p, {}, 'evt_panne');
  assertEqual((await envoyerWebhook(evt)).status, 500, 'erreur renvoyée pour que Stripe retente');
  definirMoteurTest(bon);
  assertEqual(base.Dossiers.length, 0);
  assertEqual((await envoyerWebhook(evt)).status, 200);
  assertEqual(base.Dossiers.length, 1); assertEqual(frais(p).fields['Statut paiement'], 'Payé');
});
await test('Sans clé Stripe : le parcours par virement fonctionne à l\'identique', async () => {
  reset(); const cle = process.env.STRIPE_SECRET_KEY; delete process.env.STRIPE_SECRET_KEY;
  const r = await demande(valide({ email: 'e@example.fr' })); const corps = await r.json();
  process.env.STRIPE_SECRET_KEY = cle;
  assertEqual(r.status, 200); assert(!corps.paiement, 'pas de lien de paiement'); assert(!base.Prospects[0].fields['Commande (JSON)']);
  assertEqual(base.Prospects[0].fields['Honoraires HT'], 130);
});
resumer();
