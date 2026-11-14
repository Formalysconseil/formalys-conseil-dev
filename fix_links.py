import pathlib

p = pathlib.Path('mentions-legales.html')
t = p.read_text()
old = '<p>Le traitement des données personnelles collectées via ce portail est décrit dans notre <a href="/confidentialite.html">politique de confidentialité</a>.</p>'
new = '<p>Le traitement des données personnelles collectées via ce portail est décrit dans notre <a href="/confidentialite.html">politique de confidentialité</a>. Les règles d\'usage du portail sont décrites dans nos <a href="/cgu.html">conditions générales d\'utilisation</a>.</p>'
assert old in t
t = t.replace(old, new)
p.write_text(t)
print('mentions-legales OK')

p = pathlib.Path('confidentialite.html')
t = p.read_text()
old = '<p>Cette politique peut être mise à jour pour refléter une évolution du portail ou de la réglementation. La date de dernière mise à jour figure en haut de cette page.</p>'
new = old + '\n\n  <p>Pour les règles d\'usage du portail, consultez nos <a href="/cgu.html">conditions générales d\'utilisation</a> et nos <a href="/mentions-legales.html">mentions légales</a>.</p>'
assert old in t
t = t.replace(old, new)
p.write_text(t)
print('confidentialite OK')
