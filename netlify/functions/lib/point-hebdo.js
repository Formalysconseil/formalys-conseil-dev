/* Point hebdomadaire interne : chiffres de la semaine, anomalies à traiter, commentaire de l'IA (facultatif). */
import { iaConfiguree, modeleIA } from './controle-ia.js';

const JOUR = 86400000;
const t = (s) => { const x = Date.parse(s || ''); return Number.isNaN(x) ? null : x; };
const ACTIFS = ['recu', 'analyse', 'attente', 'depose', 'greffe'];

export function calculerPoint(dossiers, maintenant = Date.now()) {
  const sem = maintenant - 7 * JOUR;
  const deposes = dossiers.filter((d) => (t(d.deposeLe) || t(d.creeLe) || 0) >= sem && d.statut !== 'brouillon');
  const valides = dossiers.filter((d) => d.statut === 'valide' && (t(d.misAJourLe) || 0) >= sem);
  const delais = valides.map((d) => ((t(d.misAJourLe) || 0) - (t(d.deposeLe) || t(d.creeLe) || 0)) / JOUR).filter((x) => x >= 0);
  const moy = delais.length ? Math.round((delais.reduce((a, b) => a + b, 0) / delais.length) * 10) / 10 : null;
  const actifs = dossiers.filter((d) => ACTIFS.includes(d.statut));
  const parStatut = {}; for (const d of actifs) parStatut[d.statut] = (parStatut[d.statut] || 0) + 1;
  const inactifs = (st, jours) => actifs.filter((d) => d.statut === st && maintenant - (t(d.misAJourLe) || t(d.deposeLe) || t(d.creeLe) || maintenant) > jours * JOUR);
  const anomalies = [
    ...inactifs('attente', 5).map((d) => `${d.ref} (${d.denomination}) attend des pièces du client depuis plus de 5 jours : relancer.`),
    ...inactifs('recu', 2).map((d) => `${d.ref} (${d.denomination}) reçu depuis plus de 2 jours sans prise en charge.`),
    ...inactifs('greffe', 10).map((d) => `${d.ref} (${d.denomination}) au greffe depuis plus de 10 jours : relancer le greffe.`),
    ...inactifs('depose', 10).map((d) => `${d.ref} (${d.denomination}) déposé depuis plus de 10 jours sans retour.`)
  ];
  return { deposes: deposes.length, valides: valides.length, delaiMoyenJours: moy, enCours: actifs.length, parStatut, anomalies };
}

export async function commenter(point, appeler = globalThis.fetch) {
  if (!iaConfiguree()) return '';
  try {
    const rep = await appeler('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: modeleIA(), max_tokens: 400, system: "Tu aides le gérant d'un cabinet de formalités d'entreprise. En 3 à 4 phrases françaises, factuelles, commente ces chiffres de la semaine et indique la priorité n°1 de la semaine. N'invente rien.", messages: [{ role: 'user', content: JSON.stringify(point) }] })
    });
    const c = await rep.json();
    return rep.ok ? (c.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim() : '';
  } catch { return ''; }
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
export function mailPoint(point, commentaire, to) {
  const lignes = [`Déposés cette semaine : ${point.deposes}`, `Validés cette semaine : ${point.valides}`, `Délai moyen de traitement : ${point.delaiMoyenJours == null ? '—' : point.delaiMoyenJours + ' j'}`, `Dossiers en cours : ${point.enCours} (${Object.entries(point.parStatut).map(([k, v]) => k + ' ' + v).join(', ') || '—'})`];
  const text = [commentaire, '', ...lignes, '', point.anomalies.length ? 'À traiter :\n- ' + point.anomalies.join('\n- ') : 'Aucune anomalie détectée.'].filter((x) => x !== undefined).join('\n');
  const html = `<div style="font-family:Arial,sans-serif;color:#1d2433;max-width:560px">${commentaire ? `<p>${esc(commentaire)}</p>` : ''}<ul>${lignes.map((l) => `<li>${esc(l)}</li>`).join('')}</ul><h3 style="font-size:15px">À traiter</h3>${point.anomalies.length ? `<ul>${point.anomalies.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : '<p>Aucune anomalie détectée.</p>'}</div>`;
  return { to, subject: `Point de la semaine — ${point.deposes} déposé(s), ${point.valides} validé(s)${point.anomalies.length ? `, ${point.anomalies.length} à traiter` : ''}`, text, html };
}
