/* Gestion des comptes (réservé à l'équipe FORMALYS CONSEIL).
 *
 *   GET   /api/utilisateurs              -> tous les comptes (sans les empreintes de mot de passe)
 *   POST  /api/utilisateurs              -> { prenom, nom, email, clientId, role } : crée le compte,
 *                                           génère un mot de passe provisoire et l'envoie par e-mail
 *   PATCH /api/utilisateurs?id=rec…      -> { actif?, role?, clientId?, reinitialiser?, reinitialiser2fa? }
 *            reinitialiser2fa : à utiliser seulement après avoir vérifié l'identité du
 *            salarié par un autre canal (téléphone, e-mail déjà connu) — désactive sa
 *            double authentification sans preuve de code, pour le cas où il a perdu à
 *            la fois son téléphone et ses codes de secours (voir GUIDE-SUPPORT.md).
 */

import { lister, creer, modifier, obtenir, formuleTexte, TABLES } from './lib/airtable.js';
import { gerer, json, ErreurHttp, exigerSession, lireCorps, versUtilisateur, utilisateurPublic, normaliser, emailValide } from './lib/auth.js';
import { hacherMotDePasse } from '../lib/session.js';
import { envoyerMail } from './lib/smtp.js';
import { mailCreationCompte } from './lib/mails.js';
import { journaliser } from './lib/journal.js';

/* Mot de passe provisoire lisible (pas de caractères ambigus), 12 caractères. */
function motDePasseProvisoire() {
  const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const o = crypto.getRandomValues(new Uint8Array(12));
  const s = Array.from(o, (x) => a[x % a.length]).join('');
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}

async function client(clientId) {
  if (!clientId) return null;
  const rec = await obtenir(TABLES.clients(), clientId);
  if (!rec) throw new ErreurHttp(400, 'client', 'Société cliente introuvable.');
  return { id: rec.id, nom: rec.fields['Nom'] || '' };
}

async function identifiantLibre(prenom, nom) {
  const base = `${normaliser(prenom)}.${normaliser(nom)}`.replace(/^\.|\.$/g, '') || 'utilisateur';
  const existants = new Set((await lister(TABLES.utilisateurs(), { champs: ['Identifiant'] }))
    .map((r) => String(r.fields['Identifiant'] || '').toLowerCase()));
  if (!existants.has(base)) return base;
  for (let i = 2; ; i++) if (!existants.has(base + i)) return base + i;
}

export default gerer(async (request) => {
  const admin = await exigerSession(request, ['admin']);
  const url = new URL(request.url);

  if (request.method === 'GET') {
    const recs = await lister(TABLES.utilisateurs());
    const utilisateurs = recs.map((r) => utilisateurPublic(versUtilisateur(r)))
      .sort((a, b) => (a.clientNom + a.nom).localeCompare(b.clientNom + b.nom, 'fr'));
    return json({ utilisateurs });
  }

  if (request.method === 'POST') {
    const c = await lireCorps(request);
    const prenom = String(c.prenom || '').trim();
    const nom = String(c.nom || '').trim();
    const email = String(c.email || '').trim().toLowerCase();
    const role = ['salarie', 'referent', 'admin'].includes(c.role) ? c.role : 'salarie';
    if (!prenom || !nom) throw new ErreurHttp(400, 'nom', 'Prénom et nom requis.');
    if (!emailValide(email)) throw new ErreurHttp(400, 'email', 'Adresse e-mail invalide : elle sert à envoyer les confirmations de dépôt.');
    if (role !== 'admin' && !c.clientId) throw new ErreurHttp(400, 'client', 'Rattachez le salarié à une société cliente.');
    const doublon = await lister(TABLES.utilisateurs(), { formule: `LOWER({Email})=${formuleTexte(email)}` });
    if (doublon.length) throw new ErreurHttp(409, 'doublon', 'Un compte existe déjà avec cette adresse e-mail.');

    const soc = role === 'admin' ? { id: '', nom: 'FORMALYS CONSEIL' } : await client(c.clientId);
    const mdp = motDePasseProvisoire();
    const rec = await creer(TABLES.utilisateurs(), {
      'Prénom': prenom,
      'Nom': nom,
      'Identifiant': await identifiantLibre(prenom, nom),
      'Email': email,
      'Client ID': soc.id,
      'Client': soc.nom,
      'Rôle': role,
      'Actif': true,
      'Mot de passe (hash)': await hacherMotDePasse(mdp),
      'Mot de passe provisoire': true,
      'Créé le': new Date().toISOString(),
      'Créé par': `${admin.prenom} ${admin.nom}`.trim()
    });
    const u = versUtilisateur(rec);
    const mail = await envoyerMail(mailCreationCompte(u, mdp, false));
    journaliser('compte-cree', { acteur: `${admin.prenom} ${admin.nom}`.trim(), cible: u.id, details: `${u.prenom} ${u.nom} (${u.role})` });
    // Le mot de passe provisoire est renvoyé UNE fois à l'administrateur,
    // pour le transmettre autrement si l'e-mail n'est pas parti.
    return json({ utilisateur: utilisateurPublic(u), motDePasseProvisoire: mdp, mail }, 201);
  }

  if (request.method === 'PATCH') {
    const id = url.searchParams.get('id');
    const rec = id && id.startsWith('rec') ? await obtenir(TABLES.utilisateurs(), id) : null;
    if (!rec) throw new ErreurHttp(404, 'introuvable', 'Compte introuvable.');
    const c = await lireCorps(request);
    const cible = versUtilisateur(rec);
    const champs = {};
    if (typeof c.actif === 'boolean') {
      champs['Actif'] = c.actif;
      journaliser(c.actif ? 'compte-reactive' : 'compte-desactive', { acteur: `${admin.prenom} ${admin.nom}`.trim(), cible: cible.id, details: `${cible.prenom} ${cible.nom}` });
    }
    if (['salarie', 'referent', 'admin'].includes(c.role)) champs['Rôle'] = c.role;
    if (c.clientId !== undefined) {
      const soc = await client(c.clientId);
      champs['Client ID'] = soc ? soc.id : '';
      champs['Client'] = soc ? soc.nom : '';
    }
    let mdp = null;
    if (c.reinitialiser) {
      mdp = motDePasseProvisoire();
      champs['Mot de passe (hash)'] = await hacherMotDePasse(mdp);
      champs['Mot de passe provisoire'] = true;
      journaliser('mot-de-passe-reinitialise', { acteur: `${admin.prenom} ${admin.nom}`.trim(), cible: cible.id, details: `${cible.prenom} ${cible.nom} — par FORMALYS` });
    }
    if (c.reinitialiser2fa) {
      champs['2FA Actif'] = false;
      champs['2FA Secret'] = '';
      champs['2FA Codes de secours (JSON)'] = '';
      journaliser('2fa-desactivee', { acteur: `${admin.prenom} ${admin.nom}`.trim(), cible: cible.id, details: `${cible.prenom} ${cible.nom} — par FORMALYS` });
    }
    const maj = await modifier(TABLES.utilisateurs(), rec.id, champs);
    const u = versUtilisateur(maj);
    const mail = mdp ? await envoyerMail(mailCreationCompte(u, mdp, true)) : null;
    return json({ utilisateur: utilisateurPublic(u), ...(mdp ? { motDePasseProvisoire: mdp, mail } : {}) });
  }

  throw new ErreurHttp(405, 'methode', `Méthode ${request.method} non prise en charge.`);
});

export const config = { path: '/api/utilisateurs' };
