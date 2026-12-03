/* Sociétés clientes sous accord-cadre (réservé à l'équipe FORMALYS CONSEIL).
 *
 *   GET   /api/clients             -> liste
 *   POST  /api/clients             -> { nom, siren?, conditions?, emailFacturation?, notes? }
 *   PATCH /api/clients?id=rec…     -> mêmes champs + actif
 */

import { lister, creer, modifier, obtenir, TABLES } from './lib/airtable.js';
import { gerer, json, ErreurHttp, exigerSession, lireCorps, emailValide } from './lib/auth.js';

const CONDITIONS = ['Accord-cadre — paiement à 30 jours', 'Primo-client — acompte 50 %'];
/* Mode de facturation du client (champ texte « Mode de facturation » de la table Clients). */
const MODES_FACTURATION = ['Provision avant dépôt, facture à la validation', 'Facturation mensuelle (accord-cadre)', 'Provision permanente reconstituée'];

const versClient = (r) => ({
  id: r.id,
  nom: r.fields['Nom'] || '',
  siren: r.fields['SIREN'] || '',
  conditions: String((r.fields['Conditions de règlement'] && r.fields['Conditions de règlement'].name) || r.fields['Conditions de règlement'] || ''),
  emailFacturation: r.fields['Email facturation'] || '',
  modeFacturation: MODES_FACTURATION.includes(r.fields['Mode de facturation']) ? r.fields['Mode de facturation'] : MODES_FACTURATION[0],
  remisePourcent: typeof r.fields['Remise (%)'] === 'number' ? r.fields['Remise (%)'] : 0,
  actif: !!r.fields['Actif'],
  notes: r.fields['Notes'] || ''
});

function champsDepuis(c) {
  const f = {};
  if (c.nom !== undefined) {
    if (!String(c.nom).trim()) throw new ErreurHttp(400, 'nom', 'Nom de la société requis.');
    f['Nom'] = String(c.nom).trim();
  }
  if (c.siren !== undefined) f['SIREN'] = String(c.siren).replace(/\D/g, '');
  if (c.conditions !== undefined) f['Conditions de règlement'] = CONDITIONS.includes(c.conditions) ? c.conditions : CONDITIONS[0];
  if (c.emailFacturation !== undefined) {
    if (c.emailFacturation && !emailValide(c.emailFacturation)) throw new ErreurHttp(400, 'email', 'E-mail de facturation invalide.');
    f['Email facturation'] = String(c.emailFacturation || '').trim();
  }
  if (c.remisePourcent !== undefined) {
    const v = c.remisePourcent === '' || c.remisePourcent == null ? 0 : Number(String(c.remisePourcent).replace(',', '.'));
    if (!Number.isFinite(v) || v < 0 || v > 50) throw new ErreurHttp(400, 'remise', 'Remise invalide : entre 0 et 50 %.');
    f['Remise (%)'] = Math.round(v * 100) / 100;
  }
  if (c.modeFacturation !== undefined) {
    if (!MODES_FACTURATION.includes(c.modeFacturation)) throw new ErreurHttp(400, 'mode', 'Mode de facturation inconnu.');
    f['Mode de facturation'] = c.modeFacturation;
  }
  if (c.notes !== undefined) f['Notes'] = String(c.notes || '');
  if (typeof c.actif === 'boolean') f['Actif'] = c.actif;
  return f;
}

export default gerer(async (request) => {
  await exigerSession(request, ['admin']);
  if (request.method === 'GET') {
    const clients = (await lister(TABLES.clients())).map(versClient).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    return json({ clients, conditions: CONDITIONS, modesFacturation: MODES_FACTURATION });
  }
  if (request.method === 'POST') {
    const c = await lireCorps(request);
    if (!String(c.nom || '').trim()) throw new ErreurHttp(400, 'nom', 'Nom de la société requis.');
    const rec = await creer(TABLES.clients(), { ...champsDepuis({ conditions: CONDITIONS[0], ...c }), 'Actif': true });
    return json({ client: versClient(rec) }, 201);
  }
  if (request.method === 'PATCH') {
    const id = new URL(request.url).searchParams.get('id');
    const rec = id && id.startsWith('rec') ? await obtenir(TABLES.clients(), id) : null;
    if (!rec) throw new ErreurHttp(404, 'introuvable', 'Société introuvable.');
    const maj = await modifier(TABLES.clients(), rec.id, champsDepuis(await lireCorps(request)));
    return json({ client: versClient(maj) });
  }
  throw new ErreurHttp(405, 'methode', `Méthode ${request.method} non prise en charge.`);
});

export const config = { path: '/api/clients' };
