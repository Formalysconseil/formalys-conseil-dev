/* Stockage des pièces client sur Netlify Blobs (jusqu'à 20 Mo par fichier).
 *
 * Une requête Netlify est limitée à 6 Mo : le navigateur envoie donc chaque
 * fichier par morceaux de 3 Mo, que le serveur range temporairement puis
 * réassemble au dernier morceau. Le téléchargement passe par /api/fichier,
 * qui revérifie les droits à chaque fois (aucun lien public).
 *
 * En test, un faux magasin en mémoire est injecté via definirStockageTest().
 */

const NOM_DEFAUT = 'pieces-clients';
const magasinsTest = new Map();
const magasinsReels = new Map();

/* definirStockageTest(fauxMagasin)        -> substitue le magasin par défaut (pièces client)
   definirStockageTest(nom, fauxMagasin)   -> substitue un magasin nommé (throttle, verrous…) */
export function definirStockageTest(a, b) {
  if (b === undefined) { magasinsTest.set(NOM_DEFAUT, a); return; }
  magasinsTest.set(a, b);
}

export async function magasin(nom = NOM_DEFAUT) {
  if (magasinsTest.has(nom)) return magasinsTest.get(nom);
  if (!magasinsReels.has(nom)) {
    const { getStore } = await import('@netlify/blobs');
    magasinsReels.set(nom, getStore({ name: nom, consistency: 'strong' }));
  }
  return magasinsReels.get(nom);
}

/* Faux magasin en mémoire, même interface que Netlify Blobs (sous-ensemble
   utilisé : pièces binaires ET compteurs/verrous JSON ou texte, puisque
   compte.js, pieces.js et assistant.js partagent cette même abstraction). */
export function magasinMemoire() {
  const m = new Map();
  const versBinaire = (valeur) => {
    if (valeur instanceof ArrayBuffer) return new Uint8Array(valeur);
    if (valeur && valeur.buffer) return new Uint8Array(valeur.buffer.slice(valeur.byteOffset, valeur.byteOffset + valeur.byteLength));
    return new TextEncoder().encode(String(valeur));
  };
  return {
    _map: m,
    async set(cle, valeur, { metadata, onlyIfNew } = {}) {
      if (onlyIfNew && m.has(cle)) return { modified: false };
      m.set(cle, { bin: versBinaire(valeur), metadata: metadata || {} });
      return { modified: true };
    },
    async setJSON(cle, valeur, { onlyIfNew } = {}) {
      if (onlyIfNew && m.has(cle)) return { modified: false };
      m.set(cle, { json: valeur });
      return { modified: true };
    },
    async get(cle, { type } = {}) {
      const v = m.get(cle); if (!v) return null;
      if (type === 'json') return v.json !== undefined ? v.json : JSON.parse(new TextDecoder().decode(v.bin));
      if (type === 'text') return v.json !== undefined ? JSON.stringify(v.json) : new TextDecoder().decode(v.bin);
      if (type === 'stream') return new Blob([v.bin]).stream();
      return v.bin.buffer.slice(v.bin.byteOffset, v.bin.byteOffset + v.bin.byteLength);
    },
    async getJSON(cle) {
      const v = m.get(cle); if (!v) return null;
      return v.json !== undefined ? v.json : JSON.parse(new TextDecoder().decode(v.bin));
    },
    async delete(cle) { m.delete(cle); },
    async list({ prefix = '' } = {}) { return { blobs: Array.from(m.keys()).filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; }
  };
}

export const TAILLE_MAX_FICHIER = 20 * 1024 * 1024; // 20 Mo
export const TAILLE_MORCEAU = 3 * 1024 * 1024;     // 3 Mo bruts (4 Mo une fois encodés)
