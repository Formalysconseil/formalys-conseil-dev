/* GET /api/siren?numero=123456789 — retrouve une société à partir de son SIREN
 * (annuaire officiel « Recherche d'entreprises », données ouvertes, sans clé).
 * Route publique utilisée par /souscrire.html pour pré-remplir la dénomination
 * et la forme juridique. Le navigateur ne peut pas appeler l'annuaire lui-même
 * (la politique de sécurité du site n'autorise que les appels vers le site),
 * d'où ce relais.
 *
 * Jamais bloquant : si l'annuaire ne répond pas, on renvoie { indisponible: true }
 * et le client saisit les informations à la main.
 */
import { gerer, json, ErreurHttp } from './lib/auth.js';
import { magasin } from './lib/stockage.js';

const ANNUAIRE = 'https://recherche-entreprises.api.gouv.fr/search';

/* Catégorie juridique INSEE (nature_juridique) -> forme proposée par le formulaire. */
export function formeDepuisCode(code) {
  const c = String(code || '');
  if (c === '5710') return 'SAS';
  if (c === '5720') return 'SASU';
  if (c === '5499') return 'SARL';
  if (c === '5498') return 'EURL';
  if (c === '6540') return 'SCI';
  if (c === '5202' || c === '5203') return 'SNC';
  if (/^5[56]\d\d$/.test(c)) return 'SA';   // sociétés anonymes (55xx, 56xx)
  return 'Autre';
}

async function limite(ip) {
  try {
    const m = await magasin('souscription-limite');
    const empreinte = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode('siren-' + ip));
    const cle = 'siren-' + [...new Uint8Array(empreinte)].slice(0, 16).map((o) => o.toString(16).padStart(2, '0')).join('');
    const maintenant = Date.now();
    const etat = (await m.get(cle, { type: 'json' })) || { debut: maintenant, n: 0 };
    if (maintenant - etat.debut > 3600 * 1000) { etat.debut = maintenant; etat.n = 0; }
    if (etat.n >= 60) return false;
    etat.n += 1;
    await m.setJSON(cle, etat);
    return true;
  } catch (e) { return true; }
}

export default gerer(async (request) => {
  if (request.method !== 'GET') throw new ErreurHttp(405, 'methode', 'Méthode non autorisée.');
  const numero = (new URL(request.url).searchParams.get('numero') || '').replace(/\s+/g, '');
  if (!/^\d{9}$/.test(numero)) throw new ErreurHttp(400, 'siren', 'Le SIREN comporte 9 chiffres.');

  const ip = request.headers.get('x-nf-client-connection-ip') || (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'inconnue';
  if (!(await limite(ip))) throw new ErreurHttp(429, 'limite', 'Trop de recherches en peu de temps. Saisissez les informations à la main.');

  let donnees;
  try {
    const rep = await fetch(`${ANNUAIRE}?q=${numero}&page=1&per_page=1`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
    if (!rep.ok) throw new Error('HTTP ' + rep.status);
    donnees = await rep.json();
  } catch (e) {
    console.warn('[siren] annuaire indisponible :', e.message);
    return json({ indisponible: true });
  }
  const s = (donnees.results || []).find((r) => String(r.siren) === numero);
  if (!s) return json({ trouve: false });
  return json({
    trouve: true,
    siren: numero,
    denomination: String(s.nom_raison_sociale || s.nom_complet || '').trim(),
    forme: formeDepuisCode(s.nature_juridique),
    active: s.etat_administratif !== 'C',
    adresse: String((s.siege && s.siege.adresse) || '').trim()
  });
});

export const config = { path: '/api/siren' };
