/* Serveur local de démonstration — essayer le portail sans compte Airtable,
 * Netlify ni SMTP.
 *
 *   node tests/serveur-local.mjs        puis ouvrir http://localhost:8888
 *
 * Airtable est simulé en mémoire (données de démonstration : Nexity, trois
 * salariés, quelques dossiers), les e-mails sont affichés dans le terminal
 * au lieu d'être envoyés. Comptes de démonstration :
 *   julie.lefevre / demo-julie-2026     (salariée Nexity)
 *   sophie.martin / demo-sophie-2026    (référente Nexity : voit tous les dossiers Nexity)
 *   admin         / demo-admin-2026     (équipe FORMALYS : back-office)
 */
import http from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installer, base } from './airtable-simule.mjs';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 8888);

Object.assign(process.env, {
  AIRTABLE_TOKEN: 'local', AIRTABLE_BASE_ID: 'appLOCAL',
  SESSION_SECRET: 'secret-local-de-demonstration-0123456789',
  ADMIN_IDENTIFIANT: 'admin', ADMIN_PASSWORD: 'demo-admin-2026',
  MAIL_MODE: 'journal', FORMALYS_EMAIL_NOTIF: 'dossiers@formalys-conseil.fr', SITE_URL: `http://localhost:${PORT}`
});
installer();
{
  const st = await import('../netlify/functions/lib/stockage.js');
  st.definirStockageTest(st.magasinMemoire());
  st.definirStockageTest('connexion-throttle', st.magasinMemoire());
  st.definirStockageTest('assistant-quota', st.magasinMemoire());
  st.definirStockageTest('journal-acces', st.magasinMemoire());
}
globalThis.__mailsEnvoyes = new Proxy([], {
  get(cible, prop) {
    if (prop === 'push') return (...m) => { m.forEach((x) => console.log(`\n✉  À : ${x.to}\n   Objet : ${x.subject}\n   ${x.text.split('\n').join('\n   ')}\n`)); return cible.push(...m); };
    return cible[prop];
  }
});

/* ── Données de démonstration ── */
const { hacherMotDePasse } = await import('../netlify/lib/session.js');
const ilYa = (j, h = 10) => new Date(Date.now() - j * 86400000 - h * 3600000).toISOString();
const pdf = Buffer.from('%PDF-1.4\n%demo\n').toString('base64');
const att = (nom) => ({ id: 'att' + Math.random().toString(36).slice(2, 8), filename: nom, type: 'application/pdf', size: 184000 + Math.floor(Math.random() * 900000), url: 'data:application/pdf;base64,' + pdf });
base.Clients.push(
  { id: 'recCLINEXITY000001', fields: { Nom: 'Nexity', SIREN: '444346795', 'Conditions de règlement': 'Accord-cadre — paiement à 30 jours', 'Email facturation': 'comptabilite.fournisseurs@nexity.fr', Actif: true } },
  { id: 'recCLIDANONE000002', fields: { Nom: 'Danone', SIREN: '552032534', 'Conditions de règlement': 'Accord-cadre — paiement à 30 jours', Actif: true } }
);
const u = async (id, prenom, nom, email, role, mdp, client = 'recCLINEXITY000001', clientNom = 'Nexity') => base.Utilisateurs.push({ id, fields: {
  'Prénom': prenom, Nom: nom, Identifiant: `${prenom}.${nom}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''), Email: email, 'Client ID': client, Client: clientNom,
  'Rôle': role, Actif: true, 'Mot de passe (hash)': await hacherMotDePasse(mdp), 'Dernière connexion': ilYa(1), 'Créé le': ilYa(30)
} });
await u('recUSRJULIE0000001', 'Julie', 'Lefèvre', 'julie.lefevre@nexity.fr', 'salarie', 'demo-julie-2026');
await u('recUSRMARC00000002', 'Marc', 'Petit', 'marc.petit@nexity.fr', 'salarie', 'demo-marc-2026');
await u('recUSRSOPHIE000003', 'Sophie', 'Martin', 'sophie.martin@nexity.fr', 'referent', 'demo-sophie-2026');
await u('recUSRCLAIRE000004', 'Claire', 'Bonnet', 'claire.bonnet@danone.com', 'salarie', 'demo-claire-2026', 'recCLIDANONE000002', 'Danone');

const h = (j, auteur, texte) => ({ date: ilYa(j), auteur, texte });
const dossier = (id, ref, j, siren, denom, code, libelle, honoraires, statut, deposant, extra = {}) => base.Dossiers.push({ id, createdTime: ilYa(j), fields: {
  'Référence': ref, SIREN: siren, 'Dénomination': denom, 'Code formalité': code, 'Formalité': libelle, 'Honoraires HT': honoraires, Statut: statut,
  'Client ID': deposant.client || 'recCLINEXITY000001', Client: deposant.clientNom || 'Nexity', 'Déposant ID': deposant.id, 'Déposant': deposant.nom, 'Email déposant': deposant.email,
  'Déposé le': ilYa(j), 'Créé le': ilYa(j), 'Mis à jour le': ilYa(Math.max(0, j - 2)), ...extra
} });
const JULIE = { id: 'recUSRJULIE0000001', nom: 'Julie Lefèvre', email: 'julie.lefevre@nexity.fr' };
const MARC = { id: 'recUSRMARC00000002', nom: 'Marc Petit', email: 'marc.petit@nexity.fr' };
const CLAIRE = { id: 'recUSRCLAIRE000004', nom: 'Claire Bonnet', email: 'claire.bonnet@danone.com', client: 'recCLIDANONE000002', clientNom: 'Danone' };

dossier('recDOS0000000000001', 'FC-2610-K7QWM', 3, '444346795', 'NEXITY', '03b', 'Changement de président', 117, 'Pièces complémentaires demandées', JULIE, {
  'Pièces client': [att('[PV / décision] PV décisions associé unique 02-10-2026.pdf'), att('[Statuts] Statuts mis à jour.pdf')],
  'Message au client': "Merci de nous transmettre la déclaration de non-condamnation et la copie de la pièce d'identité du nouveau président.",
  'Commentaire client': 'Nouveau président : M. Alexandre Durand, à compter du 1er octobre.',
  'Historique (JSON)': JSON.stringify([h(3, 'Julie Lefèvre', 'Dossier déposé (2 pièces).'), h(2, 'FORMALYS CONSEIL', 'Étape : Vérification des pièces'), h(1, 'FORMALYS CONSEIL', "Étape : Pièces complémentaires demandées — Message : Merci de nous transmettre la déclaration de non-condamnation et la copie de la pièce d'identité du nouveau président.")])
});
dossier('recDOS0000000000002', 'FC-2610-3HNPA', 6, '487120339', 'NEXITY REGIONS', '07', 'Augmentation de capital / Reconstitution', 130, 'Déposé au guichet unique (INPI)', JULIE, {
  'Pièces client': [att('[PV / décision] PV AGE augmentation capital.pdf'), att('[Statuts] Statuts à jour.pdf'), att('[Attestation de dépôt des fonds] Certificat dépositaire.pdf')],
  'N° de dossier INPI': 'J00264519873',
  'Historique (JSON)': JSON.stringify([h(6, 'Julie Lefèvre', 'Dossier déposé (3 pièces).'), h(5, 'FORMALYS CONSEIL', 'Étape : Vérification des pièces'), h(4, 'FORMALYS CONSEIL', 'Étape : Déposé au guichet unique (INPI)')])
});
dossier('recDOS0000000000003', 'FC-2609-Z8D2R', 21, '813456779', 'NEXITY PROPERTY MANAGEMENT', '08', 'Dépôt déclaration RBE (initiale)', 35, 'Formalité validée', JULIE, {
  'Pièces client': [att("[Pièce d'identité] CNI bénéficiaire.pdf")], 'Documents finaux': [att('[Extrait RBE] Récépissé RBE.pdf')],
  'Historique (JSON)': JSON.stringify([h(21, 'Julie Lefèvre', 'Dossier déposé (1 pièce).'), h(19, 'FORMALYS CONSEIL', 'Étape : Déposé au guichet unique (INPI)'), h(15, 'FORMALYS CONSEIL', 'Étape : Formalité validée')])
});
dossier('recDOS0000000000004', 'FC-2610-PL4XE', 1, '444346795', 'NEXITY', '09', 'Mise à jour RBE', 45, 'Dossier reçu', MARC, {
  'Pièces client': [att('[PV / décision] Acte de cession.pdf')], 'Historique (JSON)': JSON.stringify([h(1, 'Marc Petit', 'Dossier déposé (1 pièce).')])
});
dossier('recDOS0000000000005', 'FC-2610-M2C9T', 9, '552032534', 'DANONE', '06', "Nomination d'un CAC", 117, "En cours d'instruction au greffe", CLAIRE, {
  'Pièces client': [att('[PV / décision] PV nomination CAC.pdf')], 'Historique (JSON)': JSON.stringify([h(9, 'Claire Bonnet', 'Dossier déposé (1 pièce).')])
});

/* ── Historique de démonstration : six mois d'activité, pour des tableaux de
 *    bord parlants (dossiers fictifs, générés de façon déterministe). ── */
base.Clients.push({ id: 'recCLIVALMONT00003', fields: { Nom: 'Valmont Patrimoine', SIREN: '901245787', 'Conditions de règlement': 'Paiement à réception', 'Email facturation': 'compta@valmont-patrimoine.test', Actif: true } });
await u('recUSRTHOMAS000005', 'Thomas', 'Girard', 'thomas.girard@valmont-patrimoine.test', 'salarie', 'demo-thomas-2026', 'recCLIVALMONT00003', 'Valmont Patrimoine');
const THOMAS = { id: 'recUSRTHOMAS000005', nom: 'Thomas Girard', email: 'thomas.girard@valmont-patrimoine.test', client: 'recCLIVALMONT00003', clientNom: 'Valmont Patrimoine' };
{
  let graine = 7;
  const alea = () => { graine = (graine * 16807) % 2147483647; return graine / 2147483647; };
  const sirenLuhn = () => { const c = Array.from({ length: 8 }, () => Math.floor(alea() * 10)); for (let k = 0; k < 10; k++) { const s = [...c, k].join(''); let t = 0; for (let i = 0; i < 9; i++) { let n = +s[8 - i]; if (i % 2) { n *= 2; if (n > 9) n -= 9; } t += n; } if (t % 10 === 0) return s; } return '732829320'; };
  const { FORMALITES } = await import('../netlify/functions/lib/catalogue.js');
  const choix = ['03b', '09', '10', '07', '19', '03c', '11', '06', '17', '12', '24', '08', '18', '14'].map((c) => FORMALITES.find((f) => f.code === c));
  const societes = {
    nexity: [['NEXITY IMMOBILIER D\'ENTREPRISE', 'SAS'], ['NEXITY LAMY', 'SAS'], ['SCCV LES JARDINS DE SEINE', 'SCCV'], ['NEXITY STUDEA', 'SA'], ['SCI PARC DES CHAUMES', 'SCI'], ['NEXITY ATLANTIQUE', 'SAS'], ['SCCV RIVE GAUCHE BORDEAUX', 'SCCV'], ['NEXITY VILLES ET PROJETS', 'SAS']],
    danone: [['DANONE PRODUITS FRAIS FRANCE', 'SAS'], ['BLEDINA', 'SAS'], ['DANONE RESEARCH', 'SAS']],
    valmont: [['SCI VALMONT OPERA', 'SCI'], ['VALMONT GESTION', 'SAS'], ['SCI LES TERRASSES DU LAC', 'SCI']]
  };
  const plan = [
    // [jours, client, déposant, statut]
    [168, 'nexity', MARC, 'valide'], [161, 'danone', CLAIRE, 'valide'], [150, 'nexity', JULIE, 'valide'], [142, 'valmont', THOMAS, 'valide'],
    [133, 'nexity', MARC, 'valide'], [124, 'nexity', JULIE, 'valide'], [118, 'danone', CLAIRE, 'valide'], [109, 'nexity', MARC, 'valide'],
    [101, 'valmont', THOMAS, 'valide'], [96, 'nexity', JULIE, 'valide'], [88, 'nexity', MARC, 'valide'], [80, 'danone', CLAIRE, 'valide'],
    [72, 'nexity', JULIE, 'valide'], [66, 'valmont', THOMAS, 'valide'], [58, 'nexity', MARC, 'valide'], [51, 'nexity', JULIE, 'valide'],
    [44, 'danone', CLAIRE, 'valide'], [37, 'nexity', MARC, 'valide'], [31, 'valmont', THOMAS, 'valide'], [27, 'nexity', JULIE, 'valide'],
    [24, 'nexity', MARC, 'valide'], [19, 'danone', CLAIRE, 'valide'], [16, 'nexity', MARC, 'valide'], [13, 'valmont', THOMAS, 'greffe'],
    [12, 'nexity', MARC, 'greffe'], [11, 'nexity', JULIE, 'depose'], [8, 'danone', CLAIRE, 'depose'], [7, 'nexity', MARC, 'attente'],
    [5, 'valmont', THOMAS, 'analyse'], [4, 'nexity', MARC, 'analyse'], [2, 'nexity', JULIE, 'recu'], [0.3, 'danone', CLAIRE, 'recu']
  ];
  // Activité plus dense sur les mois passés : un second dossier validé quelques jours après chacun.
  plan.filter(([j, , , st]) => st === 'valide' && j > 40).forEach(([j, c, dep]) => plan.push([j - 3.5, c, dep, 'valide']));
  plan.sort((a, b) => b[0] - a[0]);
  const LIB = { valide: 'Formalité validée', greffe: "En cours d'instruction au greffe", depose: 'Déposé au guichet unique (INPI)', attente: 'Pièces complémentaires demandées', analyse: 'Vérification des pièces', recu: 'Dossier reçu' };
  const ORDRE = ['analyse', 'depose', 'greffe', 'valide'];
  const ilYaH = (j) => new Date(Date.now() - j * 86400000).toISOString();
  plan.forEach(([j, cle, dep, statut], i) => {
    const f = choix[i % choix.length];
    const [denom] = societes[cle][i % societes[cle].length];
    const client = cle === 'nexity' ? { id: 'recCLINEXITY000001', nom: 'Nexity' } : cle === 'danone' ? { id: 'recCLIDANONE000002', nom: 'Danone' } : { id: 'recCLIVALMONT00003', nom: 'Valmont Patrimoine' };
    const duree = 4 + Math.round(alea() * 6);
    const etapes = statut === 'attente' ? ['analyse', 'attente'] : statut === 'recu' ? [] : ORDRE.slice(0, ORDRE.indexOf(statut) + 1);
    const hist = [{ date: ilYaH(j), auteur: dep.nom, texte: `Dossier déposé (${1 + (i % 3)} pièce${i % 3 ? 's' : ''}).` }];
    etapes.forEach((e, k) => hist.push({ date: ilYaH(Math.max(0.05, j - (k + 1) * duree / Math.max(1, etapes.length))), auteur: 'FORMALYS CONSEIL', texte: `Étape : ${LIB[e]}` }));
    const valide = statut === 'valide';
    const ref = `FC-${ilYaH(j).slice(2, 4)}${ilYaH(j).slice(5, 7)}-${Math.floor(alea() * 36 ** 5).toString(36).toUpperCase().padStart(5, 'X')}`;
    const facture = valide && j > 30;
    base.Dossiers.push({ id: `recDEMO${String(i).padStart(12, '0')}`, createdTime: ilYaH(j), fields: {
      'Référence': ref, SIREN: sirenLuhn(), 'Dénomination': denom, 'Code formalité': f.code, 'Formalité': f.libelle, 'Honoraires HT': f.honoraires, Statut: LIB[statut],
      'Client ID': client.id, Client: client.nom, 'Déposant ID': dep.id, 'Déposant': dep.nom, 'Email déposant': dep.email,
      'Déposé le': ilYaH(j), 'Créé le': ilYaH(j), 'Mis à jour le': hist[hist.length - 1].date,
      'Pièces client': [att('[PV / décision] PV de décision.pdf'), att('[Statuts] Statuts à jour.pdf')].slice(0, 1 + (i % 2)),
      ...(valide ? { 'Documents finaux': [att(f.code.startsWith('0') && /RBE/.test(f.libelle) ? '[Extrait RBE] Récépissé RBE.pdf' : '[Kbis] Extrait Kbis.pdf')], 'Frais de greffe': f.code === '19' ? 46.6 : 37.45, "Frais d'annonce légale": /RBE|comptes/.test(f.libelle) ? null : 142 + Math.round(alea() * 60) } : {}),
      ...(['depose', 'greffe', 'valide'].includes(statut) ? { 'N° de dossier INPI': 'J0026' + Math.floor(1e7 + alea() * 9e7) } : {}),
      ...(facture ? { 'N° de facture': `FAC-2026-${String(100 + i).padStart(4, '0')}`, 'Facturé le': ilYaH(j - duree - 2).slice(0, 10) } : {}),
      ...(statut === 'attente' ? { 'Message au client': 'Merci de nous transmettre le PV signé par l\'ensemble des associés.' } : {}),
      'Historique (JSON)': JSON.stringify(hist)
    } });
  });
}

/* ── Fonctions : chemin -> handler, lus depuis leur `config.path` ── */
const routes = new Map();
for (const f of await readdir(join(racine, 'netlify/functions'))) {
  if (!f.endsWith('.js')) continue;
  const mod = await import(pathToFileURL(join(racine, 'netlify/functions', f)));
  [].concat(mod.config && mod.config.path || []).forEach((p) => routes.set(p, mod.default));
}
const portique = (await import('../netlify/edge-functions/portique.js')).default;

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };

async function servirStatique(url) {
  let chemin = url.pathname === '/' ? '/index.html' : url.pathname;
  if (!extname(chemin)) chemin += '.html';
  try {
    const contenu = await readFile(join(racine, decodeURIComponent(chemin)));
    return new Response(contenu, { headers: { 'Content-Type': TYPES[extname(chemin)] || 'application/octet-stream' } });
  } catch (e) { return new Response('Introuvable', { status: 404 }); }
}

http.createServer(async (req, res) => {
  const morceaux = [];
  for await (const m of req) morceaux.push(m);
  const corps = Buffer.concat(morceaux);
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const request = new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : corps });
  let reponse;
  try {
    const fn = routes.get(url.pathname);
    reponse = fn ? await fn(request, {}) : await portique(request, { next: () => servirStatique(url) });
  } catch (e) {
    console.error(e);
    reponse = new Response('Erreur : ' + e.message, { status: 500 });
  }
  const entetes = {};
  reponse.headers.forEach((v, k) => { entetes[k] = v; });
  // En http://localhost, on retire « Secure » pour que le cookie soit accepté partout.
  if (entetes['set-cookie']) entetes['set-cookie'] = entetes['set-cookie'].replace('; Secure', '');
  res.writeHead(reponse.status, entetes);
  res.end(Buffer.from(await reponse.arrayBuffer()));
}).listen(PORT, () => console.log(`Portail FORMALYS (démo locale) : http://localhost:${PORT}\n  julie.lefevre / demo-julie-2026 · sophie.martin / demo-sophie-2026 · admin / demo-admin-2026`));
