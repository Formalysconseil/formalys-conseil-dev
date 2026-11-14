# Portail client FORMALYS CONSEIL

Plateforme de dépôt et de suivi des formalités pour les salariés des clients
sous accord-cadre (ex. Nexity) — construite sur le même socle que l'application
AYOMI (HTML autonome + fonctions Netlify + Airtable + SMTP).

- Un accès individuel par salarié (identifiant `prenom.nom` ou e-mail + mot de passe)
- Dépôt : formalité (menu déroulant, grille 2026) + SIREN + pièces (PV, statuts…)
- E-mail de confirmation automatique dès réception du dossier
- Suivi de l'avancement de tous ses dossiers, e-mail à chaque étape
- Back-office FORMALYS : traitement des dossiers, comptes, sociétés clientes

Mise en ligne : voir `DEPLOIEMENT.md`. Essai local immédiat : `node tests/serveur-local.mjs`.
