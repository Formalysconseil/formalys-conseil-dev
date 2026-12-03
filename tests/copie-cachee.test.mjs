/* Copie cachée de contrôle sur tous les envois automatiques. */
import { test, assertEqual, assert, resumer } from './helpers.mjs';
process.env.MAIL_MODE = 'journal';
delete process.env.FORMALYS_COPIE_CACHEE;
const { envoyerMail, copieCachee, construireMessage } = await import('../netlify/functions/lib/smtp.js');

await test('Chaque mail part avec la copie cachée de contrôle', async () => {
  globalThis.__mailsEnvoyes = [];
  await envoyerMail({ to: 'client@exemple.fr', subject: 'S', text: 't', html: '<p>t</p>' });
  assertEqual(globalThis.__mailsEnvoyes[0].bcc, ['bondotandu.dylan@gmail.com']);
});
await test('Jamais visible dans les en-têtes du message', async () => {
  const brut = construireMessage({ to: 'client@exemple.fr', subject: 'S', text: 't', html: '<p>t</p>', bcc: ['bondotandu.dylan@gmail.com'] });
  assert(!/bondotandu/i.test(String(brut)), 'la copie cachée ne doit pas apparaître dans le message');
});
await test('Pas de doublon si le destinataire est déjà cette adresse', async () => {
  assertEqual(copieCachee({ to: 'bondotandu.dylan@gmail.com' }), []);
});
await test('Désactivable par FORMALYS_COPIE_CACHEE=non, ou remplaçable', async () => {
  process.env.FORMALYS_COPIE_CACHEE = 'non'; assertEqual(copieCachee({ to: 'a@b.fr' }), []);
  process.env.FORMALYS_COPIE_CACHEE = 'controle@formalysconseil.fr'; assertEqual(copieCachee({ to: 'a@b.fr' }), ['controle@formalysconseil.fr']);
  delete process.env.FORMALYS_COPIE_CACHEE;
});
resumer();
