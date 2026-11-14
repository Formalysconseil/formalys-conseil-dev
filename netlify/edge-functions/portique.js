/* Portique des pages (edge, Deno).
 *
 * Toute page exige une session valide (cookie signé par SESSION_SECRET),
 * sinon redirection vers /connexion.html — à l'exception des pages
 * publiques (connexion, mentions légales, CGU, confidentialité, aide) qui
 * doivent rester consultables sans compte, notamment depuis les liens du
 * pied de page de connexion.html. Le back-office (admin.html) exige en
 * plus le rôle « admin ».
 *
 * Les fonctions /api/* ne passent pas par ici : chacune vérifie elle-même la
 * session ET l'état du compte dans Airtable (compte désactivé, mot de passe
 * changé…). Ce portique ne fait qu'empêcher l'affichage des pages vides à un
 * visiteur non connecté — aucune donnée n'est servie sans passer par l'API.
 */
import { lireJeton, lireCookie } from '../lib/session.js';

const PUBLIC = [/^\/connexion(\.html)?$/, /^\/mentions-legales(\.html)?$/, /^\/cgu(\.html)?$/, /^\/confidentialite(\.html)?$/, /^\/aide(\.html)?$/, /^\/assets\//, /^\/api\//, /^\/favicon/, /^\/robots\.txt$/];

export default async (request, context) => {
  const url = new URL(request.url);
  if (PUBLIC.some((re) => re.test(url.pathname))) return context.next();

  const secret = (globalThis.Deno ? Deno.env.get('SESSION_SECRET') : process.env.SESSION_SECRET) || '';
  // Sans secret configuré, on laisse s'afficher les pages : l'API, elle,
  // refuse tout et la page affiche le message de configuration manquante.
  if (!secret) return context.next();

  const session = await lireJeton(lireCookie(request), secret);
  if (!session || session.t) {
    const suite = url.pathname + url.search;
    return Response.redirect(new URL('/connexion.html?suite=' + encodeURIComponent(suite), url), 302);
  }
  if (/^\/admin(\.html)?$/.test(url.pathname) && session.r !== 'admin') {
    return Response.redirect(new URL('/', url), 302);
  }
  return context.next();
};

export const config = { path: '/*' };
