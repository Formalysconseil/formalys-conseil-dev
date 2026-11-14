#!/bin/bash
# Met en ligne le portail FORMALYS sur Netlify (Mac) — double-cliquer sur ce fichier.
# Première fois : une page Netlify s'ouvre pour vous connecter, puis choisissez
# « Link this directory to an existing project » (ou « Create & configure a new project »).
cd "$(dirname "$0")" || exit 1
if ! command -v npx >/dev/null 2>&1; then
  echo "Node.js n'est pas installé : téléchargez la version LTS sur https://nodejs.org puis relancez ce fichier."
  read -r -p "Appuyez sur Entrée pour fermer…" _; exit 1
fi
npx --yes netlify-cli deploy --prod --dir .
echo
read -r -p "Terminé. Appuyez sur Entrée pour fermer…" _
