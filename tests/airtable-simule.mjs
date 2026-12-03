/* Airtable simulé en mémoire (tests et serveur local).
 * Remplace globalThis.fetch : les appels vers api.airtable.com /
 * content.airtable.com sont servis par une petite base en mémoire ; l'annuaire
 * des entreprises est simulé pour quelques SIREN ; tout le reste part sur le
 * vrai réseau.
 *
 * Ne comprend que les formules utilisées par le portail :
 *   {Champ}="valeur"   LOWER({Champ})="valeur"   OR(a, b, …)
 */

const vraiFetch = globalThis.fetch;

export const base = { Clients: [], Utilisateurs: [], Dossiers: [], Prospects: [] };
import { definirMoteurTest, moteurMemoire } from '../netlify/functions/lib/airtable.js';
import { definirStockageTest, magasinMemoire } from '../netlify/functions/lib/stockage.js';
let compteur = 1000;
const nouvelId = () => 'rec' + (compteur++).toString(36).toUpperCase().padStart(14, 'X');
export const ANNUAIRE = {
  '444346795': { nom_complet: 'NEXITY', nature_juridique: '5599', siege: { adresse: '19 RUE DE VIENNE 75008 PARIS' }, etat_administratif: 'A',
    dirigeants: [
      { type_dirigeant: 'personne physique', nom: 'DURAND', prenoms: 'Alexandre Marie', qualite: 'Président du conseil d\'administration' },
      { type_dirigeant: 'personne physique', nom: 'MARTIN', prenoms: 'Claire', qualite: 'Directeur Général' },
      { type_dirigeant: 'personne morale', denomination: 'KPMG AUDIT', qualite: 'Commissaire aux comptes titulaire' }
    ] },
  '552032534': { nom_complet: 'DANONE', siege: { adresse: '17 BOULEVARD HAUSSMANN 75009 PARIS' }, etat_administratif: 'A' },
  '487120339': { nom_complet: 'NEXITY REGIONS', nature_juridique: '5710', dirigeants: [{ type_dirigeant: 'personne morale', denomination: 'NEXITY', qualite: 'Président' }], siege: { adresse: '19 RUE DE VIENNE 75008 PARIS' }, etat_administratif: 'A' },
  '542051180': { nom_complet: 'TOTALENERGIES SE', siege: { adresse: '2 PLACE JEAN MILLIER 92400 COURBEVOIE' }, etat_administratif: 'A' }
};

const rep = (corps, status = 200) => new Response(JSON.stringify(corps), { status, headers: { 'Content-Type': 'application/json' } });

export function installer() {
  definirMoteurTest(moteurMemoire(base));
  definirStockageTest('documents-dossiers', magasinMemoire());
  globalThis.fetch = async (entree, opts = {}) => {
    const url = new URL(typeof entree === 'string' ? entree : entree.url);
    const methode = (opts.method || 'GET').toUpperCase();

    if (url.hostname === 'registre-national-entreprises.inpi.fr') {
      if (url.pathname.endsWith('/sso/login')) return rep({ token: 'jeton-inpi-test' });
      const siren = url.pathname.split('/').pop();
      const capitaux = { '444346795': 280648620, '487120339': 10000 };
      if (!capitaux[siren]) return rep({ error: 'not found' }, 404);
      return rep({ formality: { content: { personneMorale: { identite: { description: { montantCapital: capitaux[siren] } } } } } });
    }
    if (url.hostname === 'recherche-entreprises.api.gouv.fr') {
      const q = url.searchParams.get('q');
      const e = ANNUAIRE[q];
      return rep({ results: e ? [{ siren: q, ...e }] : [] });
    }

    return vraiFetch(entree, opts);
  };
}

export function reinitialiser() {
  base.Clients.length = 0; base.Utilisateurs.length = 0; base.Dossiers.length = 0; base.Prospects.length = 0;
  globalThis.__mailsEnvoyes = [];
}
