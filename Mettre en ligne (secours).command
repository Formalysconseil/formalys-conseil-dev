#!/bin/bash
# Mise en ligne de secours : passe par l'outil officiel Netlify (netlify-cli)
# plutôt que par le relais utilisé par « Mettre en ligne.command ».
# Première fois : une page Netlify s'ouvre dans le navigateur → cliquez « Authorize ».
cd "$(dirname "$0")" || exit 1
if ! command -v npx >/dev/null 2>&1; then
  echo "Node.js n'est pas installé : https://nodejs.org (version LTS), puis relancez ce fichier."
  read -r -p "Appuyez sur Entrée pour fermer…" _; exit 1
fi
export npm_config_cache="$HOME/.formalys-npm-cache"
# Modules mis de côté par l'autre script : on les remet en place.
[ -d ../_a_supprimer/.node_modules-formalys ] && [ ! -d node_modules ] && mv ../_a_supprimer/.node_modules-formalys node_modules
echo "1/2 Préparation (installation des modules)…"
npm install --no-audit --no-fund --loglevel=error || { echo "❌ Installation impossible : vérifiez la connexion internet."; read -r -p "Entrée pour fermer…" _; exit 1; }
echo "2/2 Envoi sur Netlify (site formalys-portail)…"
if npx -y netlify-cli@latest deploy --build --prod --site db30f93e-72ff-4a30-b96e-593c21d4d39a; then
  echo; echo "✅ Terminé. Le portail est en ligne sur https://formalys-portail.netlify.app"
else
  echo; echo "❌ La mise en ligne a échoué. Faites une capture de cette fenêtre et envoyez-la à Claude."
fi
read -r -p "Appuyez sur Entrée pour fermer…" _
