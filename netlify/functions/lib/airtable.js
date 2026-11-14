/* Petit client Airtable partagé par toutes les fonctions serveur.
 * Le jeton vit uniquement dans les variables d'environnement Netlify
 * (AIRTABLE_TOKEN) — jamais dans le navigateur.
 *
 * Trois tables dans la base FORMALYS (voir DEPLOIEMENT.md) :
 *   Clients       — les sociétés sous accord-cadre (ex. Nexity)
 *   Utilisateurs  — un compte par salarié (identifiant + mot de passe haché)
 *   Dossiers      — une ligne par formalité déposée
 * Les noms de tables peuvent être remplacés par leurs identifiants (tbl…)
 * via AIRTABLE_TABLE_CLIENTS / _UTILISATEURS / _DOSSIERS.
 */

const API = 'https://api.airtable.com/v0';
const API_CONTENU = 'https://content.airtable.com/v0';

export const TABLES = {
  clients: () => process.env.AIRTABLE_TABLE_CLIENTS || 'Clients',
  utilisateurs: () => process.env.AIRTABLE_TABLE_UTILISATEURS || 'Utilisateurs',
  dossiers: () => process.env.AIRTABLE_TABLE_DOSSIERS || 'Dossiers'
};

/* Base « FORMALYS CONSEIL — Portail client » créée pour ce projet. */
const BASE_PAR_DEFAUT = 'app9efmRuajpMLOAm';
const baseId = () => process.env.AIRTABLE_BASE_ID || BASE_PAR_DEFAUT;

export const airtableConfigure = () => Boolean(process.env.AIRTABLE_TOKEN);

/* Airtable limite chaque base à 5 requêtes/seconde ; au-delà, l'API renvoie
   429 et il faut réessayer après un court délai (recommandation Airtable :
   environ 30 s, mais en pratique une seconde ou deux suffisent largement
   pour ce volume d'usage). Jusqu'à 3 tentatives, avec un petit temps
   d'attente croissant, avant d'abandonner et de remonter l'erreur. */
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const MAX_TENTATIVES_429 = 3;

async function appel(url, options = {}) {
  for (let tentative = 1; ; tentative++) {
    const reponse = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${process.env.AIRTABLE_TOKEN}`,
        'Content-Type': 'application/json',
        ...(options.headers || {})
      }
    });
    if (reponse.status === 429 && tentative < MAX_TENTATIVES_429) {
      await pause(300 * tentative);
      continue;
    }
    const texte = await reponse.text();
    if (!reponse.ok) {
      const erreur = new Error(`Airtable ${reponse.status} : ${texte.slice(0, 400)}`);
      erreur.statut = reponse.status;
      erreur.corps = texte;
      throw erreur;
    }
    return texte ? JSON.parse(texte) : {};
  }
}

const urlTable = (table) => `${API}/${baseId()}/${encodeURIComponent(table)}`;

/* Échappe une valeur pour l'insérer entre guillemets dans une formule Airtable. */
export const formuleTexte = (v) => `"${String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

export async function lister(table, { formule, champs, tri, maxRecords } = {}) {
  let tous = [];
  let offset;
  do {
    const q = new URLSearchParams({ pageSize: '100' });
    if (formule) q.set('filterByFormula', formule);
    (champs || []).forEach((c) => q.append('fields[]', c));
    if (tri) { q.set('sort[0][field]', tri.champ); q.set('sort[0][direction]', tri.sens || 'desc'); }
    if (maxRecords) q.set('maxRecords', String(maxRecords));
    if (offset) q.set('offset', offset);
    const page = await appel(`${urlTable(table)}?${q}`);
    tous = tous.concat(page.records || []);
    offset = page.offset;
    // maxRecords : Airtable borne déjà le nombre total renvoyé, mais peut tout
    // de même fournir un offset de pagination ; on s'arrête nous-mêmes dès que
    // la limite demandée est atteinte pour ne jamais déclencher de page suivante.
    if (maxRecords && tous.length >= maxRecords) break;
  } while (offset);
  return tous;
}

export async function obtenir(table, id) {
  try {
    return await appel(`${urlTable(table)}/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e.statut === 404) return null;
    throw e;
  }
}

/* Si une colonne n'existe pas encore dans Airtable, Airtable refuse TOUT
   l'enregistrement (422 UNKNOWN_FIELD_NAME). Comme dans l'application
   d'origine, on retire le champ fautif et on réessaie : l'enregistrement
   passe, seule la valeur de la colonne manquante est perdue. */
function champInconnu(erreur) {
  try {
    const m = JSON.parse(erreur.corps).error.message.match(/Unknown field name:\s*"([^"]+)"/);
    return m ? m[1] : null;
  } catch (e) { return null; }
}

async function ecrire(table, fields, id) {
  const champs = { ...fields };
  for (let essai = 0; essai < 6; essai++) {
    try {
      const res = await appel(urlTable(table), {
        method: id ? 'PATCH' : 'POST',
        body: JSON.stringify({ records: [id ? { id, fields: champs } : { fields: champs }], typecast: true })
      });
      return res.records[0];
    } catch (e) {
      const inconnu = e.statut === 422 ? champInconnu(e) : null;
      if (inconnu && Object.prototype.hasOwnProperty.call(champs, inconnu)) {
        console.warn(`[airtable] colonne absente ignorée : « ${inconnu} » (table ${table})`);
        delete champs[inconnu];
        continue;
      }
      throw e;
    }
  }
  throw new Error('Trop de colonnes inconnues renvoyées par Airtable.');
}

export const creer = (table, fields) => ecrire(table, fields, null);
export const modifier = (table, id, fields) => ecrire(table, fields, id);

export async function supprimer(table, id) {
  return appel(`${urlTable(table)}/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/* Téléversement direct d'un fichier dans un champ « pièce jointe » d'un
   enregistrement (API Airtable « uploadAttachment », 5 Mo max par fichier).
   Évite d'avoir à héberger les fichiers ailleurs. */
export async function televerser(recordId, champ, { filename, contentType, contentBase64 }) {
  const url = `${API_CONTENU}/${baseId()}/${encodeURIComponent(recordId)}/${encodeURIComponent(champ)}/uploadAttachment`;
  return appel(url, {
    method: 'POST',
    body: JSON.stringify({ contentType, file: contentBase64, filename })
  });
}
