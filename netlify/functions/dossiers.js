/* Dossiers de formalités.
 *
 *   GET    /api/dossiers                 -> dossiers visibles par l'utilisateur
 *                                           (salarié : les siens ; référent : ceux de sa société ;
 *                                            FORMALYS : tous, filtre ?client=recXXX possible)
 *   POST   /api/dossiers                 -> commence un dépôt { siren, denomination?, codeFormalite, commentaire? }
 *                                           (statut « Dépôt en cours », pièces envoyées ensuite via /api/pieces)
 *   PATCH  /api/dossiers?id=rec…         -> selon { action } :
 *            finaliser   (déposant)  : clôt le dépôt -> « Dossier reçu » + mail de confirmation
 *            complement  (client)    : « j'ai transmis les pièces demandées » -> repasse en vérification
 *            mettre-a-jour (FORMALYS): statut, message au client, n° INPI, note interne (+ mail au client)
 *   DELETE /api/dossiers?id=rec…         -> supprime un dépôt non finalisé (ou tout dossier pour FORMALYS)
 */

import { lister, creer, modifier, supprimer, obtenir, formuleTexte, TABLES } from './lib/airtable.js';
import { gerer, json, ErreurHttp, exigerSession, lireCorps, versUtilisateur } from './lib/auth.js';
import { formaliteParCode, etapeParId } from './lib/catalogue.js';
import { sirenValide, nettoyerSiren, rechercherSiren } from './lib/siren.js';
import { versDossier, dossierAccessible, entreeHistorique, ajouterHistorique, jsonObjet, CHAMP_CONTROLE } from './lib/modele-dossier.js';
import { envoyerMail, adresseNotificationInterne } from './lib/smtp.js';
import { mailConfirmationDepot, mailNotificationInterne, mailChangementStatut } from './lib/mails.js';
import { notifierWebhook } from './lib/webhook.js';

function nouvelleReference(codeFormalite) {
  const d = new Date();
  const aamm = String(d.getFullYear()).slice(2) + String(d.getMonth() + 1).padStart(2, '0');
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans 0/O/1/I, lisible au téléphone
  const alea = Array.from(crypto.getRandomValues(new Uint8Array(4)), (o) => alphabet[o % alphabet.length]).join('');
  const code = String(codeFormalite || '').toUpperCase() || 'XX';
  return `FC-${code}-${aamm}-${alea}`;
}

async function listerDossiers(request, u) {
  const url = new URL(request.url);
  let formule;
  if (u.role === 'admin') {
    const client = url.searchParams.get('client');
    formule = client ? `{Client ID}=${formuleTexte(client)}` : undefined;
  } else if (u.role === 'referent') {
    formule = `{Client ID}=${formuleTexte(u.clientId || '—')}`;
  } else {
    formule = `{Déposant ID}=${formuleTexte(u.id)}`;
  }
  // Garde-fou de performance : même sans filtre (vue FORMALYS « tous »), on
  // ne charge jamais une liste illimitée en mémoire ni dans la réponse HTTP.
  // Le plafond est volontairement très au-dessus du volume actuel ; `limite`
  // permet au front d'avertir plutôt que de dégrader silencieusement le
  // temps de réponse si le portail grossit beaucoup plus que prévu.
  const PLAFOND_DOSSIERS = 3000;
  const recs = await lister(TABLES.dossiers(), { formule, maxRecords: PLAFOND_DOSSIERS });
  const dossiers = recs.map((r) => versDossier(r, { admin: u.role === 'admin' }))
    .sort((a, b) => String(b.deposeLe || b.creeLe).localeCompare(String(a.deposeLe || a.creeLe)));
  return json({ dossiers, limite: recs.length >= PLAFOND_DOSSIERS });
}

async function commencerDepot(request, u) {
  const corps = await lireCorps(request);
  const formalite = formaliteParCode(corps.codeFormalite);
  if (!formalite) throw new ErreurHttp(400, 'formalite', 'Merci de choisir la formalité dans la liste.');

  const siren = nettoyerSiren(corps.siren);
  let denomination = String(corps.denomination || '').trim();
  let officiel = null;
  if (formalite.creation) {
    // Immatriculation : la société n'existe pas encore, donc pas de SIREN.
    if (!denomination) throw new ErreurHttp(400, 'denomination', 'Indiquez la dénomination de la société à immatriculer.');
  } else {
    if (!sirenValide(siren)) throw new ErreurHttp(400, 'siren', 'SIREN invalide : 9 chiffres attendus (clé de contrôle incorrecte).');
    officiel = await rechercherSiren(siren);
    if (officiel && officiel.denomination) denomination = officiel.denomination;
  }

  const maintenant = new Date().toISOString();
  const rec = await creer(TABLES.dossiers(), {
    'Référence': nouvelleReference(formalite.code),
    'SIREN': formalite.creation ? (siren || '') : siren,
    'Dénomination': denomination,
    // Fiche société relevée au registre au moment du dépôt (jamais saisie par le client).
    'Forme sociale': officiel ? officiel.formeJuridique : null,
    'Capital social': officiel && typeof officiel.capital === 'number' ? officiel.capital : null,
    'Mandataires sociaux': officiel && officiel.mandataires.length ? officiel.mandataires.map((m) => `${m.qualite} : ${m.nom}`).join('\n') : null,
    'Code formalité': formalite.code,
    'Formalité': formalite.libelle,
    'Honoraires HT': formalite.honoraires,
    'Statut': etapeParId('brouillon').libelle,
    'Client ID': u.clientId || '',
    'Client': u.clientNom || '',
    'Déposant ID': u.id,
    'Déposant': `${u.prenom} ${u.nom}`.trim(),
    'Email déposant': u.email,
    'Commentaire client': String(corps.commentaire || '').slice(0, 5000),
    'Créé le': maintenant,
    'Mis à jour le': maintenant,
    'Historique (JSON)': JSON.stringify([])
  });
  const d = versDossier(rec, { admin: u.role === 'admin' });
  await notifierWebhook('dossier.cree', d);
  return json({ dossier: d }, 201);
}

async function finaliser(rec, u) {
  if (rec.fields['Déposant ID'] !== u.id) throw new ErreurHttp(403, 'droits', 'Seul le déposant peut finaliser ce dépôt.');
  const avant = versDossier(rec);
  if (avant.statut !== 'brouillon') return json({ dossier: avant, mail: { envoye: false, raison: 'déjà finalisé' } });
  if (!avant.pieces.length) throw new ErreurHttp(400, 'pieces', 'Joignez au moins une pièce (PV, statuts…) avant de valider le dépôt.');

  const maintenant = new Date().toISOString();
  const maj = await modifier(TABLES.dossiers(), rec.id, {
    'Statut': etapeParId('recu').libelle,
    'Déposé le': maintenant,
    'Mis à jour le': maintenant,
    'Historique (JSON)': ajouterHistorique(rec, entreeHistorique(u, `Dossier déposé (${avant.pieces.length} pièce${avant.pieces.length > 1 ? 's' : ''}).`))
  });
  const d = versDossier(maj);
  const mail = await envoyerMail(mailConfirmationDepot(d));
  const interne = adresseNotificationInterne();
  if (interne) await envoyerMail({ to: interne, ...mailNotificationInterne(d, 'Nouvelle formalité reçue') });
  await notifierWebhook('dossier.depose', d);
  return json({ dossier: d, mail });
}

async function complement(rec, u, corps) {
  const avant = versDossier(rec);
  const message = String(corps.message || '').trim().slice(0, 5000);
  const champs = {
    'Mis à jour le': new Date().toISOString(),
    'Historique (JSON)': ajouterHistorique(rec, entreeHistorique(u, message ? `Complément transmis : ${message}` : 'Pièces complémentaires transmises.'))
  };
  if (avant.statut === 'attente') { champs['Statut'] = etapeParId('analyse').libelle; champs['Relances'] = 0; }
  const maj = await modifier(TABLES.dossiers(), rec.id, champs);
  const d = versDossier(maj);
  const interne = adresseNotificationInterne();
  if (interne) {
    const m = mailNotificationInterne(d, 'Complément transmis par le client');
    if (message) m.text = `Message du client :\n${message}\n\n` + m.text;
    await envoyerMail({ to: interne, ...m });
  }
  return json({ dossier: d });
}

/* FORMALYS marque une pièce « conforme » ou « à refaire » (avec motif), ou retire la marque. */
async function controlerPiece(rec, u, corps) {
  const d = versDossier(rec, { admin: true });
  const piece = d.pieces.find((p) => p.id === corps.pieceId);
  if (!piece) throw new ErreurHttp(404, 'piece', 'Pièce introuvable.');
  const controle = jsonObjet(rec.fields[CHAMP_CONTROLE]);
  const motif = String(corps.motif || '').trim().slice(0, 500);
  if (corps.etat === 'ok') controle[piece.id] = { etat: 'ok', date: new Date().toISOString() };
  else if (corps.etat === 'ko') {
    if (!motif) throw new ErreurHttp(400, 'motif', 'Indiquez ce qui ne va pas, pour que le client sache quoi corriger.');
    controle[piece.id] = { etat: 'ko', motif, date: new Date().toISOString() };
  } else delete controle[piece.id];
  const champs = { [CHAMP_CONTROLE]: JSON.stringify(controle), 'Mis à jour le': new Date().toISOString() };
  if (corps.etat === 'ko') champs['Historique (JSON)'] = ajouterHistorique(rec, entreeHistorique(u, `Pièce à refaire : ${piece.type || piece.nom} — ${motif}`));
  const maj = await modifier(TABLES.dossiers(), rec.id, champs);
  return json({ dossier: versDossier(maj, { admin: true }) });
}

async function mettreAJour(rec, u, corps) {
  const avant = versDossier(rec, { admin: true });
  const champs = { 'Mis à jour le': new Date().toISOString() };
  let entree = null;
  const nouveauStatut = corps.statut && corps.statut !== avant.statut ? corps.statut : null;
  if (nouveauStatut) {
    const etape = etapeParId(nouveauStatut);
    if (!etape || etape.id === 'brouillon') throw new ErreurHttp(400, 'statut', 'Statut inconnu.');
    champs['Statut'] = etape.libelle;
    champs['Relances'] = 0; // nouvelle étape : le compteur de relances repart de zéro
    entree = `Étape : ${etape.libelle}`;
  }
  if (typeof corps.messageClient === 'string') champs['Message au client'] = corps.messageClient.slice(0, 5000);
  if (typeof corps.noteInterne === 'string') champs['Note interne'] = corps.noteInterne.slice(0, 10000);
  if (typeof corps.numeroInpi === 'string') champs['N° de dossier INPI'] = corps.numeroInpi.slice(0, 100);
  if ('assigneId' in corps) {
    const id = String(corps.assigneId || '').trim();
    let nomAssigne = '';
    if (id) {
      // Le nom affiché vient de la fiche Utilisateurs elle-même (jamais de ce que le
      // navigateur a envoyé) : un id inexistant ou périmé est rejeté plutôt que stocké.
      const recAssigne = await obtenir(TABLES.utilisateurs(), id).catch(() => null);
      const assigne = recAssigne ? versUtilisateur(recAssigne) : null;
      if (!assigne) throw new ErreurHttp(400, 'assigne', "Ce collaborateur n'existe pas ou plus.");
      nomAssigne = `${assigne.prenom} ${assigne.nom}`.trim().slice(0, 150);
    }
    champs['Assigné à ID'] = id;
    champs['Assigné à'] = nomAssigne;
    if (id !== (avant.assigneId || '')) entree = (entree ? entree + ' — ' : '') + (id ? `Assigné à ${nomAssigne}` : 'Assignation retirée');
  }
  // Facturation : frais officiels réellement engagés, n° et date de facture.
  const somme = (v) => (v === '' || v == null ? null : Math.round(Number(String(v).replace(',', '.')) * 100) / 100);
  for (const [cleCorps, champ] of [['fraisGreffe', 'Frais de greffe'], ['fraisAnnonce', "Frais d'annonce légale"], ['autresFrais', 'Autres frais']]) {
    if (cleCorps in corps) {
      const v = somme(corps[cleCorps]);
      if (v !== null && (!Number.isFinite(v) || v < 0 || v > 100000)) throw new ErreurHttp(400, 'frais', 'Montant de frais invalide.');
      champs[champ] = v;
    }
  }
  if (typeof corps.numeroFacture === 'string') champs['N° de facture'] = corps.numeroFacture.slice(0, 60);
  if ('factureLe' in corps) champs['Facturé le'] = /^\d{4}-\d{2}-\d{2}$/.test(String(corps.factureLe || '')) ? corps.factureLe : null;
  const messageNouveau = typeof corps.messageClient === 'string' && corps.messageClient.trim() && corps.messageClient !== avant.messageClient;
  if (messageNouveau) entree = (entree ? entree + ' — ' : '') + `Message : ${corps.messageClient.trim()}`;
  if (entree) champs['Historique (JSON)'] = ajouterHistorique(rec, entreeHistorique(u, entree));

  const maj = await modifier(TABLES.dossiers(), rec.id, champs);
  const d = versDossier(maj, { admin: true });
  let mail = { envoye: false, raison: 'aucune notification demandée' };
  if (corps.notifier !== false && (nouveauStatut || messageNouveau)) {
    mail = await envoyerMail(mailChangementStatut(d, d.statut, messageNouveau ? corps.messageClient.trim() : ''));
  }
  if (nouveauStatut) await notifierWebhook('dossier.statut-modifie', d);
  return json({ dossier: d, mail });
}

export default gerer(async (request) => {
  const u = await exigerSession(request);
  const url = new URL(request.url);

  if (request.method === 'GET') return listerDossiers(request, u);
  if (request.method === 'POST') return commencerDepot(request, u);

  const rec = await dossierAccessible(u, url.searchParams.get('id'));

  if (request.method === 'PATCH') {
    const corps = await lireCorps(request);
    if (corps.action === 'finaliser') return finaliser(rec, u);
    if (corps.action === 'complement') return complement(rec, u, corps);
    if (corps.action === 'controle-piece') {
      if (u.role !== 'admin') throw new ErreurHttp(403, 'droits', 'Réservé à FORMALYS CONSEIL.');
      return controlerPiece(rec, u, corps);
    }
    if (corps.action === 'mettre-a-jour') {
      if (u.role !== 'admin') throw new ErreurHttp(403, 'droits', 'Réservé à FORMALYS CONSEIL.');
      return mettreAJour(rec, u, corps);
    }
    throw new ErreurHttp(400, 'action', 'Action inconnue.');
  }

  if (request.method === 'DELETE') {
    const d = versDossier(rec);
    if (u.role !== 'admin' && !(d.statut === 'brouillon' && d.deposantId === u.id)) {
      throw new ErreurHttp(403, 'droits', 'Un dossier déjà déposé ne peut plus être supprimé — contactez FORMALYS CONSEIL pour l\'annuler.');
    }
    await supprimer(TABLES.dossiers(), rec.id);
    return json({ supprime: rec.id });
  }

  throw new ErreurHttp(405, 'methode', `Méthode ${request.method} non prise en charge.`);
});

export const config = { path: '/api/dossiers' };
