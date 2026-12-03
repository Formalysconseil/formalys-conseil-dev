/* Mode démonstration de l'espace client FORMALYS CONSEIL.
 *
 * Chargé uniquement quand index.html est ouvert avec ?demo=1 (le choix est
 * mémorisé pour l'onglet). Il remplace les appels /api/* par des réponses
 * fictives produites dans le navigateur : aucune donnée réelle n'est lue ni
 * écrite, aucun e-mail n'est envoyé, aucune session n'est créée.
 * Seul /api/catalogue (grille tarifaire publique) est lu pour de bon.
 */
(function () {
  'use strict';
  const JOUR = 86400000;
  const il_y_a = (j, h) => new Date(Date.now() - j * JOUR - (h || 0) * 3600000).toISOString();

  const moi = {
    id: 'demo-u1', prenom: 'Camille', nom: 'Durand', identifiant: 'camille.durand', email: 'camille.durand@atelier-lumiere.example',
    clientId: 'demo-c1', clientNom: 'Atelier Lumière SAS', role: 'referent', actif: true, motDePasseProvisoire: false,
    derniereConnexion: il_y_a(0), creeLe: il_y_a(60)
  };

  const hist = (j, auteur, texte, h) => ({ date: il_y_a(j, h), auteur, texte });
  const F_ = 'FORMALYS CONSEIL';
  const base = { siren: '123456782', denomination: 'ATELIER LUMIÈRE SAS', formeSociale: 'SAS', capitalSocial: 10000, mandataires: ['Président : Camille Durand'],
    clientId: moi.clientId, clientNom: moi.clientNom, deposantId: moi.id, deposantNom: 'Camille Durand', deposantPrenom: 'Camille', deposantEmail: moi.email,
    commentaire: '', messageClient: '', numeroInpi: '', honoraires: null, fraisGreffe: null, fraisAnnonce: null, autresFrais: null, fraisTotal: 0,
    numeroFacture: '', factureLe: '', relances: 0, derniereRelance: '', documentsFinaux: [], piecesARefaire: [] };
  const piece = (id, nom, type, ko) => ({ id, nom, type, taille: 180000 + id.length * 9000, mime: 'application/pdf', date: il_y_a(5), url: '#demo', ...(ko ? { controle: ko } : {}) });
  const ETAT = { brouillon: ['Dépôt en cours', 0], recu: ['Dossier reçu', 15], analyse: ['Vérification des pièces', 35], attente: ['Pièces complémentaires demandées', 35],
    depose: ['Déposé au guichet unique (INPI)', 60], greffe: ["En cours d'instruction au greffe", 80], valide: ['Formalité validée', 100] };
  const mk = (o) => ({ ...base, ...o, statutLibelle: ETAT[o.statut][0], avancement: ETAT[o.statut][1] });

  function jeu() {
    return [
      mk({
        id: 'demo-d1', reference: 'FC-07-2611-A4X2', statut: 'attente', codeFormalite: '10', formalite: 'Transfert de siège (même ressort de greffe)', honoraires: 130,
        creeLe: il_y_a(4), deposeLe: il_y_a(4), misAJourLe: il_y_a(0, 3), commentaire: 'Nouveau siège : 12 rue des Lilas, 75011 Paris.',
        messageClient: 'Merci de nous transmettre le justificatif de jouissance du nouveau siège (bail ou attestation d’hébergement).',
        pieces: [piece('p1', 'PV-transfert-siege.pdf', 'PV / décision'), piece('p2', 'statuts-a-jour.pdf', 'Statuts')],
        historique: [hist(4, 'Camille Durand', 'Dossier déposé.'), hist(3, F_, 'Dossier reçu, vérification en cours.'), hist(0, F_, 'Pièce manquante : justificatif de siège.', 3)]
      }),
      mk({
        id: 'demo-d2', reference: 'FC-07-2611-K9P1', statut: 'greffe', codeFormalite: '07', formalite: 'Augmentation de capital / Reconstitution', honoraires: 130,
        creeLe: il_y_a(12), deposeLe: il_y_a(12), misAJourLe: il_y_a(2), capitalSocial: 10000, numeroInpi: 'A2611-045872',
        fraisGreffe: 42.1, fraisAnnonce: 160, fraisTotal: 202.1,
        pieces: [piece('p3', 'PV-augmentation-capital.pdf', 'PV / décision'), piece('p4', 'attestation-depot-fonds.pdf', 'Attestation de dépôt des fonds')],
        historique: [hist(12, 'Camille Durand', 'Dossier déposé.'), hist(11, F_, 'Dossier reçu.'), hist(9, F_, 'Pièces conformes.'), hist(7, F_, 'Dossier déposé au guichet unique (INPI).'), hist(2, F_, 'Dossier en cours d’instruction au greffe.')]
      }),
      mk({
        id: 'demo-d3', reference: 'FC-01-2609-M3Z7', statut: 'valide', codeFormalite: '01', formalite: 'Immatriculation société commerciale (SARL, SAS, SA…)', honoraires: 155.4,
        creeLe: il_y_a(58), deposeLe: il_y_a(58), misAJourLe: il_y_a(44), numeroInpi: 'A2609-011204', fraisGreffe: 37.45, fraisAnnonce: 190, fraisTotal: 227.45,
        numeroFacture: 'F-2609-0012', factureLe: il_y_a(44),
        pieces: [piece('p5', 'statuts-signes.pdf', 'Statuts'), piece('p6', 'CNI-Camille-Durand.pdf', "Pièce d'identité"), piece('p7', 'justificatif-siege.pdf', 'Justificatif de siège')],
        documentsFinaux: [
          { id: 'f1', nom: 'Kbis-Atelier-Lumiere.pdf', type: 'Kbis', url: '#demo', taille: 142000, mime: 'application/pdf' },
          { id: 'f2', nom: 'Recepisse-de-depot.pdf', type: 'Récépissé de dépôt', url: '#demo', taille: 98000, mime: 'application/pdf' }
        ],
        historique: [hist(58, 'Camille Durand', 'Dossier déposé.'), hist(56, F_, 'Dossier reçu.'), hist(54, F_, 'Pièces conformes.'), hist(50, F_, 'Dossier déposé au guichet unique (INPI).'), hist(44, F_, 'Formalité validée : Kbis et récépissé disponibles.')]
      }),
      mk({
        id: 'demo-d4', reference: 'FC-19-2611-T8Q5', statut: 'analyse', codeFormalite: '19', formalite: 'Dépôt des comptes annuels', honoraires: 75,
        creeLe: il_y_a(1), deposeLe: il_y_a(1), misAJourLe: il_y_a(0, 6),
        pieces: [piece('p8', 'comptes-annuels-2025.pdf', 'Autre')],
        historique: [hist(1, 'Camille Durand', 'Dossier déposé.'), hist(0, F_, 'Dossier reçu, vérification en cours.', 6)]
      })
    ];
  }

  let dossiers = jeu();
  let compteur = 0;
  const refDemo = (code) => `FC-${code}-DEMO-${String(++compteur).padStart(3, '0')}`;
  const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
  const erreur = (statut, message) => { const e = new Error(message); e.statut = statut; return e; };
  const indispo = () => erreur(403, 'Indisponible en mode démonstration : ces réglages sont réservés aux vrais comptes.');
  const rep = (o) => JSON.parse(JSON.stringify(o));

  async function api(chemin, { methode = 'GET', corps } = {}) {
    const url = new URL(chemin, location.origin);
    const p = url.pathname;
    const id = url.searchParams.get('id');
    await attendre(120 + Math.random() * 180);

    if (p === '/api/catalogue') {
      const r = await fetch('/api/catalogue');
      if (!r.ok) throw new Error('Catalogue indisponible.');
      return r.json();
    }
    if (p === '/api/moi') return rep({ utilisateur: moi });

    if (p === '/api/dossiers') {
      if (methode === 'GET') return rep({ dossiers, limite: false });
      if (methode === 'POST') {
        const cat = await (await fetch('/api/catalogue')).json();
        const f = cat.formalites.find((x) => x.code === corps.codeFormalite) || {};
        const d = mk({
          id: 'demo-n' + (++compteur), reference: refDemo(corps.codeFormalite || 'XX'), statut: 'brouillon', codeFormalite: corps.codeFormalite || '',
          formalite: f.libelle || 'Formalité', honoraires: f.honoraires == null ? null : f.honoraires, siren: corps.siren || '',
          denomination: corps.denomination || 'ATELIER LUMIÈRE SAS', commentaire: corps.commentaire || '', creeLe: new Date().toISOString(), pieces: [], historique: []
        });
        dossiers.unshift(d);
        return rep({ dossier: d });
      }
      if (methode === 'PATCH') {
        const d = dossiers.find((x) => x.id === id);
        if (!d) throw erreur(404, 'Dossier introuvable.');
        const now = new Date().toISOString();
        if (corps.action === 'finaliser') {
          Object.assign(d, { statut: 'recu', statutLibelle: ETAT.recu[0], avancement: ETAT.recu[1], deposeLe: now, misAJourLe: now });
          d.historique.push({ date: now, auteur: moi.prenom + ' ' + moi.nom, texte: 'Dossier déposé.' });
          return rep({ dossier: d, mail: { envoye: false } });
        }
        if (corps.action === 'complement') {
          Object.assign(d, { statut: 'analyse', statutLibelle: ETAT.analyse[0], avancement: ETAT.analyse[1], messageClient: '', misAJourLe: now });
          d.historique.push({ date: now, auteur: moi.prenom + ' ' + moi.nom, texte: corps.message ? 'Complément transmis : ' + corps.message : 'Complément transmis.' });
          return rep({ dossier: d });
        }
        return rep({ dossier: d });
      }
      if (methode === 'DELETE') { dossiers = dossiers.filter((x) => x.id !== id); return { ok: true }; }
    }

    if (p === '/api/pieces' && methode === 'POST') {
      const d = dossiers.find((x) => x.id === corps.dossierId);
      if (!d) throw erreur(404, 'Dossier introuvable.');
      if (corps.partie === corps.parties - 1) {
        d.pieces.push({ id: 'dp' + (++compteur), nom: corps.filename, type: corps.type || '', taille: corps.taille || 0, mime: corps.contentType || '', date: new Date().toISOString(), url: '#demo' });
      }
      return rep({ dossier: d, ok: true });
    }

    if (p === '/api/entreprise') {
      const siren = url.searchParams.get('siren') || '';
      return { trouve: true, siren, denomination: 'ATELIER LUMIÈRE SAS', formeJuridique: 'SAS', capital: 10000, actif: true,
        mandataires: [{ qualite: 'Président', nom: 'Camille Durand' }] };
    }

    if (p === '/api/assistant') {
      return { reponse: 'Ceci est une démonstration : l’assistant répond ici avec un message d’exemple. Dans votre espace, il vous aide à choisir la formalité et à préparer vos pièces.' };
    }
    if (p === '/api/assistant-transfert') return { ok: true };
    if (p === '/api/deconnexion') { quitter(); return { ok: true }; }
    throw indispo();
  }

  function quitter() {
    try { sessionStorage.removeItem('fdemo'); } catch (e) { /* sans effet */ }
    location.href = '/decouvrir.html';
  }

  window.FORMALYS_DEMO = { api, quitter };

  /* Bandeau permanent + téléchargements désactivés. */
  function bandeau() {
    const s = document.createElement('style');
    s.textContent = '.demo-bandeau{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9999;display:flex;align-items:center;gap:14px;max-width:calc(100vw - 24px);padding:10px 12px 10px 18px;border-radius:999px;background:#17273D;color:#fff;font:600 14px/1.3 "Source Sans 3",system-ui,sans-serif;box-shadow:0 12px 28px rgba(14,31,57,.35)}'
      + '.demo-bandeau b{color:#E4AE3A}.demo-bandeau button{border:0;border-radius:999px;padding:8px 16px;background:#fff;color:#17273D;font:700 14px "Source Sans 3",system-ui,sans-serif;cursor:pointer;min-height:36px}'
      + '.demo-bandeau a.demo-souscrire{border-radius:999px;padding:8px 16px;background:#E4AE3A;color:#17273D;font:700 14px/1.2 "Source Sans 3",system-ui,sans-serif;text-decoration:none;white-space:nowrap;min-height:36px;display:inline-flex;align-items:center}.demo-bandeau a:focus-visible,.demo-bandeau button:focus-visible{outline:2px solid #E4AE3A;outline-offset:2px}@media(max-width:560px){.demo-bandeau{left:12px;right:12px;bottom:10px;transform:none;max-width:none;justify-content:space-between;border-radius:16px;padding:10px 12px}.demo-bandeau span{font-size:13px}.demo-bandeau button{white-space:nowrap}}';
    document.head.appendChild(s);
    const b = document.createElement('div');
    b.className = 'demo-bandeau'; b.setAttribute('role', 'region'); b.setAttribute('aria-label', 'Mode démonstration');
    b.innerHTML = '<span><b>Mode démo</b> · données fictives, rien n’est enregistré</span><a class="demo-souscrire" href="/souscrire.html">Souscrire</a><button type="button">Quitter la démo</button>';
    b.querySelector('button').addEventListener('click', quitter);
    document.body.appendChild(b);
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href="#demo"], a[download]');
    if (!a) return;
    e.preventDefault();
    if (window.F && F.toast) F.toast('Téléchargement indisponible en démonstration.');
  }, true);
  if (document.body) bandeau(); else document.addEventListener('DOMContentLoaded', bandeau);
})();
