/* Base de données du portail (comptes, sociétés, dossiers, prospects).
 *
 * Historique : les données vivaient dans Airtable. Le quota d'appels mensuel
 * du plan gratuit étant vite atteint, elles sont désormais rangées sur
 * Netlify Blobs (inclus dans l'abonnement Netlify, aucune clé à gérer).
 * Le NOM du module et son interface (lister, obtenir, creer, modifier,
 * supprimer, televerser, formuleTexte) sont conservés tels quels : les
 * fonctions du portail n'ont donc pas changé, et les « formules » de filtre
 * gardent la syntaxe Airtable (sous-ensemble utilisé : voir evaluer()).
 *
 * Stockage : un blob JSON par enregistrement, clé « <table>/<id> » dans le
 * magasin « donnees ». Un blob par ligne évite que deux écritures simultanées
 * sur des lignes différentes s'écrasent. Volume visé : quelques centaines de
 * lignes par table ; au-delà, passer à une vraie base SQL.
 * Pièces jointes de dossier (« Documents finaux ») : binaire dans le magasin
 * « documents-dossiers », métadonnées dans le champ de l'enregistrement.
 */

import { magasin } from './stockage.js';

export const TABLES = {
  clients: () => 'Clients',
  utilisateurs: () => 'Utilisateurs',
  dossiers: () => 'Dossiers',
  /* Demandes de démonstration / contact et souscriptions en ligne. */
  prospects: () => 'Prospects'
};

/* Le stockage est inclus dans Netlify : toujours « configuré ». */
export const airtableConfigure = () => true;

/* ── Formules de filtre (sous-ensemble Airtable) ────────────────────────
     TRUE()   {Champ}="valeur"   LOWER({Champ})="valeur"   OR(a, b, …) */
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

export function evaluer(formule, fields) {
  const f = String(formule).trim();
  if (f === 'TRUE()') return true;
  if (/^OR\(/.test(f)) return decouperArgs(f.slice(3, -1)).some((a) => evaluer(a, fields));
  let m = f.match(/^LOWER\(\{([^}]+)\}\)\s*=\s*"((?:[^"\\]|\\.)*)"$/);
  if (m) return String(fields[m[1]] || '').toLowerCase() === m[2].replace(/\\(.)/g, '$1');
  m = f.match(/^\{([^}]+)\}\s*=\s*"((?:[^"\\]|\\.)*)"$/);
  if (m) return String(fields[m[1]] == null ? '' : fields[m[1]]) === m[2].replace(/\\(.)/g, '$1');
  throw new Error('Formule de filtre non prise en charge : ' + f);
}

/* Échappe une valeur pour l'insérer entre guillemets dans une formule. */
export const formuleTexte = (v) => `"${String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/* ── Moteurs de stockage (Blobs en production, mémoire en test) ───────── */
let moteurTest = null;
export const definirMoteurTest = (m) => { moteurTest = m; };

export function moteurMemoire(base) {
  const lignes = (t) => (base[t] || (base[t] = []));
  return {
    async tous(t) { return lignes(t); },
    async un(t, id) { return lignes(t).find((r) => r.id === id) || null; },
    async poser(t, rec) {
      const l = lignes(t); const i = l.findIndex((r) => r.id === rec.id);
      if (i === -1) l.push(rec); else l[i] = rec;
    },
    async retirer(t, id) { const l = lignes(t); const i = l.findIndex((r) => r.id === id); if (i === -1) return false; l.splice(i, 1); return true; }
  };
}

const cle = (t, id) => `${t}/${id}`;
const moteurBlobs = {
  async tous(t) {
    const m = await magasin('donnees');
    const { blobs } = await m.list({ prefix: `${t}/` });
    const recs = [];
    for (let i = 0; i < blobs.length; i += 25) {
      const lot = await Promise.all(blobs.slice(i, i + 25).map((b) => m.get(b.key, { type: 'json' })));
      recs.push(...lot.filter(Boolean));
    }
    return recs;
  },
  async un(t, id) { return (await (await magasin('donnees')).get(cle(t, id), { type: 'json' })) || null; },
  async poser(t, rec) { await (await magasin('donnees')).setJSON(cle(t, rec.id), rec); },
  async retirer(t, id) {
    const m = await magasin('donnees');
    if (!(await m.get(cle(t, id), { type: 'json' }))) return false;
    await m.delete(cle(t, id)); return true;
  }
};
const moteur = () => moteurTest || moteurBlobs;
const copie = (o) => JSON.parse(JSON.stringify(o));

const nouvelId = () => 'rec' + Array.from(globalThis.crypto.getRandomValues(new Uint8Array(14)), (o) => 'abcdefghijklmnopqrstuvwxyz0123456789'[o % 36]).join('');

/* Comme Airtable : une valeur vide (null, '', false) n'est pas stockée. */
const vide = (v) => v === null || v === undefined || v === '' || v === false;

export async function lister(table, { formule, champs, tri, maxRecords } = {}) {
  let liste = (await moteur().tous(table)).filter((r) => !formule || evaluer(formule, r.fields));
  if (tri) {
    const sens = (tri.sens || 'desc') === 'asc' ? 1 : -1;
    liste = liste.slice().sort((a, b) => sens * String(a.fields[tri.champ] || '').localeCompare(String(b.fields[tri.champ] || '')));
  }
  if (maxRecords) liste = liste.slice(0, maxRecords);
  return liste.map((r) => {
    const c = copie(r);
    if (champs && champs.length) c.fields = Object.fromEntries(Object.entries(c.fields).filter(([k]) => champs.includes(k)));
    return c;
  });
}

export async function obtenir(table, id) {
  const r = await moteur().un(table, id);
  return r ? copie(r) : null;
}

async function ecrire(table, id, fields) {
  let rec;
  if (id) {
    const existant = await moteur().un(table, id);
    if (!existant) { const e = new Error(`Enregistrement introuvable : ${table}/${id}`); e.statut = 404; throw e; }
    rec = copie(existant);
    for (const [k, v] of Object.entries(fields)) { if (vide(v)) delete rec.fields[k]; else rec.fields[k] = v; }
  } else {
    rec = { id: nouvelId(), createdTime: new Date().toISOString(), fields: {} };
    for (const [k, v] of Object.entries(fields)) if (!vide(v)) rec.fields[k] = v;
  }
  await moteur().poser(table, rec);
  return copie(rec);
}

export const creer = (table, fields) => ecrire(table, null, fields);
export const modifier = (table, id, fields) => ecrire(table, id, fields);

export async function supprimer(table, id) {
  if (!(await moteur().retirer(table, id))) { const e = new Error('Enregistrement introuvable'); e.statut = 404; throw e; }
  return { id, deleted: true };
}

/* Pièce jointe d'un enregistrement (5 Mo max par fichier en pratique) :
   binaire sur Blobs, métadonnées dans le champ. Téléchargement via
   /api/fichier (droits revérifiés). */
export const MAGASIN_DOCUMENTS = 'documents-dossiers';
export async function televerser(recordId, champ, { filename, contentType, contentBase64 }, table = TABLES.dossiers()) {
  const rec = await moteur().un(table, recordId);
  if (!rec) { const e = new Error('Enregistrement introuvable'); e.statut = 404; throw e; }
  const octets = Buffer.from(String(contentBase64 || ''), 'base64');
  const id = 'att' + Array.from(globalThis.crypto.getRandomValues(new Uint8Array(10)), (o) => 'abcdefghijklmnopqrstuvwxyz0123456789'[o % 36]).join('');
  await (await magasin(MAGASIN_DOCUMENTS)).set(`${recordId}/${id}`, octets);
  const maj = copie(rec);
  maj.fields[champ] = (maj.fields[champ] || []).concat([{
    id, filename, type: contentType, size: octets.length,
    url: `/api/fichier?dossier=${encodeURIComponent(recordId)}&doc=${encodeURIComponent(id)}`
  }]);
  await moteur().poser(table, maj);
  return { id: recordId, fields: { [champ]: maj.fields[champ] } };
}
