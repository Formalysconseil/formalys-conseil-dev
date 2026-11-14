import pathlib

p = pathlib.Path('assets/app.css')
t = p.read_text()

# 1) Lien légal dans la barre latérale (manquant)
old1 = ".cote-pied { margin-top: auto; padding-top: 18px; }"
assert t.count(old1) == 1, f"old1 count = {t.count(old1)}"
new1 = old1 + """
.pied-legal-cote { margin: 14px 2px 0; font-size: 11.5px; color: var(--texte-3); }
.pied-legal-cote a { color: var(--texte-3); }
.pied-legal-cote a:hover { color: var(--or-clair); }"""
t = t.replace(old1, new1)

# 2) Widget assistant (manquant)
old2 = ".toast.ko::before { background: var(--rouge); }"
assert t.count(old2) == 1, f"old2 count = {t.count(old2)}"
new2 = old2 + """

/* ───────────── Assistant conversationnel ───────────── */
.assistant-widget { position: fixed; z-index: 85; right: 24px; bottom: 24px; }
.assistant-bouton {
  width: 54px; height: 54px; border-radius: 50%; border: 0; cursor: pointer;
  background: var(--encre); color: #f3e6cc; box-shadow: var(--ombre);
  display: grid; place-items: center; transition: transform .15s ease;
}
.assistant-bouton:hover { transform: scale(1.05); }
.assistant-bouton .ico { width: 24px; height: 24px; }
.assistant-panneau {
  position: absolute; right: 0; bottom: 66px; width: min(380px, calc(100vw - 48px));
  height: min(520px, calc(100vh - 140px)); display: flex; flex-direction: column;
  background: var(--surface); border: 1px solid var(--filet-2); border-radius: var(--r-panneau);
  box-shadow: var(--ombre); overflow: hidden; animation: apparait .16s ease;
}
.assistant-tete { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 14px 16px; background: var(--encre); color: #fff; flex: none; }
.assistant-tete b { display: block; font-size: 14px; }
.assistant-tete small { display: block; margin-top: 2px; font-size: 11.5px; color: var(--texte-3); }
.assistant-tete .fermer { background: none; border: 0; color: inherit; font-size: 20px; line-height: 1; cursor: pointer; padding: 2px 6px; }
.assistant-messages { flex: 1; overflow-y: auto; padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; }
.assistant-msg { max-width: 86%; padding: 9px 12px; border-radius: 12px; font-size: 13.5px; line-height: 1.5; white-space: pre-wrap; }
.assistant-msg-bot { align-self: flex-start; background: var(--surface-2); color: var(--texte); border-bottom-left-radius: 4px; }
.assistant-msg-moi { align-self: flex-end; background: var(--or-fond); color: var(--texte); border-bottom-right-radius: 4px; }
.assistant-msg-attente { color: var(--texte-3); }
.assistant-saisie { display: flex; align-items: center; gap: 8px; padding: 10px; border-top: 1px solid var(--filet); flex: none; }
.assistant-saisie input { flex: 1; border: 1px solid var(--filet-2); border-radius: 10px; padding: 9px 12px; font: inherit; background: var(--surface-2); color: var(--texte); }
.assistant-saisie input:focus-visible { outline: 2px solid var(--or); outline-offset: 1px; }
@media (max-width: 640px) {
  .assistant-widget { right: 16px; bottom: 16px; }
  .assistant-panneau { width: calc(100vw - 32px); }
}"""
t = t.replace(old2, new2)

p.write_text(t)
print('OK, new length', len(t))
