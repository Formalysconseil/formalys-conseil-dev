/* GET /api/journal-acces — consultation du journal des accès et actions
 * sensibles par l'équipe FORMALYS (voir lib/journal.js pour ce qui y est
 * consigné et pourquoi). Réservé au rôle admin, comme les autres routes de
 * back-office. */
import { gerer, json, exigerSession } from './lib/auth.js';
import { lireJournal } from './lib/journal.js';

export default gerer(async (request) => {
  await exigerSession(request, ['admin']);
  const url = new URL(request.url);
  const limite = Math.min(Number(url.searchParams.get('limite')) || 100, 500);
  const entrees = await lireJournal({ limite });
  return json({ entrees });
});

export const config = { path: '/api/journal-acces' };
