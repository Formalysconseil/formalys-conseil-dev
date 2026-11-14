/* POST /api/pieces — ajoute un fichier à un dossier.
 *
 * cible 'client' (défaut) : pièce fournie par le salarié (PV, statuts…), jusqu'à 20 Mo.
 *   Le navigateur envoie le fichier par morceaux de 3 Mo (une requête Netlify est
 *   limitée à 6 Mo) : { dossierId, type, filename, contentType, contentBase64,
 *   envoiId, partie (0…), parties, taille }. Les morceaux sont rangés sur
 *   Netlify Blobs puis réassemblés au dernier ; la pièce est alors inscrite dans
 *   « Pièces stockées (JSON) » du dossier.
 *
 * cible 'final' (FORMALYS) : document définitif (Kbis, récépissé…), 4 Mo,
 *   en pièce jointe Airtable dans « Documents finaux », en un seul envoi.
 */

import { televerser, obtenir, modifier, TABLES } from './lib/airtable.js';
import { gerer, json, ErreurHttp, exigerSession, lireCorps } from './lib/auth.js';
import { TYPES_FINAUX, TAILLE_MAX_PIECE, TAILLE_MORCEAU, TAILLE_MAX_FINAL, EXTENSIONS_ACCEPTEES } from './lib/catalogue.js';
import { versDossier, dossierAccessible, ID_CHAMP_FINAUX, entreeHistorique, ajouterHistorique, jsonListe, CHAMP_STOCKEES } from './lib/modele-dossier.js';
import { magasin } from './lib/stockage.js';

const nettoyerNom = (n) => String(n || 'document').replace(/[\\/:*?"<>|\r\n[\]]+/g, '_').slice(0, 140);

/* Verrou applicatif par dossier : évite que deux pièces envoyées à quelques
   centaines de ms d'écart (deux onglets, deux personnes) s'écrasent l'une
   l'autre lors du « lire la liste puis la réécrire en entier » ci-dessous.
   Repose sur l'écriture atomique « onlyIfNew » de Netlify Blobs. Un verrou
   non libéré (fonction coupée en plein milieu) expire au bout de 20 s. */
async function avecVerrouDossier(dossierId, fn) {
  const m = await magasin();
  const cle = `verrou/${dossierId}`;
  const limite = Date.now() + 8000;
  while (Date.now() < limite) {
    const r = await m.setJSON(cle, { t: Date.now() }, { onlyIfNew: true });
    if (r.modified) {
      try { return await fn(); } finally { await m.delete(cle).catch(() => {}); }
    }
    const existant = await m.get(cle, { type: 'json' }).catch(() => null);
    if (existant && Date.now() - existant.t > 20000) { await m.delete(cle).catch(() => {}); continue; }
    await new Promise((resolve) => setTimeout(resolve, 150 + Math.floor(Math.random() * 200)));
  }
  throw new ErreurHttp(409, 'concurrence', 'Un autre envoi est en cours sur ce dossier. Réessayez dans quelques secondes.');
}
const mo = (o) => (o / 1048576).toFixed(1).replace('.', ',') + ' Mo';

function decoder(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function tracer(rec, u, texte, admin) {
  const apres = await obtenir(TABLES.dossiers(), rec.id);
  if (versDossier(rec).statut === 'brouillon') return versDossier(apres, { admin });
  const maj = await modifier(TABLES.dossiers(), rec.id, {
    'Mis à jour le': new Date().toISOString(),
    'Historique (JSON)': ajouterHistorique(apres, entreeHistorique(u, texte))
  });
  return versDossier(maj, { admin });
}

async function pieceClient(rec, u, corps, nom, type) {
  const b64 = String(corps.contentBase64 || '').replace(/^data:[^,]*,/, '');
  if (!b64) throw new ErreurHttp(400, 'vide', 'Fichier vide.');
  const parties = Math.max(1, parseInt(corps.parties, 10) || 1);
  const partie = Math.max(0, parseInt(corps.partie, 10) || 0);
  const tailleAnnoncee = parseInt(corps.taille, 10) || Math.floor(b64.length * 3 / 4);
  if (tailleAnnoncee > TAILLE_MAX_PIECE) throw new ErreurHttp(413, 'taille', `Fichier trop volumineux (${mo(tailleAnnoncee)}) : 20 Mo maximum par fichier.`);
  if (parties > Math.ceil(TAILLE_MAX_PIECE / TAILLE_MORCEAU) + 1 || partie >= parties) throw new ErreurHttp(400, 'morceaux', 'Découpage du fichier invalide.');
  const envoiId = parties === 1 && !corps.envoiId ? crypto.randomUUID().replace(/-/g, '') : String(corps.envoiId || '');
  if (!/^[a-z0-9]{8,40}$/i.test(envoiId)) throw new ErreurHttp(400, 'envoi', 'Identifiant d\'envoi invalide.');

  const octets = decoder(b64);
  if (octets.length > TAILLE_MORCEAU + 1024 && parties > 1) throw new ErreurHttp(413, 'morceau', 'Morceau trop volumineux.');
  const m = await magasin();
  const prefixe = `tmp/${rec.id}/${envoiId}/`;
  await m.set(prefixe + partie, octets);
  if (partie < parties - 1) return json({ recu: partie + 1, parties });

  // Dernier morceau : réassemblage.
  const morceaux = [];
  let total = 0;
  for (let i = 0; i < parties; i++) {
    const b = await m.get(prefixe + i, { type: 'arrayBuffer' });
    if (!b) throw new ErreurHttp(400, 'incomplet', 'Envoi incomplet : un morceau du fichier manque. Renvoyez le fichier.');
    morceaux.push(new Uint8Array(b)); total += b.byteLength;
  }
  if (total < 10) throw new ErreurHttp(400, 'vide', 'Fichier vide.');
  if (total > TAILLE_MAX_PIECE) throw new ErreurHttp(413, 'taille', `Fichier trop volumineux (${mo(total)}) : 20 Mo maximum.`);
  const fichier = new Uint8Array(total);
  let pos = 0;
  for (const x of morceaux) { fichier.set(x, pos); pos += x.length; }
  const cle = `pieces/${rec.id}/${envoiId}`;
  const mime = String(corps.contentType || 'application/octet-stream').slice(0, 100);
  await m.set(cle, fichier, { metadata: { nom, type, mime } });
  // Nettoyage des morceaux temporaires : indépendants les uns des autres, donc
  // en parallèle plutôt qu'un aller-retour Blobs après l'autre.
  await Promise.all(Array.from({ length: parties }, (_, i) => m.delete(prefixe + i).catch(() => {})));

  const dossier = await avecVerrouDossier(rec.id, async () => {
    const frais = await obtenir(TABLES.dossiers(), rec.id); // relu sous verrou : plus de risque qu'un autre ajout entre-temps soit écrasé
    const liste = jsonListe(frais.fields[CHAMP_STOCKEES]).filter((p) => p.cle !== cle)
      .concat([{ cle, nom, type, taille: total, mime, date: new Date().toISOString(), par: `${u.prenom} ${u.nom}`.trim() }]);
    await modifier(TABLES.dossiers(), rec.id, { [CHAMP_STOCKEES]: JSON.stringify(liste) });
    return tracer(rec, u, `Pièce ajoutée : ${type} — ${nom}`, u.role === 'admin');
  });
  return json({ dossier, recu: parties, parties });
}

async function documentFinal(rec, u, corps, nom) {
  const b64 = String(corps.contentBase64 || '').replace(/^data:[^,]*,/, '');
  const taille = Math.floor(b64.length * 3 / 4);
  if (!b64 || taille < 10) throw new ErreurHttp(400, 'vide', 'Fichier vide.');
  if (taille > TAILLE_MAX_FINAL) throw new ErreurHttp(413, 'taille', `Fichier trop volumineux (${mo(taille)}) : 4 Mo maximum pour un document final.`);
  const type = TYPES_FINAUX.includes(corps.type) ? corps.type : 'Autre document';
  await televerser(rec.id, ID_CHAMP_FINAUX(), { filename: `[${type}] ${nom}`, contentType: corps.contentType || 'application/octet-stream', contentBase64: b64 });
  return json({ dossier: await tracer(rec, u, `Document mis à disposition : ${type} — ${nom}`, true) });
}

export default gerer(async (request) => {
  if (request.method !== 'POST') throw new ErreurHttp(405, 'methode', `Méthode ${request.method} non prise en charge.`);
  const u = await exigerSession(request);
  const corps = await lireCorps(request);
  const rec = await dossierAccessible(u, corps.dossierId);
  const d = versDossier(rec);

  const cible = corps.cible === 'final' ? 'final' : 'client';
  if (cible === 'final' && u.role !== 'admin') throw new ErreurHttp(403, 'droits', 'Réservé à FORMALYS CONSEIL.');
  if (cible === 'client' && ['valide', 'annule'].includes(d.statut) && u.role !== 'admin') {
    throw new ErreurHttp(400, 'clos', 'Ce dossier est clôturé : il ne peut plus recevoir de pièces.');
  }
  const nom = nettoyerNom(corps.filename);
  const ext = (nom.split('.').pop() || '').toLowerCase();
  if (!EXTENSIONS_ACCEPTEES.includes(ext)) {
    throw new ErreurHttp(400, 'format', `Format non accepté (.${ext}). Formats acceptés : ${EXTENSIONS_ACCEPTEES.join(', ')}.`);
  }
  if (cible === 'final') return documentFinal(rec, u, corps, nom);
  // Le type est le libellé de la case où la pièce a été déposée : texte libre, nettoyé.
  const type = String(corps.type || '').replace(/[[\]\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 90) || 'Autre';
  return pieceClient(rec, u, corps, nom, type);
});

export const config = { path: '/api/pieces' };
