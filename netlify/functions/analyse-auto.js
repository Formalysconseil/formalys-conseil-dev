/* Analyse IA automatique : toutes les 10 minutes, les dossiers récemment déposés dont les pièces n'ont pas encore
 * été synthétisées (ou ont changé depuis) sont confiés à la fonction d'arrière-plan. 3 dossiers au plus par passage. */
import { lister, TABLES, airtableConfigure } from './lib/airtable.js';
import { versDossier } from './lib/modele-dossier.js';
import { declencherAnalyse } from './analyse-dossier-background.js';
import { CHAMP_SYNTHESE } from './lib/synthese-ia.js';

const ACTIFS = ['recu', 'analyse', 'attente'];
export function dossiersAAnalyser(dossiers, maxi = 3) {
  return dossiers.filter((d) => ACTIFS.includes(d.statut) && d.pieces.length)
    .filter((d) => {
      const s = d.syntheseIA;
      if (!s) return true;
      if (s.erreur) return false; // pas d'acharnement : l'équipe relance à la main
      return d.pieces.some((p) => !(s.pieces || []).includes(p.id));
    })
    .sort((a, b) => String(a.deposeLe || '').localeCompare(String(b.deposeLe || ''))).slice(0, maxi);
}
export async function executerAnalyseAuto() {
  if (!airtableConfigure() || !process.env.ANTHROPIC_API_KEY) return { lances: 0, raison: 'configuration' };
  const dossiers = (await lister(TABLES.dossiers())).map((r) => versDossier(r, { admin: true }));
  const cibles = dossiersAAnalyser(dossiers);
  let lances = 0;
  for (const d of cibles) if (await declencherAnalyse(d.id)) lances++;
  return { lances, candidats: cibles.length };
}
export default async () => { const r = await executerAnalyseAuto(); console.log('[analyse-auto]', JSON.stringify(r)); };
export const config = { schedule: '*/10 * * * *' };
