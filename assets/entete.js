// En-tête collant : filet + ombre au défilement.
(function () {
  var e = document.getElementById('entete'); if (!e) return;
  function m() { e.classList.toggle('defile', window.scrollY > 8); }
  window.addEventListener('scroll', m, { passive: true }); m();
})();
