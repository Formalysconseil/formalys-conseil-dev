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

import { lister, creer, modifier, supprimer, obtenir, formuleTexte, TABLES, MAGASIN_DOCUMENTS } from './lib/airtable.js';
import { magasin } from './lib/stockage.js';
import { gerer, json, ErreurHttp, exigerSession, lireCorps, versUtilisateur } from './lib/auth.js';
import { formaliteParCode, etapeParId, provisionPour } from './lib/catalogue.js';
import { emettreFacture, fraisAttendus } from './lib/facturation.js';
import { sirenValide, nettoyerSiren, rechercherSiren } from './lib/siren.js';
import { versDossier, dossierAccessible, entreeHistorique, ajouterHistorique, jsonObjet, CHAMP_CONTROLE, CHAMP_FINAUX } from './lib/modele-dossier.js';
import { envoyerMail, adresseNotificationInterne } from './lib/smtp.js';
import { mailConfirmationDepot, mailNotificationInterne, mailChangementStatut, mailRecapDepot, mailRecapDepotInterne } from './lib/mails.js';
import { notifierWebhook } from './lib/webhook.js';
import { analyserPiece, CHAMP_SUGGESTIONS } from './lib/controle-ia.js';
import { rediger } from './lib/redaction-ia.js';
import { declencherAnalyse } from './analyse-dossier-background.js';

export function nouvelleReference(codeFormalite) {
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
  /* Alerte de volume (vue FORMALYS) : la lecture des dossiers ralentit avec
     leur nombre (≈ 2 s à 1 000, ≈ 5 s à 3 000 ; Netlify coupe à 10 s). Seuils
     d'avertissement pour prévoir l'optimisation (cache/index ou base SQL). */
  const volume = recs.length;
  const alerte = volume >= 1500 ? 'critique' : volume >= 500 ? 'attention' : null;
  return json({ dossiers, limite: recs.length >= PLAFOND_DOSSIERS, ...(u.role === 'admin' && alerte ? { volume, alerte } : {}) });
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

  // Remise partenaire : pourcentage fixé par FORMALYS sur la fiche du client, appliqué aux honoraires du catalogue.
  let remise = 0;
  if (u.clientId && typeof formalite.honoraires === 'number') {
    const fiche = await obtenir(TABLES.clients(), u.clientId).catch(() => null);
    const r = fiche && fiche.fields ? Number(fiche.fields['Remise (%)']) : 0;
    if (Number.isFinite(r) && r > 0 && r <= 50) remise = r;
  }
  const honorairesRemises = typeof formalite.honoraires === 'number' ? Math.round(formalite.honoraires * (100 - remise)) / 100 : formalite.honoraires;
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
    'Honoraires HT': honorairesRemises,
    ...(remise ? { 'Honoraires catalogue HT': formalite.honoraires, 'Remise partenaire (%)': remise } : {}),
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

async function finaliser(rec, u, corps = {}) {
  if (rec.fields['Déposant ID'] !== u.id) throw new ErreurHttp(403, 'droits', 'Seul le déposant peut finaliser ce dépôt.');
  const avant = versDossier(rec);
  if (avant.statut !== 'brouillon') return json({ dossier: avant, mail: { envoye: false, raison: 'déjà finalisé' } });
  if (!avant.pieces.length) throw new ErreurHttp(400, 'pieces', 'Joignez au moins une pièce (PV, statuts…) avant de valider le dépôt.');

  const maintenant = new Date().toISOString();
  const maj = await modifier(TABLES.dossiers(), rec.id, {
    'Statut': etapeParId('recu').libelle,
    'Déposé le': maintenant,
    'Mis à jour le': maintenant,
    ...(provisionPour(avant.codeFormalite) > 0 ? { 'Provision demandée le': maintenant } : {}),
    'Historique (JSON)': ajouterHistorique(rec, entreeHistorique(u, `Dossier déposé (${avant.pieces.length} pièce${avant.pieces.length > 1 ? 's' : ''}).`))
  });
  const d = versDossier(maj);
  // Dépôt groupé (plusieurs formalités d'un coup) : pas de mail par dossier, un seul récapitulatif ensuite (action « recap-depot »).
  if (corps.groupe === true) { await notifierWebhook('dossier.depose', d); await declencherAnalyse(rec.id); return json({ dossier: d, mail: { envoye: false, raison: 'dépôt groupé' } }); }
  const mail = await envoyerMail(mailConfirmationDepot(d));
  const interne = adresseNotificationInterne();
  if (interne) await envoyerMail({ to: interne, ...mailNotificationInterne(d, 'Nouvelle formalité reçue') });
  await notifierWebhook('dossier.depose', d);
  await declencherAnalyse(rec.id);
  return json({ dossier: d, mail });
}

/* Un seul e-mail au client (et une seule alerte interne) pour un dépôt de plusieurs formalités. */
async function recapDepot(u, corps) {
  const ids = [...new Set(Array.isArray(corps.ids) ? corps.ids.map(String) : [])].slice(0, 20);
  if (ids.length < 2) throw new ErreurHttp(400, 'ids', 'Un récapitulatif groupé concerne au moins deux dossiers.');
  const dossiers = [];
  for (const id of ids) {
    const rec = await dossierAccessible(u, id);
    if (rec.fields['Déposant ID'] !== u.id) throw new ErreurHttp(403, 'droits', 'Seul le déposant peut demander ce récapitulatif.');
    const d = versDossier(rec);
    if (d.statut !== 'brouillon') dossiers.push(d);
  }
  if (dossiers.length < 2) throw new ErreurHttp(400, 'ids', 'Les dossiers ne sont pas encore finalisés.');
  const interne = adresseNotificationInterne();
  const [mail, mailInterne] = await Promise.all([
    envoyerMail(mailRecapDepot(dossiers)),
    interne ? envoyerMail({ to: interne, ...mailRecapDepotInterne(dossiers) }) : Promise.resolve({ envoye: false, raison: 'aucune adresse interne' })
  ]);
  console.log(`[depot-groupe] ${dossiers.length} dossiers — mail client : ${mail.envoye ? 'envoyé' : 'NON envoyé (' + mail.raison + ')'} ; alerte interne : ${mailInterne.envoye ? 'envoyée' : 'NON envoyée (' + mailInterne.raison + ')'}`);
  return json({ mail, mailInterne, nombre: dossiers.length });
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

/* Contrôle de plusieurs pièces en un clic (ex. « appliquer les suggestions de l'IA »). */
async function controlerLot(rec, u, corps) {
  const d = versDossier(rec, { admin: true });
  const lot = Array.isArray(corps.pieces) ? corps.pieces.slice(0, 50) : [];
  if (!lot.length) throw new ErreurHttp(400, 'pieces', 'Aucune pièce à contrôler.');
  const controle = jsonObjet(rec.fields[CHAMP_CONTROLE]);
  const maintenant = new Date().toISOString(), refaire = [];
  for (const it of lot) {
    const piece = d.pieces.find((p) => p.id === it.pieceId);
    if (!piece) continue;
    if (it.etat === 'ok') controle[piece.id] = { etat: 'ok', date: maintenant };
    else if (it.etat === 'ko') {
      const motif = String(it.motif || '').trim().slice(0, 500);
      if (!motif) throw new ErreurHttp(400, 'motif', `Indiquez le motif pour « ${piece.type || piece.nom} ».`);
      controle[piece.id] = { etat: 'ko', motif, date: maintenant };
      refaire.push(`${piece.type || piece.nom} — ${motif}`);
    }
  }
  const champs = { [CHAMP_CONTROLE]: JSON.stringify(controle), 'Mis à jour le': maintenant };
  if (refaire.length) champs['Historique (JSON)'] = ajouterHistorique(rec, entreeHistorique(u, `Pièces à refaire : ${refaire.join(' ; ')}`));
  const maj = await modifier(TABLES.dossiers(), rec.id, champs);
  return json({ dossier: versDossier(maj, { admin: true }) });
}

/* Analyse d'une pièce par l'IA : suggestion visible de l'équipe seulement, jamais appliquée seule. */
async function analyserPieceIA(rec, u, corps) {
  const d = versDossier(rec, { admin: true });
  const piece = d.pieces.find((p) => p.id === corps.pieceId);
  if (!piece) throw new ErreurHttp(404, 'piece', 'Pièce introuvable.');
  if (piece.taille > 20 * 1024 * 1024) throw new ErreurHttp(413, 'taille', 'Pièce trop volumineuse pour l\'analyse automatique.');
  const octets = String(piece.id).startsWith('pieces/')
    ? await (await magasin()).get(piece.id, { type: 'arrayBuffer' })
    : await (await magasin(MAGASIN_DOCUMENTS)).get(`${rec.id}/${piece.id}`, { type: 'arrayBuffer' });
  if (!octets) throw new ErreurHttp(404, 'fichier', 'Fichier introuvable.');
  let suggestion;
  try { suggestion = await analyserPiece({ dossier: d, piece, octets }); }
  catch (e) { throw new ErreurHttp(502, 'ia', e.message); }
  const sug = jsonObjet(rec.fields[CHAMP_SUGGESTIONS]);
  sug[piece.id] = suggestion;
  const maj = await modifier(TABLES.dossiers(), rec.id, { [CHAMP_SUGGESTIONS]: JSON.stringify(sug) });
  return json({ dossier: versDossier(maj, { admin: true }), suggestion });
}

/* Émet la facture et, si elle ne peut pas partir toute seule, prévient l'équipe de ce qu'il reste à faire. */
/* Documents définitifs (Kbis…) du dossier, prêts à être joints à un e-mail. */
/* Kbis → « Kbis - Société concernée.pdf » ; les autres pièces gardent leur nom d'origine. */
export function nomPieceFinale(stocke, denomination) {
  const brut = String(stocke || 'document');
  const type = (brut.match(/^\[([^\]]+)\]/) || [])[1];
  const nom = brut.replace(/^\[[^\]]+\]\s*/, '');
  const ext = (nom.match(/\.[A-Za-z0-9]{2,5}$/) || [''])[0];
  const societe = String(denomination || '').replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  return type === 'Kbis' && societe ? `Kbis - ${societe}${ext}` : nom;
}

async function piecesFinalesEnPJ(rec) {
  const pj = [];
  try {
    const m = await magasin(MAGASIN_DOCUMENTS);
    for (const a of (rec.fields[CHAMP_FINAUX()] || [])) {
      const octets = await m.get(`${rec.id}/${a.id}`, { type: 'arrayBuffer' });
      if (octets) pj.push({ filename: nomPieceFinale(a.filename, rec.fields['Dénomination']), contentType: a.type || 'application/octet-stream', base64: Buffer.from(octets).toString('base64') });
    }
  } catch (e) { console.warn('[dossiers] pièces jointes indisponibles :', e.message); }
  return pj;
}

async function facturerAvecAlerte(rec, u, options = {}) {
  let r;
  try { r = await emettreFacture(rec, { ...options, acteur: u.role === 'admin' ? 'FORMALYS CONSEIL' : 'Système' }); }
  catch (e) { console.error('[facture] émission :', e.message); r = { etat: 'erreur', raison: e.message }; }
  const interne = adresseNotificationInterne();
  const alertes = {
    'frais-manquants': 'Formalité validée, mais la facture n\'est PAS partie : renseignez les frais officiels réels (greffe, annonce légale) dans l\'onglet Facturation, puis cliquez sur « Émettre et envoyer la facture ».',
    'honoraires-absents': 'Formalité validée, mais la facture n\'est PAS partie : le dossier n\'a pas d\'honoraires (formalité sur devis). Facturez-la à la main.',
    'mail-non-envoye': 'La facture a été émise mais l\'e-mail au client n\'a PAS pu partir : renvoyez-la depuis l\'onglet Facturation ou contactez le client.',
    'erreur': 'La facture n\'a PAS pu être émise automatiquement (' + (r.raison || 'erreur') + ').'
  };
  if (interne && alertes[r.etat]) {
    const d = versDossier(rec, { admin: true });
    await envoyerMail({ to: interne, subject: `[À traiter] Facture — ${d.denomination || d.reference} (${d.reference})`, text: `${alertes[r.etat]}\n\nDossier : ${d.reference} — ${d.formalite}` }).catch(() => {});
  }
  return r;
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
  // Provision pour frais officiels : l'équipe confirme sa réception (date du jour) ou la retire.
  if (typeof corps.provisionRecue === 'boolean' && corps.provisionRecue !== !!avant.provisionRecueLe) {
    champs['Provision reçue le'] = corps.provisionRecue ? new Date().toISOString().slice(0, 10) : null;
    entree = (entree ? entree + ' — ' : '') + (corps.provisionRecue ? 'Provision reçue' + (avant.provisionEstimee ? ` (${avant.provisionEstimee} € TTC estimés)` : '') : 'Provision : réception retirée');
  }
  // Facture réglée : l'équipe confirme le paiement (date du jour) ou le retire.
  if (typeof corps.facturePayee === 'boolean' && corps.facturePayee !== !!avant.facturePayeeLe) {
    champs['Facture payée le'] = corps.facturePayee ? new Date().toISOString().slice(0, 10) : null;
    entree = (entree ? entree + ' — ' : '') + (corps.facturePayee ? `Facture ${avant.numeroFacture || ''} réglée`.replace('  ', ' ') : 'Facture : paiement retiré');
  }
  if (typeof corps.numeroFacture === 'string') champs['N° de facture'] = corps.numeroFacture.slice(0, 60);
  if ('factureLe' in corps) champs['Facturé le'] = /^\d{4}-\d{2}-\d{2}$/.test(String(corps.factureLe || '')) ? corps.factureLe : null;
  // Valider sans document définitif (Kbis, récépissé…) : le client ne recevrait rien d'utile avec l'e-mail de validation.
  if (nouveauStatut === 'valide' && corps.sansDocument !== true && !avant.documentsFinaux.length) {
    throw new ErreurHttp(400, 'document', "Avant de valider, mettez en ligne le Kbis (ou le document définitif) pour le client : il le recevra avec l'e-mail de validation.");
  }
  // Valider sans frais saisis donnerait une facture fausse (ou pas de facture) : on demande de les renseigner d'abord.
  if (nouveauStatut === 'valide' && !avant.numeroFacture && corps.sansFrais !== true && fraisAttendus(avant)) {
    const eff = (cle, champ, av) => (cle in corps ? champs[champ] : av);
    const saisis = [eff('fraisGreffe', 'Frais de greffe', avant.fraisGreffe), eff('fraisAnnonce', "Frais d'annonce légale", avant.fraisAnnonce), eff('autresFrais', 'Autres frais', avant.autresFrais)];
    if (saisis.every((v) => v == null)) throw new ErreurHttp(400, 'frais', "Avant de valider, renseignez les frais officiels réels (greffe, annonce légale) : la facture part automatiquement avec l'e-mail de validation. Saisissez 0 s'il n'y en a pas.");
  }
  const messageNouveau = typeof corps.messageClient === 'string' && corps.messageClient.trim() && corps.messageClient !== avant.messageClient;
  if (messageNouveau) entree = (entree ? entree + ' — ' : '') + `Message : ${corps.messageClient.trim()}`;
  if (entree) champs['Historique (JSON)'] = ajouterHistorique(rec, entreeHistorique(u, entree));

  const maj = await modifier(TABLES.dossiers(), rec.id, champs);
  const d = versDossier(maj, { admin: true });
  let mail = { envoye: false, raison: 'aucune notification demandée' };
  // Formalité validée : UN SEUL e-mail au client, avec le Kbis et la facture en pièces jointes.
  if (corps.notifier !== false && (nouveauStatut || messageNouveau) && nouveauStatut !== 'valide') {
    mail = await envoyerMail(mailChangementStatut(d, d.statut, messageNouveau ? corps.messageClient.trim() : ''));
  }
  if (nouveauStatut) await notifierWebhook('dossier.statut-modifie', d);
  // Formalité validée : la facture part automatiquement (si les frais réels sont saisis).
  let facture = null;
  if (nouveauStatut === 'valide') {
    const docs = await piecesFinalesEnPJ(maj);
    const texteClient = messageNouveau ? corps.messageClient.trim() : '';
    facture = await facturerAvecAlerte(maj, u, { piecesJointes: docs, message: texteClient });
    if (facture.etat === 'envoyee') mail = { envoye: true, groupe: 'kbis-et-facture' };
    else if (corps.notifier !== false) {
      // La facture n'a pas pu partir (frais, honoraires, déjà émise…) : le client reçoit au moins la validation et le Kbis.
      const msg = mailChangementStatut(d, d.statut, texteClient);
      if (docs.length) msg.attachments = docs;
      mail = await envoyerMail(msg);
    }
  }
  return json({ dossier: facture && facture.dossier ? facture.dossier : d, mail, ...(facture ? { facture: { etat: facture.etat, numero: facture.numero || '' } } : {}) });
}

export default gerer(async (request) => {
  const u = await exigerSession(request);
  const url = new URL(request.url);

  if (request.method === 'GET') return listerDossiers(request, u);
  if (request.method === 'POST') return commencerDepot(request, u);

  const rec = await dossierAccessible(u, url.searchParams.get('id'));

  if (request.method === 'PATCH') {
    const corps = await lireCorps(request);
    if (corps.action === 'finaliser') return finaliser(rec, u, corps);
    if (corps.action === 'recap-depot') return recapDepot(u, corps);
    if (corps.action === 'complement') return complement(rec, u, corps);
    if (corps.action === 'rediger') {
      if (u.role !== 'admin') throw new ErreurHttp(403, 'droits', 'Réservé à FORMALYS CONSEIL.');
      try { return json({ texte: await rediger({ mode: String(corps.mode || ''), dossier: versDossier(rec, { admin: true }), texte: corps.texte }) }); }
      catch (e) { throw new ErreurHttp(502, 'ia', e.message); }
    }
    if (corps.action === 'analyser-dossier') {
      if (u.role !== 'admin') throw new ErreurHttp(403, 'droits', 'Réservé à FORMALYS CONSEIL.');
      if (!process.env.ANTHROPIC_API_KEY) throw new ErreurHttp(502, 'ia', "L'analyse IA n'est pas activée : ajoutez la variable ANTHROPIC_API_KEY dans Netlify.");
      const lance = await declencherAnalyse(rec.id, new URL(request.url).origin);
      if (!lance && process.env.MAIL_MODE !== 'journal') throw new ErreurHttp(502, 'ia', "L'analyse n'a pas pu démarrer : réessayez dans un instant.");
      return json({ lance: true });
    }
    if (corps.action === 'controle-lot') {
      if (u.role !== 'admin') throw new ErreurHttp(403, 'droits', 'Réservé à FORMALYS CONSEIL.');
      return controlerLot(rec, u, corps);
    }
    if (corps.action === 'analyser-piece') {
      if (u.role !== 'admin') throw new ErreurHttp(403, 'droits', 'Réservé à FORMALYS CONSEIL.');
      return analyserPieceIA(rec, u, corps);
    }
    if (corps.action === 'controle-piece') {
      if (u.role !== 'admin') throw new ErreurHttp(403, 'droits', 'Réservé à FORMALYS CONSEIL.');
      return controlerPiece(rec, u, corps);
    }
    if (corps.action === 'facturer') {
      if (u.role !== 'admin') throw new ErreurHttp(403, 'droits', 'Réservé à FORMALYS CONSEIL.');
      // Les frais saisis dans le formulaire sont enregistrés avant d'émettre (pas besoin de cliquer « Enregistrer » d'abord).
      let recAFacturer = rec;
      const fraisSaisis = {};
      for (const [cleCorps, champ] of [['fraisGreffe', 'Frais de greffe'], ['fraisAnnonce', "Frais d'annonce légale"], ['autresFrais', 'Autres frais']]) {
        if (!(cleCorps in corps)) continue;
        const v = corps[cleCorps] === '' || corps[cleCorps] == null ? null : Math.round(Number(String(corps[cleCorps]).replace(',', '.')) * 100) / 100;
        if (v !== null && (!Number.isFinite(v) || v < 0 || v > 100000)) throw new ErreurHttp(400, 'frais', 'Montant de frais invalide.');
        fraisSaisis[champ] = v;
      }
      if (Object.keys(fraisSaisis).length) recAFacturer = await modifier(TABLES.dossiers(), rec.id, { ...fraisSaisis, 'Mis à jour le': new Date().toISOString() });
      const r = await facturerAvecAlerte(recAFacturer, u, { renvoyer: corps.renvoyer === true, sansFrais: corps.sansFrais === true });
      const frais = r.dossier || versDossier(await obtenir(TABLES.dossiers(), rec.id), { admin: true });
      return json({ dossier: frais, facture: { etat: r.etat, numero: r.numero || '' } });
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
