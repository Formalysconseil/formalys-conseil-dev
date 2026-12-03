/* Assistant du site public : bulle en bas à droite, questions générales (services, tarifs,
   déroulement) et bouton « Parler à un juriste » (nom + e-mail, la conversation est transmise
   à l'équipe). Autonome : styles injectés ici, aucune dépendance. */
(function () {
  'use strict';
  if (document.getElementById('av-bouton')) return;
  var css = '.av-b{position:fixed;right:20px;bottom:20px;z-index:60;width:56px;height:56px;border-radius:50%;border:0;background:#9C6A06;color:#fff;cursor:pointer;box-shadow:0 6px 20px rgba(14,31,57,.28);display:flex;align-items:center;justify-content:center}' +
    '.av-b:hover{background:#835804}.av-b:focus-visible,.av-p button:focus-visible,.av-p input:focus-visible,.av-p textarea:focus-visible{outline:3px solid #0E1F39;outline-offset:2px}' +
    '.av-b svg{width:26px;height:26px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}' +
    '.av-p{position:fixed;right:20px;bottom:88px;z-index:60;width:min(380px,calc(100vw - 32px));max-height:min(560px,calc(100vh - 120px));display:flex;flex-direction:column;background:#fff;border:1px solid #e7e4dd;border-radius:14px;box-shadow:0 14px 44px rgba(14,31,57,.26);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#0E1F39}' +
    '.av-p[hidden]{display:none}.av-t{display:flex;justify-content:space-between;align-items:flex-start;gap:8px;padding:14px 16px;border-bottom:1px solid #e7e4dd}.av-t b{display:block;font-size:15px}.av-t small{color:#44516A;font-size:12.5px}' +
    '.av-x{border:0;background:none;font-size:24px;line-height:1;cursor:pointer;color:#44516A;padding:0 4px}' +
    '.av-m{flex:1;overflow:auto;padding:14px 16px;display:flex;flex-direction:column;gap:10px;min-height:120px}' +
    '.av-g{max-width:88%;padding:9px 12px;border-radius:12px;white-space:pre-wrap;overflow-wrap:anywhere}.av-bot{background:#f4efe4;align-self:flex-start}.av-moi{background:#0E1F39;color:#fff;align-self:flex-end}' +
    '.av-j{margin:0 16px 8px;padding:8px 12px;border:1px solid #9C6A06;border-radius:10px;background:#fff;color:#7a5004;font:inherit;font-weight:600;cursor:pointer}.av-j:hover{background:#fbf6ea}' +
    '.av-f{display:flex;gap:8px;padding:10px;border-top:1px solid #e7e4dd}.av-f input{flex:1;min-width:0;border:1px solid #c9c4b8;border-radius:10px;padding:9px 12px;font:inherit}' +
    '.av-f button,.av-c button{border:0;border-radius:10px;background:#9C6A06;color:#fff;padding:9px 14px;font:inherit;font-weight:600;cursor:pointer}.av-f button:hover,.av-c button:hover{background:#835804}.av-f button[disabled],.av-c button[disabled]{opacity:.6;cursor:default}' +
    '.av-c{padding:12px 16px;border-top:1px solid #e7e4dd;display:flex;flex-direction:column;gap:8px}.av-c[hidden]{display:none}.av-c label{font-size:13px;color:#44516A;display:flex;flex-direction:column;gap:3px}.av-c input,.av-c textarea{border:1px solid #c9c4b8;border-radius:10px;padding:8px 10px;font:inherit}.av-c textarea{min-height:60px;resize:vertical}' +
    '.av-c .av-e{color:#a32121;font-size:13px;margin:0}.av-c .av-l{background:none;color:#44516A;font-weight:400;text-decoration:underline;padding:4px}' +
    '@media (prefers-reduced-motion:no-preference){.av-p{animation:avin .18s ease-out}@keyframes avin{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  var root = document.createElement('div');
  root.innerHTML =
    '<button class="av-b" type="button" id="av-bouton" aria-label="Poser une question à l\'assistant FORMALYS" aria-expanded="false" aria-controls="av-panneau"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-8.5 8.5 8.5 8.5 0 0 1-3.8-.9L3 20l1.1-4.2A8.5 8.5 0 1 1 21 11.5Z"/></svg></button>' +
    '<div class="av-p" id="av-panneau" role="dialog" aria-label="Assistant FORMALYS" hidden>' +
      '<div class="av-t"><div><b>Assistant FORMALYS</b><small>Services, tarifs, déroulement d\'une formalité</small></div><button class="av-x" type="button" id="av-fermer" aria-label="Fermer">×</button></div>' +
      '<div class="av-m" id="av-messages" aria-live="polite"><div class="av-g av-bot">Bonjour, posez-moi vos questions sur nos services, nos tarifs ou le déroulement d\'une formalité. Pour une question précise, un juriste peut vous répondre.</div></div>' +
      '<button class="av-j" type="button" id="av-juriste">Parler à un juriste</button>' +
      '<form class="av-c" id="av-contact" hidden novalidate>' +
        '<label>Votre nom<input id="av-nom" autocomplete="name" maxlength="100"></label>' +
        '<label>Votre e-mail<input id="av-email" type="email" autocomplete="email" maxlength="200"></label>' +
        '<label>Votre question (facultatif)<textarea id="av-question" maxlength="1500"></textarea></label>' +
        '<p class="av-e" id="av-err" role="alert" hidden></p>' +
        '<button type="submit" id="av-envoyer">Envoyer ma demande</button><button type="button" class="av-l" id="av-annuler">Annuler</button>' +
      '</form>' +
      '<form class="av-f" id="av-form"><input id="av-champ" type="text" placeholder="Votre question…" maxlength="500" autocomplete="off" aria-label="Votre question"><button type="submit">Envoyer</button></form>' +
    '</div>';
  document.body.appendChild(root);

  var $ = function (id) { return document.getElementById(id); };
  var bouton = $('av-bouton'), panneau = $('av-panneau'), liste = $('av-messages'), champ = $('av-champ');
  var historique = [], enCours = false;

  function basculer(etat) { panneau.hidden = !etat; bouton.setAttribute('aria-expanded', String(etat)); if (etat) champ.focus(); }
  bouton.addEventListener('click', function () { basculer(panneau.hidden); });
  $('av-fermer').addEventListener('click', function () { basculer(false); bouton.focus(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panneau.hidden) { basculer(false); bouton.focus(); } });

  function ajouter(role, texte) {
    var d = document.createElement('div');
    d.className = 'av-g ' + (role === 'user' ? 'av-moi' : 'av-bot');
    d.textContent = texte; liste.appendChild(d); liste.scrollTop = liste.scrollHeight; return d;
  }
  function appel(url, corps) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.message || 'Une erreur est survenue. Écrivez-nous à contact@formalysconseil.fr.'); return j; }); });
  }

  $('av-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var message = champ.value.trim();
    if (!message || enCours) return;
    champ.value = ''; ajouter('user', message);
    var attente = ajouter('bot', '…'); enCours = true;
    appel('/api/assistant-visiteur', { message: message, historique: historique })
      .then(function (j) { attente.textContent = j.reponse; historique.push({ role: 'user', contenu: message }, { role: 'assistant', contenu: j.reponse }); historique = historique.slice(-8); })
      .catch(function (ex) { attente.textContent = ex.message; })
      .then(function () { enCours = false; liste.scrollTop = liste.scrollHeight; });
  });

  var contact = $('av-contact'), juriste = $('av-juriste');
  juriste.addEventListener('click', function () { contact.hidden = false; juriste.hidden = true; $('av-form').hidden = true; $('av-nom').focus(); });
  function fermerContact() { contact.hidden = true; juriste.hidden = false; $('av-form').hidden = false; }
  $('av-annuler').addEventListener('click', function () { fermerContact(); champ.focus(); });
  contact.addEventListener('submit', function (e) {
    e.preventDefault();
    var err = $('av-err'), envoi = $('av-envoyer'); err.hidden = true; envoi.disabled = true;
    appel('/api/assistant-transfert', { nom: $('av-nom').value, email: $('av-email').value, message: $('av-question').value, historique: historique })
      .then(function () { ajouter('bot', 'Merci, votre demande est transmise. Un juriste vous répond par e-mail très prochainement.'); contact.reset(); fermerContact(); })
      .catch(function (ex) { err.textContent = ex.message; err.hidden = false; })
      .then(function () { envoi.disabled = false; });
  });
})();
