# Portail client FORMALYS CONSEIL

Plateforme de dépôt et de suivi des formalités pour les salariés des clients
sous accord-cadre (ex. Nexity) — construite sur le même socle que l'application
AYOMI (HTML autonome + fonctions Netlify + Airtable + SMTP). Aucune dépendance
de build côté client : chaque page est un fichier HTML autonome servi tel
quel, sans bundler ni framework.

- Un accès individuel par salarié (identifiant `prenom.nom` ou e-mail + mot de passe)
- Dépôt : formalité (menu déroulant, grille 2026) + SIREN + pièces (PV, statuts…)
- E-mail de confirmation automatique dès réception du dossier, double authentification (TOTP) optionnelle
- Suivi de l'avancement de tous ses dossiers, e-mail à chaque étape
- Back-office FORMALYS : traitement des dossiers, comptes, sociétés clientes, export Excel
- Auto-service RGPD (export des données, demande de droits), webhook sortant et API de lecture pour un système tiers

## Démarrer

- Essai local immédiat (sans Airtable ni SMTP configurés, données simulées en mémoire) : `node tests/serveur-local.mjs`
- Tests automatiques : `npm test` (voir le décompte à jour dans `DEPLOIEMENT.md`)
- Mise en ligne : voir `DEPLOIEMENT.md` (variables d'environnement, procédure de déploiement)
- Problème côté utilisateur ou compte à débloquer : voir `GUIDE-SUPPORT.md`

## Où se trouve quoi

```
index.html, admin.html, connexion.html     pages (espace client, back-office, connexion)
mentions-legales.html, cgu.html,
confidentialite.html, aide.html            pages légales et FAQ, publiques sans session
assets/                                     app.css, commun.js, polices, logos — tout le front, sans build
netlify/edge-functions/portique.js          vérifie la session avant de servir une page protégée
netlify/functions/*.js                      une fonction serveur par domaine (voir ci-dessous), chacune
                                             déclarant son chemin /api/... via `export const config`
netlify/functions/lib/*.js                  code partagé entre fonctions (Airtable, e-mails, sessions,
                                             catalogue des formalités, stockage Netlify Blobs, webhook...)
netlify/lib/session.js, netlify/lib/totp.js hachage de mot de passe et TOTP, partagés fonctions + edge function
tests/*.test.mjs                            un fichier par domaine, exécuté comme script Node autonome
tests/airtable-simule.mjs                   faux Airtable en mémoire, utilisé par les tests et le serveur local
netlify.toml                                commande de build (liste explicite des fichiers publiés), en-têtes
                                             HTTP (cache, sécurité), chemin des fonctions
```

Fonctions serveur, par domaine :

| Fichier | Rôle |
|---|---|
| `compte.js` | connexion, 2FA, mot de passe (oublié/changé), export RGPD, demande de droits |
| `dossiers.js` | dépôt, suivi, mise à jour de statut par FORMALYS, webhook sortant |
| `pieces.js` | envoi des pièces jointes (en plusieurs morceaux), Netlify Blobs |
| `fichier.js` | téléchargement d'une pièce, droits revérifiés à chaque appel |
| `utilisateurs.js` | gestion des comptes par FORMALYS (création, rôle, réinitialisation mot de passe/2FA) |
| `clients.js` | sociétés sous accord-cadre |
| `entreprise.js` | recherche SIREN (annuaire des entreprises) |
| `catalogue.js` | grille tarifaire et étapes de suivi (lecture publique) |
| `assistant.js` | assistant conversationnel, limité au catalogue et aux dossiers visibles |
| `externe.js` | API de lecture pour un système tiers (clé d'API, voir `DEPLOIEMENT.md`) |
| `sante.js` | contrôle de santé (`/api/sante`), pour supervision externe |
| `journal-acces.js` | journal des accès et actions sensibles (RGPD), consultable par FORMALYS |
| `sauvegarde.js` | export quotidien planifié de toute la base vers Netlify Blobs |
| `relances.js` | relances automatiques des dossiers en attente de pièces |

## Pour aller plus loin

- `DEPLOIEMENT.md` : variables d'environnement, déploiement, sauvegardes, intégrations tierces
- `GUIDE-SUPPORT.md` : procédures de support (mot de passe, 2FA perdue, compte bloqué, RGPD)
- `REGISTRE-DES-TRAITEMENTS.md` : registre des traitements RGPD (interne, non déployé)
