/* Contrôle d'un SIREN et fiche d'identité de la société.
 *
 * Deux sources publiques :
 *  - l'annuaire des entreprises (recherche-entreprises.api.gouv.fr, sans clé) :
 *    dénomination, forme juridique (catégorie INSEE), dirigeants, siège ;
 *  - le Registre national des entreprises de l'INPI (RNE) : le CAPITAL SOCIAL,
 *    seule donnée absente de l'annuaire. Compte gratuit data.inpi.fr requis,
 *    identifiants dans INPI_USERNAME / INPI_PASSWORD (mêmes variables que
 *    l'application AYOMI). Sans eux, le capital est simplement « non communiqué ».
 * Aucune de ces recherches n'est bloquante : un dépôt reste toujours possible.
 */

export const nettoyerSiren = (v) => String(v || '').replace(/\D/g, '');

export function sirenValide(v) {
  const s = nettoyerSiren(v);
  if (!/^\d{9}$/.test(s)) return false;
  if (s === '356000000') return true; // La Poste : exception connue à la clé de Luhn
  let somme = 0;
  for (let i = 0; i < 9; i++) {
    let n = Number(s[8 - i]);
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    somme += n;
  }
  return somme % 10 === 0;
}

/* Catégories juridiques INSEE les plus courantes -> libellé lisible. */
const FORMES = {
  '1000': 'Entrepreneur individuel',
  '5202': 'Société en nom collectif (SNC)',
  '5306': 'Société en commandite simple (SCS)',
  '5308': 'Société en commandite par actions (SCA)',
  '5485': "Société d'exercice libéral à responsabilité limitée (SELARL)",
  '5498': 'SARL unipersonnelle (EURL)',
  '5499': 'Société à responsabilité limitée (SARL)',
  '5599': "Société anonyme à conseil d'administration (SA)",
  '5699': 'Société anonyme à directoire (SA)',
  '5710': 'Société par actions simplifiée (SAS)',
  '5720': 'Société par actions simplifiée unipersonnelle (SASU)',
  '5785': "Société d'exercice libéral par actions simplifiée (SELAS)",
  '5800': 'Société européenne (SE)',
  '6220': "Groupement d'intérêt économique (GIE)",
  '6533': "Groupement agricole d'exploitation en commun (GAEC)",
  '6540': 'Société civile immobilière (SCI)',
  '6541': 'Société civile immobilière de construction-vente (SCCV)',
  '6542': "Société civile d'attribution",
  '6589': 'Société civile de moyens (SCM)',
  '6597': "Société civile d'exploitation agricole (SCEA)",
  '6598': 'Exploitation agricole à responsabilité limitée (EARL)',
  '6599': 'Société civile',
  '9220': 'Association déclarée'
};
export function formeJuridique(code) {
  const c = String(code || '').trim();
  if (FORMES[c]) return FORMES[c];
  if (/^54/.test(c)) return 'Société à responsabilité limitée (SARL)';
  if (/^55/.test(c)) return "Société anonyme à conseil d'administration (SA)";
  if (/^56/.test(c)) return 'Société anonyme à directoire (SA)';
  if (/^57/.test(c)) return 'Société par actions simplifiée (SAS)';
  if (/^65/.test(c)) return 'Société civile';
  if (/^92/.test(c)) return 'Association';
  return c ? `Catégorie juridique ${c}` : '';
}

const majusculeInitiale = (s) => String(s || '').toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

/* Mandataires sociaux : on écarte les commissaires aux comptes (ce ne sont
   pas des mandataires sociaux) et on garde « Qualité : Prénom NOM ». */
export function mandataires(dirigeants) {
  return (Array.isArray(dirigeants) ? dirigeants : [])
    .filter((d) => d && !/commissaire aux comptes/i.test(d.qualite || ''))
    .map((d) => {
      const q = String(d.qualite || '').trim().toLowerCase();
      const qualite = q ? q.charAt(0).toUpperCase() + q.slice(1) : 'Dirigeant';
      const qui = d.type_dirigeant === 'personne morale' || d.denomination
        ? String(d.denomination || '').toUpperCase()
        : [majusculeInitiale(String(d.prenoms || '').split(/[\s,]+/)[0]), String(d.nom || '').toUpperCase()].filter(Boolean).join(' ');
      return { qualite, nom: qui };
    })
    .filter((m) => m.nom)
    .slice(0, 6);
}

async function avecDelai(promesse, ms) {
  let minuteur;
  const delai = new Promise((_, ko) => { minuteur = setTimeout(() => ko(new Error('délai dépassé')), ms); });
  try { return await Promise.race([promesse, delai]); } finally { clearTimeout(minuteur); }
}

async function annuaire(s) {
  try {
    const r = await avecDelai(fetch(`https://recherche-entreprises.api.gouv.fr/search?q=${s}&per_page=1`, { headers: { Accept: 'application/json' } }), 5000);
    if (!r.ok) return null;
    const data = await r.json();
    return (data.results || []).find((x) => x.siren === s) || null;
  } catch (e) { return null; }
}

/* ── Capital social via le RNE (INPI) ── */
const RNE = 'https://registre-national-entreprises.inpi.fr/api';
let jetonRne = { valeur: null, expireLe: 0 };
async function jetonInpi() {
  if (jetonRne.valeur && Date.now() < jetonRne.expireLe) return jetonRne.valeur;
  const r = await fetch(`${RNE}/sso/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: process.env.INPI_USERNAME, password: process.env.INPI_PASSWORD })
  });
  const texte = await r.text();
  if (!r.ok) throw new Error(`INPI ${r.status}`);
  let jeton = texte.trim();
  try { const c = JSON.parse(texte); jeton = c.token || c.access_token || c.jwt || jeton; } catch (e) { /* texte brut */ }
  jeton = String(jeton).replace(/^"|"$/g, '');
  jetonRne = { valeur: jeton, expireLe: Date.now() + 50 * 60 * 1000 };
  return jeton;
}
export const rneConfigure = () => Boolean(process.env.INPI_USERNAME && process.env.INPI_PASSWORD);
async function capitalRne(s) {
  if (!rneConfigure()) return null;
  try {
    let jeton = await avecDelai(jetonInpi(), 5000);
    let r = await avecDelai(fetch(`${RNE}/companies/${s}`, { headers: { Authorization: `Bearer ${jeton}` } }), 6000);
    if (r.status === 401) {
      jetonRne = { valeur: null, expireLe: 0 };
      jeton = await avecDelai(jetonInpi(), 5000);
      r = await avecDelai(fetch(`${RNE}/companies/${s}`, { headers: { Authorization: `Bearer ${jeton}` } }), 6000);
    }
    if (!r.ok) return null;
    const fiche = await r.json();
    const identite = (((fiche || {}).formality || {}).content || {}).personneMorale?.identite || {};
    const candidats = [identite.description && identite.description.montantCapital, identite.entreprise && identite.entreprise.montantCapital];
    const v = candidats.find((x) => typeof x === 'number' && x > 0);
    return typeof v === 'number' ? v : null;
  } catch (e) { return null; }
}

/* Fiche complète : { siren, denomination, formeJuridique, capital, mandataires, adresse, actif } ou null. */
export async function rechercherSiren(siren) {
  const s = nettoyerSiren(siren);
  if (!sirenValide(s)) return null;
  const [e, capital] = await Promise.all([annuaire(s), capitalRne(s)]);
  if (!e) return null;
  return {
    siren: s,
    denomination: e.nom_complet || e.nom_raison_sociale || '',
    formeJuridique: formeJuridique(e.nature_juridique),
    capital,
    mandataires: mandataires(e.dirigeants),
    adresse: (e.siege && e.siege.adresse) || '',
    actif: e.etat_administratif !== 'C'
  };
}
