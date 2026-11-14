/* Intégration : webhook sortant générique (Zapier, Make, CRM...). Optionnel
 * (rien n'est envoyé sans FORMALYS_WEBHOOK_URL), jamais bloquant, signé en
 * HMAC SHA-256 quand un secret est configuré. */
import { test, assertEqual, assert, resumer } from './helpers.mjs';

const dossier = {
  id: 'recDOS0000000001', reference: 'FC-IMM-2611-ABCD', formalite: 'Immatriculation', codeFormalite: '01',
  denomination: 'Nexity Immobilier', siren: '', statut: 'recu', statutLibelle: 'Dossier reçu',
  clientNom: 'Nexity', honoraires: 450
};

await test('Sans FORMALYS_WEBHOOK_URL, aucun envoi tenté', async () => {
  delete process.env.FORMALYS_WEBHOOK_URL;
  delete process.env.FORMALYS_WEBHOOK_SECRET;
  const webhook = await import('../netlify/functions/lib/webhook.js?t=' + Date.now());
  assertEqual(webhook.webhookConfigure(), false);
  const r = await webhook.notifierWebhook('dossier.cree', dossier);
  assertEqual(r.envoye, false);
});

await test('Configuré : POST envoyé avec la charge attendue, jamais les pièces ni données de tiers', async () => {
  let recu = null;
  const vraiFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => { recu = { url, options }; return new Response('ok', { status: 200 }); };
  try {
    process.env.FORMALYS_WEBHOOK_URL = 'https://hooks.example.test/formalys';
    delete process.env.FORMALYS_WEBHOOK_SECRET;
    const webhook = await import('../netlify/functions/lib/webhook.js?t=' + Date.now());
    const r = await webhook.notifierWebhook('dossier.depose', dossier);
    assertEqual(r.envoye, true);
    assertEqual(recu.url, 'https://hooks.example.test/formalys');
    const charge = JSON.parse(recu.options.body);
    assertEqual(charge.evenement, 'dossier.depose');
    assertEqual(charge.dossier.reference, 'FC-IMM-2611-ABCD');
    assert(!('pieces' in charge.dossier));
    assert(!recu.options.headers['X-Formalys-Signature']);
  } finally { globalThis.fetch = vraiFetch; }
});

await test('Avec un secret, la requête est signée (HMAC SHA-256 hex) et vérifiable', async () => {
  let recu = null;
  const vraiFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => { recu = { url, options }; return new Response('ok', { status: 200 }); };
  try {
    process.env.FORMALYS_WEBHOOK_URL = 'https://hooks.example.test/formalys';
    process.env.FORMALYS_WEBHOOK_SECRET = 'secret-de-test';
    const webhook = await import('../netlify/functions/lib/webhook.js?t=' + Date.now());
    await webhook.notifierWebhook('dossier.statut-modifie', dossier);
    const signature = recu.options.headers['X-Formalys-Signature'];
    assert(/^sha256=[0-9a-f]{64}$/.test(signature));

    // Recalcul indépendant de la signature côté « récepteur » pour vérifier qu'elle correspond.
    const enc = new TextEncoder();
    const cle = await crypto.subtle.importKey('raw', enc.encode('secret-de-test'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const attendu = await crypto.subtle.sign('HMAC', cle, enc.encode(recu.options.body));
    const attenduHex = 'sha256=' + Array.from(new Uint8Array(attendu), (o) => o.toString(16).padStart(2, '0')).join('');
    assertEqual(signature, attenduHex);
  } finally { globalThis.fetch = vraiFetch; delete process.env.FORMALYS_WEBHOOK_SECRET; }
});

await test('Un échec réseau ne lève jamais d’exception', async () => {
  const vraiFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('ECONNREFUSED'); };
  try {
    process.env.FORMALYS_WEBHOOK_URL = 'https://hooks.example.test/formalys';
    const webhook = await import('../netlify/functions/lib/webhook.js?t=' + Date.now());
    const r = await webhook.notifierWebhook('dossier.cree', dossier);
    assertEqual(r.envoye, false);
    assert(r.raison.includes('ECONNREFUSED'));
  } finally { globalThis.fetch = vraiFetch; delete process.env.FORMALYS_WEBHOOK_URL; }
});

await test('Échec ponctuel : nouvelle tentative, puis succès', async () => {
  let appels = 0;
  const vraiFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    appels++;
    if (appels === 1) throw new Error('ETIMEDOUT');
    return new Response('ok', { status: 200 });
  };
  try {
    process.env.FORMALYS_WEBHOOK_URL = 'https://hooks.example.test/formalys';
    const webhook = await import('../netlify/functions/lib/webhook.js?t=' + Date.now());
    const r = await webhook.notifierWebhook('dossier.cree', dossier);
    assertEqual(appels, 2);
    assertEqual(r.envoye, true);
  } finally { globalThis.fetch = vraiFetch; delete process.env.FORMALYS_WEBHOOK_URL; }
});

resumer();
