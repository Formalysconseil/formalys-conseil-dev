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

export const base = { Clients: [], Utilisateurs: [], Dossiers: [] };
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

function decouperArgs(s) {
  const args = []; let prof = 0; let cour = ''; let guill = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"' && s[i - 1] !== '\\') guill = !guill;
    if (!guill && c === '(') prof++;
    if (!guill && c === ')') prof--;
    if (!guill && c === ',' && prof === 0) { args.push(cour.trim()); cour = ''; continue; }
    cour += c;
  }
  if (cour.trim()) args.push(cour.trim());
  return args;
}

function evaluer(formule, fields) {
  const f = formule.trim();
  if (/^OR\(/.test(f)) return decouperArgs(f.slice(3, -1)).some((a) => evaluer(a, fields));
  let m = f.match(/^LOWER\(\{([^}]+)\}\)\s*=\s*"((?:[^"\\]|\\.)*)"$/);
  if (m) return String(fields[m[1]] || '').toLowerCase() === m[2].replace(/\\(.)/g, '$1');
  m = f.match(/^\{([^}]+)\}\s*=\s*"((?:[^"\\]|\\.)*)"$/);
  if (m) return String(fields[m[1]] == null ? '' : fields[m[1]]) === m[2].replace(/\\(.)/g, '$1');
  throw new Error('Formule non simulée : ' + f);
}

const rep = (corps, status = 200) => new Response(JSON.stringify(corps), { status, headers: { 'Content-Type': 'application/json' } });

export function installer({ colonnesInconnues = [] } = {}) {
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

    if (url.hostname === 'content.airtable.com') {
      // /v0/{base}/{recordId}/{champ}/uploadAttachment
      const [, , , recId, champBrut] = url.pathname.split('/').map(decodeURIComponent);
      const champ = { fldHZyCO3bVsb8iFX: 'Pièces client', fld94y5jAu2qelduG: 'Documents finaux' }[champBrut] || champBrut;
      const rec = base.Dossiers.find((r) => r.id === recId);
      if (!rec) return rep({ error: 'NOT_FOUND' }, 404);
      const corps = JSON.parse(opts.body);
      const taille = Math.floor(corps.file.length * 3 / 4);
      rec.fields[champ] = (rec.fields[champ] || []).concat([{
        id: 'att' + (compteur++), filename: corps.filename, type: corps.contentType, size: taille,
        url: `data:${corps.contentType};base64,${corps.file}`
      }]);
      return rep({ id: recId, fields: { [champ]: rec.fields[champ] } });
    }

    if (url.hostname !== 'api.airtable.com') return vraiFetch(entree, opts);

    const morceaux = url.pathname.split('/').map(decodeURIComponent); // ['', 'v0', base, table, id?]
    const table = morceaux[3];
    const id = morceaux[4];
    if (!base[table]) return rep({ error: { type: 'TABLE_NOT_FOUND' } }, 404);
    const recs = base[table];

    if (methode === 'GET' && id) {
      const r = recs.find((x) => x.id === id);
      return r ? rep(r) : rep({ error: 'NOT_FOUND' }, 404);
    }
    if (methode === 'GET') {
      const formule = url.searchParams.get('filterByFormula');
      const maxRecords = Number(url.searchParams.get('maxRecords')) || 0;
      let liste = formule ? recs.filter((r) => evaluer(formule, r.fields)) : recs;
      if (maxRecords) liste = liste.slice(0, maxRecords);
      return rep({ records: JSON.parse(JSON.stringify(liste)) });
    }
    if (methode === 'DELETE') {
      const i = recs.findIndex((x) => x.id === id);
      if (i === -1) return rep({ error: 'NOT_FOUND' }, 404);
      recs.splice(i, 1);
      return rep({ id, deleted: true });
    }
    if (methode === 'POST' || methode === 'PATCH') {
      const { records } = JSON.parse(opts.body);
      const champs = records[0].fields;
      const inconnu = Object.keys(champs).find((c) => colonnesInconnues.includes(c));
      if (inconnu) return rep({ error: { type: 'UNKNOWN_FIELD_NAME', message: `Unknown field name: "${inconnu}"` } }, 422);
      const propres = {};
      for (const [k, v] of Object.entries(champs)) if (v !== null && v !== '' && v !== false) propres[k] = v; else if (methode === 'PATCH') propres[k] = undefined;
      let r;
      if (methode === 'POST') {
        r = { id: nouvelId(), createdTime: new Date().toISOString(), fields: propres };
        recs.push(r);
      } else {
        r = recs.find((x) => x.id === records[0].id);
        if (!r) return rep({ error: 'NOT_FOUND' }, 404);
        for (const [k, v] of Object.entries(propres)) { if (v === undefined) delete r.fields[k]; else r.fields[k] = v; }
      }
      return rep({ records: [JSON.parse(JSON.stringify(r))] });
    }
    return rep({ error: 'METHOD' }, 405);
  };
}

export function reinitialiser() {
  base.Clients.length = 0; base.Utilisateurs.length = 0; base.Dossiers.length = 0;
  globalThis.__mailsEnvoyes = [];
}
