'use strict';
/* ─────────────────────────────────────────────────────────────────────────
   Compression automatique des pièces jointes, côté navigateur.

   Objectif : réduire les photos et les PDF scannés trop lourds *avant*
   qu'ils ne heurtent la limite de 20 Mo par pièce, sans jamais toucher à
   un document officiel natif (statuts, formulaires signés…) dont le texte
   est sélectionnable — ces fichiers-là sont laissés strictement intacts.

   Principe de sécurité : en cas de doute, d'erreur, ou si le résultat
   n'apporte pas de gain réel, on retombe toujours sur le fichier d'origine.
   Rien n'est jamais perdu ou dégradé silencieusement.

   Les bibliothèques pdf.js et pdf-lib (≈2,3 Mo à elles deux) ne sont
   chargées que la première fois qu'un PDF a réellement besoin d'être
   examiné, pour ne pas alourdir le chargement de la page pour tout le
   monde (la plupart des pièces déposées sont déjà sous la limite).
   ───────────────────────────────────────────────────────────────────── */
(function () {
  const SEUIL_IMAGE = 2 * 1024 * 1024;      // au-delà, on retente une image
  const SEUIL_PDF = 4 * 1024 * 1024;        // au-delà, on examine un PDF
  const DIMENSION_MAX = 2200;               // plus grand côté, en pixels
  const QUALITE_JPEG = 0.82;
  const QUALITE_JPEG_PDF = 0.75;
  const RENDU_PDF_ECHELLE = 2;              // résolution de rendu des pages scannées

  let chargementPdfLibs = null;

  function chargerScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error(`Impossible de charger ${src}`));
      document.head.appendChild(s);
    });
  }

  // Charge pdf.js + pdf-lib une seule fois, en parallèle, au premier besoin.
  function assurerLibsPdf() {
    if (!chargementPdfLibs) {
      chargementPdfLibs = Promise.all([
        chargerScript('/assets/vendor/pdf.min.js').then(() => {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = '/assets/vendor/pdf.worker.min.js';
        }),
        chargerScript('/assets/vendor/pdf-lib.min.js')
      ]).catch((e) => { chargementPdfLibs = null; throw e; });
    }
    return chargementPdfLibs;
  }

  function nouveauNomCompresse(nom) {
    return nom.replace(/\.(pdf|jpe?g|png)$/i, '') + '-compresse.jpg';
  }

  /* ─────────── Images (JPG / PNG) : redimension + réencodage JPEG ───────
     Décodage via createImageBitmap(Blob) plutôt que <img src="blob:...">     :
     évite toute dépendance à la politique CSP img-src (qui n'autorise pas
     forcément les URL blob:) — createImageBitmap travaille directement sur
     le Blob, sans passer par une URL ni par le DOM. */
  async function comprimerImage(file) {
    const bitmap = await createImageBitmap(file).catch(() => { throw new Error('image illisible'); });
    try {
      const ratio = Math.min(1, DIMENSION_MAX / Math.max(bitmap.width, bitmap.height));
      const largeur = Math.max(1, Math.round(bitmap.width * ratio));
      const hauteur = Math.max(1, Math.round(bitmap.height * ratio));
      const toile = document.createElement('canvas');
      toile.width = largeur; toile.height = hauteur;
      const ctx = toile.getContext('2d');
      // Fond blanc : un PNG transparent réencodé en JPEG ne doit pas devenir noir.
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, largeur, hauteur);
      ctx.drawImage(bitmap, 0, 0, largeur, hauteur);
      const blob = await new Promise((resolve) => toile.toBlob(resolve, 'image/jpeg', QUALITE_JPEG));
      if (!blob) throw new Error('réencodage impossible');
      return new File([blob], nouveauNomCompresse(file.name), { type: 'image/jpeg' });
    } finally {
      bitmap.close();
    }
  }

  /* ─────────── PDF : on ne touche qu'à un document qui est un scan ────── */

  // Un PDF est considéré « scanné » si aucune de ses pages ne porte de
  // texte réel et exploitable (quelques caractères épars — artefacts d'OCR
  // ou de métadonnées — ne comptent pas comme du texte natif).
  async function estPdfScanne(pdfjsDoc) {
    const SEUIL_CARACTERES_PAR_PAGE = 20;
    for (let i = 1; i <= pdfjsDoc.numPages; i++) {
      const page = await pdfjsDoc.getPage(i);
      const contenu = await page.getTextContent();
      const texte = contenu.items.map((it) => it.str || '').join('').trim();
      if (texte.length > SEUIL_CARACTERES_PAR_PAGE) return false;
    }
    return true;
  }

  async function rasteriserPage(pdfjsDoc, numero) {
    const page = await pdfjsDoc.getPage(numero);
    const viewport = page.getViewport({ scale: RENDU_PDF_ECHELLE });
    const toile = document.createElement('canvas');
    toile.width = viewport.width;
    toile.height = viewport.height;
    const ctx = toile.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, toile.width, toile.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    const blob = await new Promise((resolve) => toile.toBlob(resolve, 'image/jpeg', QUALITE_JPEG_PDF));
    if (!blob) throw new Error('rendu de page impossible');
    return { blob, largeur: toile.width, hauteur: toile.height };
  }

  async function comprimerPdf(file) {
    await assurerLibsPdf();
    const tampon = await file.arrayBuffer();
    // pdf.js consomme le buffer : on en garde une copie pour pdf-lib / le secours.
    const copie = tampon.slice(0);
    const pdfjsDoc = await window.pdfjsLib.getDocument({ data: tampon }).promise;

    if (!(await estPdfScanne(pdfjsDoc))) {
      // Du texte natif : surtout ne pas rasteriser, on garde le fichier intact.
      return null;
    }
    if (pdfjsDoc.numPages > 60) {
      // Garde-fou : un trop grand nombre de pages rendrait l'opération trop
      // lente côté navigateur sans bénéfice sûr ; on laisse le fichier tel quel.
      return null;
    }

    const { PDFDocument } = window.PDFLib;
    const nouveauPdf = await PDFDocument.create();
    for (let i = 1; i <= pdfjsDoc.numPages; i++) {
      const { blob, largeur, hauteur } = await rasteriserPage(pdfjsDoc, i);
      const octets = new Uint8Array(await blob.arrayBuffer());
      const image = await nouveauPdf.embedJpg(octets);
      const page = nouveauPdf.addPage([largeur, hauteur]);
      page.drawImage(image, { x: 0, y: 0, width: largeur, height: hauteur });
    }
    const octetsFinaux = await nouveauPdf.save();
    void copie; // conservé pour un éventuel diagnostic, non réutilisé ici
    return new File([octetsFinaux], nouveauNomCompresse(file.name), { type: 'application/pdf' });
  }

  /* ─────────── Point d'entrée unique ─────── */

  // Essaie de réduire un fichier ; retombe toujours, silencieusement, sur
  // l'original en cas d'échec, de doute ou d'absence de gain réel.
  // Retourne { file, compresse: bool, avant, apres }.
  async function comprimerSiUtile(file) {
    const ext = file.name.split('.').pop().toLowerCase();
    try {
      if ((ext === 'jpg' || ext === 'jpeg' || ext === 'png') && file.size > SEUIL_IMAGE) {
        const resultat = await comprimerImage(file);
        if (resultat.size < file.size * 0.9) {
          return { file: resultat, compresse: true, avant: file.size, apres: resultat.size };
        }
      } else if (ext === 'pdf' && file.size > SEUIL_PDF) {
        const resultat = await comprimerPdf(file);
        if (resultat && resultat.size < file.size * 0.9) {
          return { file: resultat, compresse: true, avant: file.size, apres: resultat.size };
        }
      }
    } catch (e) {
      // On ne bloque jamais un dépôt pour un échec de compression : le
      // fichier d'origine reste utilisable, tel quel.
      console.warn('Compression ignorée pour', file.name, '—', e.message);
    }
    return { file, compresse: false, avant: file.size, apres: file.size };
  }

  window.F = window.F || {};
  window.F.comprimerSiUtile = comprimerSiUtile;
})();
