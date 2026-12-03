// Menu burger des pages vitrine (mobile) : ouvre/ferme la liste des liens, accessible au clavier.
(function () {
  var nav = document.querySelector('.pub-nav'), liens = document.querySelector('.pub-nav-liens');
  if (!nav || !liens) return;
  liens.id = liens.id || 'menu-liens';
  var b = document.createElement('button');
  b.type = 'button'; b.className = 'pub-burger'; b.setAttribute('aria-expanded', 'false');
  b.setAttribute('aria-controls', liens.id); b.setAttribute('aria-label', 'Ouvrir le menu');
  b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path class="h" d="M4 7h16M4 12h16M4 17h16"/><path class="x" d="M6 6l12 12M18 6L6 18"/></svg>';
  nav.insertBefore(b, liens);
  function etat(ouvert) {
    nav.classList.toggle('menu-ouvert', ouvert);
    b.setAttribute('aria-expanded', ouvert ? 'true' : 'false');
    b.setAttribute('aria-label', ouvert ? 'Fermer le menu' : 'Ouvrir le menu');
  }
  b.addEventListener('click', function () { etat(!nav.classList.contains('menu-ouvert')); });
  liens.addEventListener('click', function (e) { if (e.target.closest('a')) etat(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && nav.classList.contains('menu-ouvert')) { etat(false); b.focus(); } });
  window.addEventListener('resize', function () { if (window.innerWidth > 760) etat(false); });
})();
