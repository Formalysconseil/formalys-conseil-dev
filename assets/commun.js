/* Utilitaires communs aux pages du portail FORMALYS CONSEIL. */
(function () {
  'use strict';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  async function api(chemin, { methode = 'GET', corps } = {}) {
    if (window.FORMALYS_DEMO) return window.FORMALYS_DEMO.api(chemin, { methode, corps }); // mode démonstration (/demo)
    let r;
    try {
      r = await fetch(chemin, {
        method: methode,
        credentials: 'same-origin',
        headers: corps ? { 'Content-Type': 'application/json' } : {},
        body: corps ? JSON.stringify(corps) : undefined
      });
    } catch (e) {
      throw new Error('Connexion au serveur impossible. Vérifiez votre accès internet puis réessayez.');
    }
    let data = {};
    try { data = await r.json(); } catch (e) { /* réponse vide */ }
    if (r.status === 401 && !/\/api\/connexion$/.test(chemin)) {
      location.href = '/connexion.html?suite=' + encodeURIComponent(location.pathname + location.search);
      throw new Error(data.message || 'Session expirée.');
    }
    if (!r.ok) {
      const e = new Error(data.message || `Erreur ${r.status}`);
      e.code = data.erreur;
      e.statut = r.status;
      throw e;
    }
    return data;
  }

  const euros = (n) => (n == null ? 'Sur devis' : Number(n).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' € HT');
  const date = (iso) => (iso ? new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const dateCourte = (iso) => (iso ? new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '');
  const dateHeure = (iso) => (iso ? new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  const siren = (s) => String(s || '').replace(/\D/g, '').replace(/^(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3');
  const taille = (o) => (o > 1048576 ? (o / 1048576).toFixed(1).replace('.', ',') + ' Mo' : Math.max(1, Math.round(o / 1024)) + ' Ko');

  /* « aujourd'hui », « hier », « il y a 4 jours », puis la date. */
  function depuis(iso) {
    if (!iso) return '';
    const j = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
    if (j <= 0) return "aujourd'hui";
    if (j === 1) return 'hier';
    if (j < 14) return `il y a ${j} jours`;
    return 'le ' + dateCourte(iso);
  }

  function sirenValide(v) {
    const s = String(v || '').replace(/\D/g, '');
    if (!/^\d{9}$/.test(s)) return false;
    if (s === '356000000') return true;
    let t = 0;
    for (let i = 0; i < 9; i++) { let n = +s[8 - i]; if (i % 2) { n *= 2; if (n > 9) n -= 9; } t += n; }
    return t % 10 === 0;
  }

  function fichierEnBase64(fichier) {
    return new Promise((ok, ko) => {
      const lecteur = new FileReader();
      lecteur.onload = () => ok(String(lecteur.result).split(',')[1] || '');
      lecteur.onerror = () => ko(new Error('Lecture du fichier impossible.'));
      lecteur.readAsDataURL(fichier);
    });
  }

  /* Envoi d'une pièce client par morceaux de 3 Mo (jusqu'à 20 Mo) ; progression 0 → 1. */
  function morceauEnBase64(blob) { return fichierEnBase64(blob); }
  async function envoyerPiece({ dossierId, type, fichier, morceau = 3 * 1024 * 1024, progression }) {
    const parties = Math.max(1, Math.ceil(fichier.size / morceau));
    const envoiId = Array.from(crypto.getRandomValues(new Uint8Array(12)), (o) => o.toString(16).padStart(2, '0')).join('');
    let res;
    for (let i = 0; i < parties; i++) {
      const contentBase64 = await morceauEnBase64(fichier.slice(i * morceau, (i + 1) * morceau));
      let essais = 0;
      for (;;) {
        try {
          res = await api('/api/pieces', { methode: 'POST', corps: { dossierId, type, filename: fichier.name, contentType: fichier.type || 'application/octet-stream', contentBase64, envoiId, partie: i, parties, taille: fichier.size } });
          break;
        } catch (e) { if (++essais >= 3 || (e.statut && e.statut < 500)) throw e; await new Promise((r) => setTimeout(r, 800 * essais)); }
      }
      if (progression) progression((i + 1) / parties);
    }
    return res;
  }

  /* Export CSV lisible par Excel en français (séparateur « ; », BOM UTF-8). */
  // Vrai classeur Excel (SpreadsheetML — XML natif d'Excel, aucune dépendance
  // ni build) : les colonnes numériques restent de vrais nombres, triables et
  // sommables dans Excel, pas du texte formaté comme l'était le CSV.
  function telechargerExcel(nom, nomFeuille, entetes, lignes) {
    const xmlEsc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
    const cellule = (v) => (typeof v === 'number' && Number.isFinite(v))
      ? `<Cell><Data ss:Type="Number">${v}</Data></Cell>`
      : `<Cell><Data ss:Type="String">${xmlEsc(v)}</Data></Cell>`;
    const feuille = String(nomFeuille || 'Feuille1').replace(/[[\]*/\\?:]/g, ' ').slice(0, 31);
    const xml = '<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?>'
      + '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">'
      + '<Styles><Style ss:ID="entete"><Font ss:Bold="1"/><Interior ss:Color="#F3EEE3" ss:Pattern="Solid"/></Style></Styles>'
      + `<Worksheet ss:Name="${xmlEsc(feuille)}"><Table>`
      + `<Row ss:StyleID="entete">${entetes.map((e) => `<Cell><Data ss:Type="String">${xmlEsc(e)}</Data></Cell>`).join('')}</Row>`
      + lignes.map((l) => `<Row>${l.map(cellule).join('')}</Row>`).join('')
      + '</Table></Worksheet></Workbook>';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([xml], { type: 'application/vnd.ms-excel' }));
    a.download = nom; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // Limite les appels d'une fonction coûteuse (ex. ré-affichage complet d'une
  // liste à chaque frappe au clavier) à une fois toutes les `ms` millisecondes
  // de silence — évite de reconstruire le tableau à chaque caractère tapé.
  function debounce(fn, ms) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  }
  const nombreFr = (n) => (n == null || n === '' ? '' : String(Math.round(n * 100) / 100).replace('.', ','));

  let minuteurToast;
  function toast(texte, ko) {
    let el = document.querySelector('.toast');
    if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = texte;
    el.classList.toggle('ko', !!ko);
    el.hidden = false;
    clearTimeout(minuteurToast);
    minuteurToast = setTimeout(() => { el.hidden = true; }, ko ? 7000 : 4200);
  }

  /* Éléments pouvant recevoir le focus clavier, pour le piège de focus des panneaux modaux. */
  const SELECTEUR_FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  /* Panneau latéral : ferme sur Échap / clic sur le voile, rend le focus, piège le focus (Tab) à l'intérieur tant qu'il est ouvert. */
  function panneau(html, { onFermer } = {}) {
    const precedent = document.activeElement;
    const voile = document.createElement('div');
    voile.className = 'voile';
    const p = document.createElement('aside');
    p.className = 'panneau';
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-modal', 'true');
    p.innerHTML = html;
    document.body.append(voile, p);
    document.body.style.overflow = 'hidden';
    const fermer = () => {
      voile.remove(); p.remove();
      document.body.style.overflow = '';
      document.removeEventListener('keydown', clavier);
      if (precedent && precedent.focus) precedent.focus();
      if (onFermer) onFermer();
    };
    const clavier = (e) => {
      if (e.key === 'Escape') { fermer(); return; }
      if (e.key !== 'Tab') return;
      const focusables = Array.from(p.querySelectorAll(SELECTEUR_FOCUSABLE)).filter((el) => el.offsetParent !== null);
      if (!focusables.length) return;
      const premier = focusables[0], dernier = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === premier) { e.preventDefault(); dernier.focus(); }
      else if (!e.shiftKey && document.activeElement === dernier) { e.preventDefault(); premier.focus(); }
    };
    document.addEventListener('keydown', clavier);
    voile.addEventListener('click', fermer);
    p.addEventListener('click', (e) => { if (e.target.closest('[data-fermer]')) fermer(); });
    setTimeout(() => { const f = p.querySelector('.fermer'); if (f) f.focus(); }, 30);
    return { el: p, fermer };
  }

  const etapeDe = (d, catalogue) => catalogue.etapes.find((e) => e.id === d.statut) || catalogue.etapes[0];
  const classeEtat = (d) => (d.statut === 'attente' ? 'attente' : d.statut === 'valide' ? 'valide' : d.statut === 'annule' ? 'annule' : '');

  /* Libellés des 5 jalons, et version courte pour les pastilles. */
  const JALONS_LONGS = { 1: 'Dossier reçu', 2: 'Vérification des pièces', 3: 'Déposé au guichet unique INPI', 4: 'Instruction par le greffe', 5: 'Formalité validée' };

  /* Pastilles d'étapes (même principe que la frise du closing AYOMI). */
  function steps(d, catalogue) {
    const etape = etapeDe(d, catalogue);
    return `<div class="steps ${classeEtat(d)}" aria-label="Avancement : ${esc(etape.libelle)}">${catalogue.jalons.map((j) => {
      const c = j.rang < etape.rang ? 'reached' : j.rang === etape.rang ? 'current' : '';
      const lib = c === 'current' && etape.id === 'attente' ? 'Pièce demandée' : j.libelle;
      return `<div class="step ${c}"${c === 'current' ? ' aria-current="step"' : ''}><span class="no">${String(j.rang).padStart(2, '0')}</span>${esc(lib)}</div>`;
    }).join('')}</div>`;
  }

  /* Étiquette d'état courte. */
  function badge(d) {
    const c = d.statut === 'attente' ? 'attente' : d.statut === 'valide' ? 'valide' : d.statut === 'annule' ? 'annule' : d.statut === 'brouillon' ? 'brouillon' : d.statut === 'recu' ? 'recu' : 'cours';
    const lib = d.statut === 'brouillon' ? 'Dépôt non envoyé' : d.statut === 'attente' ? 'Pièce demandée' : d.statutLibelle;
    return `<span class="badge ${c}">${esc(lib)}</span>`;
  }

  /* Étapes verticales du détail, datées d'après l'historique. */
  function etapes(d, catalogue) {
    const etape = etapeDe(d, catalogue);
    const dates = {};
    (d.historique || []).forEach((h) => {
      const m = String(h.texte).match(/^Étape : ([^—]+)/);
      if (m) { const e = catalogue.etapes.find((x) => x.libelle === m[1].trim()); if (e) dates[e.rang] = h.date; }
    });
    dates[1] = dates[1] || d.deposeLe;
    return `<ol class="etapes ${classeEtat(d)}">${catalogue.jalons.map((j) => {
      const c = j.rang < etape.rang || (etape.termine && j.rang === etape.rang) ? 'fait' : j.rang === etape.rang ? 'actuel' : '';
      const libelle = c === 'actuel' && etape.id === 'attente' ? 'Pièces complémentaires demandées' : JALONS_LONGS[j.rang];
      return `<li class="${c}"><span>${esc(libelle)}</span><time>${c && dates[j.rang] ? dateCourte(dates[j.rang]) : ''}</time></li>`;
    }).join('')}</ol>`;
  }

  /* Initiales pour l'avatar (« NEXITY REGIONS » -> « NR »). */
  function initiales(nom) {
    const mots = String(nom || '?').replace(/^(SCI|SAS|SARL|SA|SCCV|EURL)\s+/i, '').split(/[\s-]+/).filter(Boolean);
    return ((mots[0] || '?')[0] + (mots[1] ? mots[1][0] : (mots[0] || '').slice(1, 2))).toUpperCase();
  }

  const extension = (nom) => (String(nom).split('.').pop() || '').slice(0, 4);
  function fichiers(liste) {
    return `<ul class="fichiers">${liste.map((p) => `<li>
      <span class="ico-f" aria-hidden="true">${esc(extension(p.nom))}</span>
      <span class="nom"><b title="${esc(p.nom)}">${esc(p.nom)}</b><small>${esc(p.type)}${p.taille ? ', ' + taille(p.taille) : ''}</small>${p.controle ? (p.controle.etat === 'ok' ? '<em class="controle ok">Conforme</em>' : `<em class="controle ko">À refaire : ${esc(p.controle.motif)}</em>`) : ''}</span>
      <a href="${esc(p.url)}" target="_blank" rel="noopener" download="${esc(p.nom)}">Télécharger</a></li>`).join('')}</ul>`;
  }


  /* Menu des formalités avec recherche. Le <select> d'origine reste la source de
     vérité (masqué) : on le pilote et on écoute ses changements. */
  const sansAccent = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function choixFormalite(select, formalites) {
    const boite = document.createElement('div');
    boite.className = 'combo';
    boite.innerHTML = `<div class="combo-champ"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="6"/><path d="M14 14l4 4"/></svg>
      <input type="text" role="combobox" aria-expanded="false" aria-autocomplete="list" autocomplete="off" placeholder="Rechercher : siège, président, dissolution, comptes…" aria-label="Formalité">
      <button type="button" class="combo-ouvrir" tabindex="-1" aria-label="Afficher toutes les formalités">▾</button></div>
      <div class="combo-liste" role="listbox" hidden></div>`;
    select.hidden = true;
    select.after(boite);
    const input = boite.querySelector('input');
    const liste = boite.querySelector('.combo-liste');
    let visibles = [];
    let actif = -1;
    const prix = (f) => (f.honoraires == null ? 'Sur devis' : euros(f.honoraires).replace(' HT', ''));
    function rendre(q) {
      const mots = sansAccent(q).split(/\s+/).filter(Boolean);
      visibles = formalites.filter((f) => { const h = sansAccent([f.libelle, f.categorie, f.motsCles].join(' ')); return mots.every((m) => h.includes(m)); });
      actif = visibles.length ? 0 : -1;
      if (!visibles.length) { liste.innerHTML = '<p class="combo-vide">Aucune formalité ne correspond. Choisissez « Autre formalité » : nous vous ferons un devis.</p>'; return; }
      let html = ''; let cat = '';
      visibles.forEach((f, i) => {
        if (f.categorie !== cat) { cat = f.categorie; html += `<div class="combo-groupe">${esc(cat)}</div>`; }
        html += `<div class="combo-option" role="option" id="opt-${esc(f.code)}" data-i="${i}" aria-selected="${f.code === select.value}"><span>${esc(f.libelle)}</span><b class="num">${prix(f)}</b></div>`;
      });
      liste.innerHTML = html;
      surligner();
    }
    function surligner() {
      liste.querySelectorAll('.combo-option').forEach((o) => o.classList.toggle('actif', +o.dataset.i === actif));
      const o = liste.querySelector('.combo-option.actif');
      if (o) { o.scrollIntoView({ block: 'nearest' }); input.setAttribute('aria-activedescendant', o.id); }
    }
    function ouvrir() { if (select.disabled) return; rendre(input.value === libelleChoisi() ? '' : input.value); liste.hidden = false; input.setAttribute('aria-expanded', 'true'); boite.classList.add('ouvert'); }
    function fermer() { liste.hidden = true; input.setAttribute('aria-expanded', 'false'); boite.classList.remove('ouvert'); input.value = libelleChoisi(); }
    const libelleChoisi = () => { const f = formalites.find((x) => x.code === select.value); return f ? f.libelle : ''; };
    function choisir(f) { select.value = f.code; select.dispatchEvent(new Event('change')); fermer(); input.blur(); }
    input.addEventListener('focus', () => input.select());
    input.addEventListener('click', () => { if (liste.hidden) ouvrir(); });
    input.addEventListener('input', () => { liste.hidden = false; boite.classList.add('ouvert'); input.setAttribute('aria-expanded', 'true'); rendre(input.value); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (liste.hidden) ouvrir(); else { actif = Math.min(visibles.length - 1, actif + 1); surligner(); } }
      else if (e.key === 'ArrowUp') { e.preventDefault(); actif = Math.max(0, actif - 1); surligner(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (!liste.hidden && visibles[actif]) choisir(visibles[actif]); }
      else if (e.key === 'Escape') { if (!liste.hidden) { e.stopPropagation(); fermer(); } }
    });
    liste.addEventListener('mousedown', (e) => { e.preventDefault(); const o = e.target.closest('.combo-option'); if (o) choisir(visibles[+o.dataset.i]); });
    boite.querySelector('.combo-ouvrir').addEventListener('mousedown', (e) => { e.preventDefault(); if (liste.hidden) { input.focus(); } else fermer(); });
    input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) fermer(); }, 120));
    select.addEventListener('change', () => { if (!liste.hidden) fermer(); input.value = libelleChoisi(); boite.classList.toggle('choisi', !!select.value); });
    const sync = () => { input.disabled = select.disabled; input.value = libelleChoisi(); boite.classList.toggle('choisi', !!select.value); };
    sync();
    return { focus: () => input.focus(), sync };
  }

  const MARQUE = '<img class="mark" src="/assets/logo-clair.png" alt="" width="38" height="38">';

  /* Pictogrammes (trait 1,7 px, grille 24). */
  const ICONES = {
    accueil: '<rect x="3.5" y="3.5" width="7" height="8" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="5" rx="1.6"/><rect x="13.5" y="11.5" width="7" height="9" rx="1.6"/><rect x="3.5" y="14.5" width="7" height="6" rx="1.6"/>',
    dossiers: '<path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2h7.4a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
    documents: '<path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z"/><path d="M14 3.5V8h4.5M9 12.5h6M9 16h6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    compte: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>',
    sortie: '<path d="M14.5 4.5h3a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-3M9.5 16.5 5 12l4.5-4.5M5.5 12h10"/>',
    recherche: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    cloche: '<path d="M6.5 9a5.5 5.5 0 0 1 11 0c0 6 2.5 7.5 2.5 7.5H4S6.5 15 6.5 9"/><path d="M10 19.5a2 2 0 0 0 4 0"/>',
    facture: '<path d="M6 3.5h12v17l-2.5-1.6-2 1.6-1.5-1.6-1.5 1.6-2-1.6L6 20.5z"/><path d="M9 8.5h6M9 12h6M9 15.5h3"/>',
    equipe: '<circle cx="9" cy="8.5" r="3.3"/><path d="M3 19.5a6 6 0 0 1 12 0M15.5 5.2a3.3 3.3 0 0 1 0 6.6M17.5 13.8a6 6 0 0 1 3.5 5.7"/>',
    societe: '<path d="M4.5 20.5v-15a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v15M15.5 9.5h2a2 2 0 0 1 2 2v9M8 7.5h4M8 11h4M8 14.5h4M3 20.5h18"/>',
    export: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    alerte: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.8v5M12 16.2v.01"/>',
    chevron: '<path d="m9.5 6 6 6-6 6"/>',
    horloge: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    coche: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    graphique: '<path d="M4.5 19.5V11M10 19.5V5M15.5 19.5v-6M3 19.5h18"/>',
    calendrier: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.2"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>',
    aide: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3.5" y="13.5" width="4" height="6" rx="1.5"/><rect x="16.5" y="13.5" width="4" height="6" rx="1.5"/>',
    euro: '<path d="M17 6.5a6.5 6.5 0 1 0 0 11M4.5 10.5h9M4.5 13.5h9"/>',
    bloquer: '<circle cx="12" cy="12" r="8.5"/><path d="m6 6 12 12"/>',
    cle: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 7l2 2"/>',
    mail: '<rect x="3.5" y="6" width="17" height="12.5" rx="2"/><path d="m4.5 7.5 7.5 6 7.5-6"/>',
    cadenas: '<rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/>'
  };
  const ico = (nom, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONES[nom] || ''}</svg>`;

  /* Coque : menu latéral repliable sur mobile, date du jour, raccourci « / ». */
  function coque() {
    const app = document.querySelector('.app');
    if (!app) return;
    document.querySelectorAll('[data-ico]').forEach((el) => el.insertAdjacentHTML('afterbegin', ico(el.dataset.ico)));
    const burger = document.querySelector('.burger');
    if (burger) burger.addEventListener('click', () => app.classList.toggle('menu-ouvert'));
    app.addEventListener('click', (e) => { if (e.target === app) app.classList.remove('menu-ouvert'); });
    document.querySelectorAll('.nav [data-vue]').forEach((b) => b.addEventListener('click', () => app.classList.remove('menu-ouvert')));
    const jour = document.getElementById('date-jour');
    if (jour) { const t = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); jour.textContent = t.charAt(0).toUpperCase() + t.slice(1); }
    const champ = document.getElementById('recherche-globale');
    document.addEventListener('keydown', (e) => {
      if (champ && e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !document.querySelector('.panneau, .depot')) { e.preventDefault(); champ.focus(); }
    });
  }

  /* Bascule entre les vues d'une page (data-vue sur le menu, #vue-xxx). */
  function vues(noms, { surChange } = {}) {
    const montrer = (v) => {
      document.querySelectorAll('.nav [data-vue]').forEach((x) => { if (x.dataset.vue === v) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
      noms.forEach((n) => { const el = document.getElementById('vue-' + n); if (el) el.hidden = n !== v; });
      window.scrollTo(0, 0);
      if (surChange) surChange(v);
    };
    document.querySelectorAll('[data-vue]').forEach((b) => b.addEventListener('click', () => montrer(b.dataset.vue)));
    return montrer;
  }

  /* Histogramme vertical : [{ l, v, courant }]. */
  function graduation(max) {
    if (max <= 0) return 4;
    const brut = max / 4;
    const p = Math.pow(10, Math.floor(Math.log10(brut)));
    const pas = [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= brut);
    return pas * 4;
  }
  function histo(points, format = (v) => v, formatAxe = format) {
    const haut = graduation(Math.max(0, ...points.map((p) => p.v)));
    const axe = [4, 3, 2, 1, 0].map((i) => `<span>${esc(formatAxe(haut * i / 4))}</span>`).join('');
    return `<div class="histo" role="img" aria-label="${esc(points.map((p) => `${p.l} : ${format(p.v)}`).join(', '))}">
      <div class="histo-axe">${axe}</div>
      <div class="histo-zone">${points.map((p) => `<div class="histo-col ${p.courant ? 'courant' : ''}">
        <div class="histo-barre" style="height:${haut ? Math.max(1.2, p.v / haut * 100) : 1.2}%"><span class="histo-val">${esc(format(p.v))}</span></div>
        <span class="histo-lib">${esc(p.l)}</span></div>`).join('')}</div></div>`;
  }

  /* Histogramme empilé : [{ l, parts: [v1, v2], courant }], couleurs [c1, c2]. */
  function histoPile(points, couleurs, format = (v) => v) {
    const haut = graduation(Math.max(0, ...points.map((p) => p.parts.reduce((a, b) => a + b, 0))));
    const axe = [4, 3, 2, 1, 0].map((i) => `<span>${esc(format(haut * i / 4))}</span>`).join('');
    return `<div class="histo" role="img" aria-label="${esc(points.map((p) => `${p.l} : ${p.parts.join(' / ')}`).join(', '))}">
      <div class="histo-axe">${axe}</div>
      <div class="histo-zone">${points.map((p) => { const t = p.parts.reduce((a, b) => a + b, 0); return `<div class="histo-col ${p.courant ? 'courant' : ''}">
        <div class="histo-pile" style="height:${haut ? Math.max(1.2, t / haut * 100) : 1.2}%">${p.parts.map((v, i) => `<i style="height:${t ? v / t * 100 : 0}%;background:${couleurs[i]}"></i>`).join('')}<span class="histo-val" style="position:absolute;bottom:calc(${haut ? t / haut * 100 : 0}% + 6px)">${t}</span></div>
        <span class="histo-lib">${esc(p.l)}</span></div>`; }).join('')}</div></div>`;
  }

  /* Tri des colonnes : clic sur l'en-tête (data-tri sur la cellule pour une valeur
     de tri explicite : date ISO, montant). Le tri est réappliqué après chaque rendu. */
  function triable(table) {
    if (!table || table.dataset.triable) return;
    table.dataset.triable = '1';
    const tbody = table.tBodies[0];
    const ths = Array.from(table.tHead.rows[0].cells);
    let etat = null;
    const valeur = (tr, i) => {
      const td = tr.cells[i]; if (!td) return '';
      if (td.dataset.tri !== undefined) return td.dataset.tri;
      return td.textContent.trim();
    };
    const nombre = (v) => { const t = String(v).replace(/[\s\u00a0\u202f€%]/g, '').replace(',', '.'); return /^-?\d+(\.\d+)?$/.test(t) ? parseFloat(t) : null; };
    const appliquer = () => {
      if (!etat) return;
      const lignes = Array.from(tbody.rows).filter((tr) => tr.cells.length > 1);
      if (lignes.length < 2) return;
      lignes.sort((a, b) => {
        const va = valeur(a, etat.i), vb = valeur(b, etat.i);
        const na = nombre(va), nb = nombre(vb);
        const r = na !== null && nb !== null ? na - nb : String(va).localeCompare(String(vb), 'fr', { numeric: true, sensitivity: 'base' });
        return etat.sens * r;
      });
      observateur.disconnect();
      lignes.forEach((tr) => tbody.appendChild(tr));
      observateur.observe(tbody, { childList: true });
    };
    const observateur = new MutationObserver(appliquer);
    observateur.observe(tbody, { childList: true });
    ths.forEach((th, i) => {
      const lib = th.textContent.trim();
      if (!lib || th.querySelector('.sr')) return;
      th.classList.add('triable');
      th.innerHTML = `<button type="button" aria-label="Trier par ${esc(lib)}">${esc(lib)}</button>`;
      th.querySelector('button').addEventListener('click', () => {
        const sens = etat && etat.i === i ? -etat.sens : 1;
        etat = { i, sens };
        ths.forEach((x) => x.removeAttribute('aria-sort'));
        th.setAttribute('aria-sort', sens === 1 ? 'ascending' : 'descending');
        appliquer();
      });
    });
  }

  /* Anneau de répartition : [{ l, n, c }] (c = couleur CSS). */
  function anneau(segments, libelle) {
    const total = segments.reduce((t, s) => t + s.n, 0);
    const R = 52; const C = 2 * Math.PI * R; const ecart = segments.filter((s) => s.n).length > 1 ? 3 : 0;
    let deja = 0;
    const arcs = total ? segments.filter((s) => s.n).map((s) => {
      const long = s.n / total * C;
      const arc = `<circle cx="70" cy="70" r="${R}" fill="none" stroke="${s.c}" stroke-width="14" stroke-dasharray="${Math.max(0, long - ecart)} ${C}" stroke-dashoffset="${-deja}" transform="rotate(-90 70 70)"/>`;
      deja += long; return arc;
    }).join('') : '';
    return `<div class="anneau"><svg viewBox="0 0 140 140" role="img" aria-label="${esc(segments.map((s) => `${s.l} : ${s.n}`).join(', '))}">
      <circle cx="70" cy="70" r="${R}" fill="none" stroke="var(--surface-3)" stroke-width="14"/>${arcs}
      <text x="70" y="70" text-anchor="middle" font-family="Geist, sans-serif" font-size="30" font-weight="600" fill="var(--texte)">${total}</text>
      <text x="70" y="90" text-anchor="middle" font-family="Geist, sans-serif" font-size="11.5" fill="var(--texte-3)">${esc(libelle)}</text></svg>
      <div class="legende">${segments.map((s) => `<div><i style="background:${s.c}"></i>${esc(s.l)}<b>${s.n}</b><small>${total ? Math.round(s.n / total * 100) : 0} %</small></div>`).join('')}</div></div>`;
  }

  /* Jauges horizontales : [{ l, v }]. */
  function jauges(lignes, format = (v) => v, cls = '') {
    const max = Math.max(1, ...lignes.map((x) => x.v));
    return lignes.length ? `<div class="jauges">${lignes.map((x) => `<div><div class="jauge-l"><span title="${esc(x.l)}">${esc(x.l)}</span><b>${esc(format(x.v))}</b></div><div class="jauge ${cls}"><i style="width:${Math.max(3, x.v / max * 100)}%"></i></div></div>`).join('')}</div>`
      : '<div class="vide-bloc">Pas encore de données.</div>';
  }

  /* Fil d'activité tiré de l'historique des dossiers. */
  function activite(dossiers, n = 7) {
    const lignes = [];
    dossiers.forEach((d) => (d.historique || []).forEach((h) => lignes.push({ d, h })));
    lignes.sort((a, b) => String(b.h.date).localeCompare(String(a.h.date)));
    if (!lignes.length) return '<div class="vide-bloc">Aucune activité pour le moment.</div>';
    const ton = (t) => (/validée/.test(t) ? 'vert' : /complémentaires|refaire/.test(t) ? 'ambre' : /déposé/i.test(t) ? 'or' : '');
    const texte = (t) => String(t).replace(/^Étape : /, '').replace(/ — Message : .*/, '');
    return `<ol class="activite">${lignes.slice(0, n).map(({ d, h }) => `<li><time>${esc(depuisCourt(h.date))}</time>
      <div class="fil ${ton(h.texte)}"><b>${esc(d.denomination || 'Dossier')}</b> · ${esc(texte(h.texte))}<div class="sec">${esc(h.auteur)}</div></div></li>`).join('')}</ol>`;
  }
  function depuisCourt(iso) {
    if (!iso) return '';
    const j = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
    if (j <= 0) return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    if (j === 1) return 'Hier';
    if (j < 7) return `Il y a ${j} j`;
    return dateCourte(iso);
  }

  async function deconnexion() {
    try { await api('/api/deconnexion', { methode: 'POST' }); } catch (e) { /* on redirige quoi qu'il arrive */ }
    location.href = '/connexion.html';
  }

  window.F = { ico, coque, vues, histo, histoPile, triable, anneau, jauges, activite, depuisCourt, esc, api, euros, date, dateCourte, dateHeure, depuis, siren, taille, sirenValide, fichierEnBase64, envoyerPiece, telechargerExcel, debounce, nombreFr, toast, panneau, steps, badge, etapes, initiales, fichiers, extension, MARQUE, deconnexion, choixFormalite };
})();
