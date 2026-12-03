/* « Parler à un juriste » : transmet la conversation de l'assistant à l'équipe.
 *
 *   POST /api/assistant-transfert
 *     connecté  : { message?, historique? }
 *     visiteur  : { nom, email, telephone?, message?, historique? }
 *
 * Un e-mail part vers l'adresse interne (FORMALYS_EMAIL_NOTIF) avec la
 * conversation et, pour un client connecté, ses dossiers récents (références
 * et statuts) pour que le juriste réponde sans tout redemander. L'adresse du
 * demandeur est en Reply-To. Limité à quelques envois par jour.
 */
import { createHash } from 'node:crypto';
import { gerer, json, ErreurHttp, lireCorps, emailValide, exigerSession } from './lib/auth.js';
import { envoyerMail, adresseNotificationInterne } from './lib/smtp.js';
import { magasin } from './lib/stockage.js';
import { dossiersVisibles } from './assistant.js';

const PLAFOND_JOUR = 3;
const net = (v, max) => String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').trim().slice(0, max);
const brut = (v, max) => String(v == null ? '' : v).trim().slice(0, max);

export default gerer(async (request, context) => {
  if (request.method !== 'POST') throw new ErreurHttp(405, 'methode', 'Méthode non autorisée.');
  const corps = await lireCorps(request);

  let demandeur, cleQuota, dossiersTexte = '';
  const origine = request.headers.get('origin');
  let u = null;
  try { u = await exigerSession(request); } catch (e) { u = null; }
  if (u) {
    demandeur = { nom: `${u.prenom} ${u.nom}`.trim(), email: u.email || '', societe: u.clientNom || '', connecte: true };
    cleQuota = `transfert:u:${u.id}`;
    const dossiers = await dossiersVisibles(u).catch(() => []);
    dossiersTexte = dossiers.slice(0, 5).map((d) => `- ${d.reference} — ${d.formalite} — ${d.denomination || 'société non précisée'} — ${d.statutLibelle}`).join('\n');
  } else {
    if (origine) {
      let hote = '';
      try { hote = new URL(origine).host; } catch (e) { /* refusée */ }
      if (hote !== new URL(request.url).host) throw new ErreurHttp(403, 'origine', 'Requête refusée.');
    }
    const nom = net(corps.nom, 100);
    const email = net(corps.email, 200);
    if (!nom) throw new ErreurHttp(400, 'nom', 'Indiquez votre nom.');
    if (!emailValide(email)) throw new ErreurHttp(400, 'email', 'Indiquez une adresse e-mail valide pour que nous puissions vous répondre.');
    const ip = request.headers.get('x-nf-client-connection-ip') || (context && context.ip) || 'inconnue';
    demandeur = { nom, email, telephone: net(corps.telephone, 40), connecte: false };
    cleQuota = `transfert:v:${createHash('sha256').update('transfert|' + ip).digest('hex').slice(0, 20)}`;
  }

  const m = await magasin('assistant-quota');
  const cle = `${cleQuota}:${new Date().toISOString().slice(0, 10)}`;
  const n = Number(await m.get(cle, { type: 'text' })) || 0;
  if (n >= PLAFOND_JOUR) throw new ErreurHttp(429, 'plafond', 'Votre demande a déjà été transmise. Un juriste vous répond très vite ; vous pouvez aussi écrire à contact@formalysconseil.fr.');

  const destinataire = adresseNotificationInterne();
  if (!destinataire) throw new ErreurHttp(503, 'indisponible', 'Le transfert est momentanément indisponible. Écrivez-nous à contact@formalysconseil.fr.');

  const message = brut(corps.message, 1500);
  const echanges = (Array.isArray(corps.historique) ? corps.historique : [])
    .filter((x) => x && (x.role === 'user' || x.role === 'assistant') && typeof x.contenu === 'string')
    .slice(-16)
    .map((x) => `${x.role === 'user' ? 'Client' : 'Assistant'} : ${brut(x.contenu, 1500)}`);
  if (!message && !echanges.length) throw new ErreurHttp(400, 'message', 'Décrivez votre question ou échangez d\'abord avec l\'assistant.');

  const texte = [
    demandeur.connecte ? 'Demande de rappel d\'un CLIENT connecté (via l\'assistant)' : 'Demande de contact d\'un VISITEUR (via l\'assistant du site)',
    '',
    `Nom : ${demandeur.nom}`,
    `E-mail : ${demandeur.email || '(non renseigné)'}`,
    demandeur.societe ? `Société : ${demandeur.societe}` : null,
    demandeur.telephone ? `Téléphone : ${demandeur.telephone}` : null,
    '',
    message ? `Question du client :\n${message}\n` : null,
    dossiersTexte ? `Dossiers récents :\n${dossiersTexte}\n` : null,
    echanges.length ? `Conversation avec l'assistant :\n${echanges.join('\n')}` : null
  ].filter((l) => l !== null).join('\n');

  const resultat = await envoyerMail({
    to: destinataire,
    subject: `[Assistant] ${demandeur.connecte ? 'Client' : 'Visiteur'} — ${net(demandeur.nom, 60)}`,
    text: texte,
    replyTo: emailValide(demandeur.email) ? demandeur.email : undefined
  });
  if (!resultat || !resultat.envoye) throw new ErreurHttp(502, 'mail', 'Le transfert a échoué. Écrivez-nous à contact@formalysconseil.fr.');
  await m.set(cle, String(n + 1));
  return json({ ok: true });
});

export const config = { path: '/api/assistant-transfert' };
