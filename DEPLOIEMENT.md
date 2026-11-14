# Mise en ligne du portail FORMALYS CONSEIL

Même socle que l'application AYOMI : pages HTML autonomes + fonctions Netlify,
Airtable comme base de données, envoi des e-mails en SMTP direct. Une seule
dépendance (@netlify/blobs, installée automatiquement par Netlify) ; le « build » se
limite à copier les pages publiques dans `_site`.

| Fichier | Rôle |
|---|---|
| `connexion.html` | Page de connexion (identifiant `prenom.nom` ou e-mail + mot de passe) |
| `index.html` | Espace salarié : déposer une formalité, suivre ses dossiers |
| `admin.html` | Back-office FORMALYS : traiter les dossiers, ouvrir les accès, gérer les sociétés clientes |
| `netlify/functions/` | API : `compte`, `dossiers`, `pieces`, `entreprise`, `utilisateurs`, `clients`, `catalogue` |
| `netlify/edge-functions/portique.js` | Bloque l'accès aux pages sans session ; réserve `admin.html` à l'équipe FORMALYS |
| `assets/app.css`, `assets/commun.js`, `assets/polices/` | Interface (feuille unique : encre marine et or du logo, polices Geist et Cormorant hébergées sur le site) et utilitaires communs (graphiques, pictogrammes, panneaux) |
| `deployer-mac.command`, `deployer-windows.bat` | Mise en ligne en un double-clic (voir étape 2) |
| `netlify/functions/lib/catalogue.js` | **Grille tarifaire 2026, liste des formalités, pièces conseillées, étapes** — à modifier ici pour changer un tarif |
| `aide.html` | Page d'aide (questions fréquentes) |
| `manifest.json`, `apple-touch-icon.png`, `icon-*.png` | Installation sur l'écran d'accueil (mobile/tablette/ordinateur) — portail installable comme une application |

---

## Étape 1 — Base Airtable (déjà créée)

La base **« FORMALYS CONSEIL — Portail client »** a été créée dans votre espace
Airtable (`app9efmRuajpMLOAm`) avec ses trois tables : `Dossiers`,
`Utilisateurs`, `Clients`. Ses identifiants sont déjà les valeurs par défaut du
code : rien à renseigner, sauf si vous changez de base.

Créez un jeton d'accès : [airtable.com/create/tokens](https://airtable.com/create/tokens) → **Create new token**

- Nom : `Portail FORMALYS`
- Scopes : `data.records:read`, `data.records:write` — rien d'autre
- Access : **uniquement** la base « FORMALYS CONSEIL — Portail client »

Copiez le jeton immédiatement (il ne se réaffiche pas) et ne le collez nulle
part ailleurs que dans Netlify (étape 3).

> Ne renommez pas les colonnes : le code les lit par leur nom. Vous pouvez en
> revanche ajouter des colonnes, des vues, des filtres pour votre propre usage.

## Étape 2 — Déployer sur Netlify

> **Le glisser-déposer (app.netlify.com/drop) ne convient pas ici** : Netlify n'y fait
> tourner ni les fonctions (`/api/...`) ni le portique de connexion. Les pages
> s'afficheraient, mais connexion, dépôt et e-mails échoueraient.

### Option A — Déploiement direct depuis votre ordinateur (recommandé)

Une seule installation, puis un double-clic à chaque mise à jour.

1. Installez **Node.js** (version LTS) depuis [nodejs.org](https://nodejs.org). Une fois suffit.
2. Dézippez le dossier `formalys-portail` où vous voulez.
3. Double-cliquez sur **`deployer-mac.command`** (Mac) ou **`deployer-windows.bat`** (Windows).
   - Mac : la première fois, macOS peut bloquer le fichier ; faites clic droit → **Ouvrir** → **Ouvrir**.
4. **Première fois uniquement** : une page Netlify s'ouvre dans votre navigateur → **Authorize**.
   Revenez à la fenêtre noire et choisissez avec les flèches puis Entrée :
   **Create & configure a new project** → votre équipe → nom du site (ex. `formalys-portail`).
5. Le déploiement prend une à deux minutes ; l'adresse du site s'affiche à la fin (`Website URL`).

**Pour chaque modification ensuite** : remplacez les fichiers dans le dossier, double-cliquez à
nouveau sur le même fichier — le site est mis à jour directement, sans GitHub. Gardez le dossier
au même endroit : il contient un petit dossier caché `.netlify` qui mémorise le site lié.

### Option B — Via GitHub (mise à jour automatique à chaque modification sur GitHub)

1. Sur [github.com](https://github.com), créez un dépôt **privé** `formalys-portail`, puis **uploading an existing file**
   et glissez **le contenu** du dossier (`netlify.toml` doit être à la racine) → **Commit changes**.
2. Sur [app.netlify.com](https://app.netlify.com) : **Add new project → Import an existing project → GitHub**,
   choisissez le dépôt, laissez les réglages par défaut → **Deploy**.

## Étape 3 — Variables d'environnement

Netlify : **Project configuration → Environment variables → Add a variable**,
puis **redéployez** (les fonctions ne lisent les variables qu'au démarrage) : double-clic sur le fichier `deployer-…` (option A) ou **Deploys → Trigger deploy** (option B).

| Clé | Valeur | Obligatoire |
|---|---|---|
| `AIRTABLE_TOKEN` | le jeton de l'étape 1 | oui |
| `SESSION_SECRET` | une longue chaîne aléatoire (40 caractères ou plus) — signe les sessions. La changer déconnecte tout le monde. | oui |
| `ADMIN_IDENTIFIANT` | identifiant du compte administrateur de secours (défaut : `admin`) | non |
| `ADMIN_PASSWORD` | mot de passe de ce compte de secours — sert à la toute première connexion | oui au départ |
| `SMTP_USER` | adresse d'envoi, ex. `dossiers@formalys-conseil.fr` | oui pour les e-mails |
| `SMTP_PASSWORD` | mot de passe de cette boîte | oui pour les e-mails |
| `SMTP_HOST` / `SMTP_PORT` | défaut : `ssl0.ovh.net` / `465` (TLS implicite) | non |
| `SMTP_FROM_NAME` | nom affiché, défaut `FORMALYS CONSEIL` | non |
| `FORMALYS_EMAIL_NOTIF` | où l'équipe reçoit l'alerte « nouveau dossier » (défaut : `SMTP_USER`) | non |
| `SITE_URL` | adresse publique du portail, pour les liens des e-mails (défaut : celle de Netlify) | non |
| `FORMALYS_WEBHOOK_URL` | URL d'un webhook tiers (Zapier, Make, Slack, CRM interne…) notifié à chaque dépôt et changement de statut | non |
| `FORMALYS_WEBHOOK_SECRET` | si définie, chaque requête webhook est signée en HMAC SHA-256 (en-tête `X-Formalys-Signature: sha256=…`), à vérifier côté récepteur | non |
| `FORMALYS_API_EXTERNE_CLE` | si définie, active `GET /api/externe/dossiers` (lecture pour un système tiers — ERP, facturation…), à fournir dans l'en-tête `X-Api-Key` | non |

Pour générer `SESSION_SECRET` : dans un terminal, `openssl rand -hex 32`
(ou n'importe quel gestionnaire de mots de passe, 40 caractères).

## Intégrations avec des systèmes tiers

Deux mécanismes, complémentaires :

**Webhook sortant** (`FORMALYS_WEBHOOK_URL`) — le portail notifie une URL
externe (Zapier, Make, Slack, CRM interne…) à chaque dépôt créé, finalisé ou
changement de statut. Un échec réseau ponctuel est retenté une fois après une
courte pause avant d'être abandonné (sans jamais bloquer l'action en cours).
Avec `FORMALYS_WEBHOOK_SECRET`, chaque requête est signée en HMAC SHA-256
(en-tête `X-Formalys-Signature: sha256=…`) — à vérifier côté récepteur avant
de faire confiance à la charge utile.

**API de lecture** (`FORMALYS_API_EXTERNE_CLE`) — à l'inverse, pour qu'un
système tiers (logiciel de facturation, ERP…) interroge le portail à la
demande plutôt que d'attendre une notification :

```
curl -H "X-Api-Key: <FORMALYS_API_EXTERNE_CLE>" \
  "https://formalys-portail.netlify.app/api/externe/dossiers?client=recXXXXXXXXXXXXXX&depuis=2026-11-01T00:00:00Z"
```

Paramètres optionnels : `client` (id Airtable d'une société), `statut` (un
des statuts internes), `depuis` (date ISO, ne renvoie que les dossiers mis à
jour depuis). Sans `FORMALYS_API_EXTERNE_CLE` définie, la route répond 404 :
rien n'est exposé involontairement. La réponse ne contient jamais les pièces
jointes ni l'identité du déposant — uniquement ce qui décrit le dossier et sa
société (référence, formalité, statut, honoraires, dates, n° INPI).

**Supervision** — `GET /api/sante` renseigne en quelques millisecondes si les
variables d'environnement essentielles sont configurées (sans appel réseau),
et `GET /api/sante?profond=1` ajoute un vrai aller-retour Airtable. Utile pour
un outil de supervision externe (UptimeRobot, StatusCake…) ou un contrôle
manuel rapide.

Sans SMTP, le portail fonctionne mais aucun e-mail ne part : le dépôt n'est
jamais bloqué, et à la création d'un compte le mot de passe provisoire
s'affiche à l'écran pour que vous le transmettiez vous-même.

## Étape 4 — Premier démarrage (exemple : Nexity)

1. Ouvrez le site, connectez-vous avec `admin` / `ADMIN_PASSWORD` → vous arrivez sur le back-office.
2. **Sociétés clientes** → ajoutez *Nexity* (conditions : accord-cadre, paiement à 30 jours).
3. **Comptes salariés** → ouvrez un accès par salarié : prénom, nom, e-mail, société *Nexity*, rôle *Salarié*.
   Le salarié reçoit aussitôt un e-mail avec son identifiant (`prenom.nom`) et un mot de passe provisoire,
   qu'il remplace à sa première connexion (bandeau en haut de son espace).
4. Ouvrez aussi un compte *Équipe FORMALYS* nominatif pour chaque membre de votre équipe, puis
   gardez `admin` comme simple accès de secours.

Rôle **Référent** : à donner par exemple au directeur juridique de Nexity — il voit
tous les dossiers déposés par les salariés Nexity (avec le nom du déposant), pas seulement les siens.

## Ce que fait le portail

**Côté salarié client**
- Dépôt en un écran : formalité (menu déroulant, reprenant la grille tarifaire 2026 et son prix HT),
  SIREN (la dénomination officielle s'affiche pour confirmer), pièces jointes (PV, statuts… type
  deviné d'après le nom du fichier, modifiable), précisions libres.
  Pour une immatriculation (01, 01b), le SIREN est remplacé par la dénomination de la société à créer.
- E-mail de confirmation dès réception (référence, société, formalité, honoraires, liste des pièces).
- Tableau de tous ses dossiers avec frise d'avancement : Reçu → Vérification → Déposé INPI → Greffe → Validé.
- Filtre « À compléter » quand FORMALYS demande une pièce : il l'ajoute dans le dossier et le signale en un clic.
- Téléchargement des documents définitifs (Kbis, extrait RBE…) mis en ligne par FORMALYS.
- Mon compte > Mes données personnelles : export RGPD de ses propres données (JSON) et formulaire de demande d'exercice d'un droit (suppression, accès, autre), transmis au DPO.

**Automatismes**
- Mot de passe oublié en libre-service : lien par e-mail valable 1 heure, à usage unique.
- Relances automatiques (lundi-vendredi, 7 h UTC) : quand des pièces sont demandées, relance du client à J+3 puis J+7 ; récapitulatif quotidien à FORMALYS (dossiers à traiter depuis plus de 2 jours, en attente client depuis plus de 7 jours). Nécessite la boîte d'envoi (SMTP).
- Intégration : webhook sortant (optionnel) à chaque dépôt et changement de statut — permet de brancher Zapier, Make, Slack ou un CRM interne sans toucher au code.

**Côté FORMALYS**
- File « À traiter » (plus anciens d'abord), filtres par statut et par société, recherche.
- Changement d'étape + message au client → e-mail automatique au salarié (case à décocher si besoin).
- Note interne jamais visible du client, n° de dossier INPI, mise en ligne des documents finaux.
- Gestion des comptes : création, nouveau mot de passe, désactivation immédiate (départ d'un salarié).
- Contrôle pièce par pièce (conforme / à refaire avec motif) : le client voit la pièce à refaire, le motif est repris dans l'e-mail et dans les relances.
- Facturation : frais officiels réels (greffe, annonce légale, autres), n° et date de facture par dossier ; onglet « Facturation » mensuel par société avec export Excel.
- Export Excel de la liste des dossiers elle-même (onglet « Dossiers »), avec les filtres et la recherche en cours appliqués — pas seulement la facturation.
- Tableau de bord : dossiers en cours, à traiter, en attente, délai moyen dépôt → validation, honoraires sur 6 mois, dossiers sans mouvement, activité par société.
- Alerte e-mail à l'équipe à chaque nouveau dossier et à chaque complément.

## Sécurité — ce qu'il faut savoir

- Mots de passe hachés (PBKDF2, 210 000 itérations, sel aléatoire) : personne, pas même vous, ne peut les relire dans Airtable.
- Session de 7 jours dans un cookie signé, `HttpOnly`. Chaque appel revérifie le compte dans Airtable :
  un compte désactivé ou un mot de passe changé coupe l'accès immédiatement.
- Cloisonnement testé : un salarié ne voit que ses dossiers, un référent que ceux de sa société,
  jamais ceux d'un autre client. Les fichiers ne sont servis qu'aux personnes autorisées
  (liens Airtable temporaires, renouvelés à chaque chargement).
- Pièces client : 20 Mo maximum chacune, envoyées par morceaux et stockées sur Netlify Blobs (jamais en lien public : chaque téléchargement repasse par /api/fichier, qui revérifie les droits). Documents finaux mis en ligne par FORMALYS : 4 Mo (pièces jointes Airtable). Formats : PDF, JPG, PNG, Word, ODT.
- Pas de « mot de passe oublié » en libre-service : c'est FORMALYS qui envoie un nouveau
  mot de passe depuis le back-office (choix volontaire, plus simple et sans faille de réinitialisation).

## Tester en local, sans rien configurer

```
node tests/serveur-local.mjs
```

Puis ouvrez http://localhost:8888. Airtable est simulé avec des données de
démonstration et les e-mails s'affichent dans le terminal :

| Identifiant | Mot de passe | Rôle |
|---|---|---|
| `julie.lefevre` | `demo-julie-2026` | salariée Nexity |
| `sophie.martin` | `demo-sophie-2026` | référente Nexity |
| `admin` | `demo-admin-2026` | équipe FORMALYS |

Tests automatiques : `npm test` (86 scénarios : parcours complet, cloisonnement, sessions, double authentification, grille tarifaire, sauvegarde, RGPD, webhook sortant, API externe, journal des accès).

Un salarié bloqué ou une demande RGPD à traiter : voir `GUIDE-SUPPORT.md`.

## Sauvegarde et restauration des données

Une fonction planifiée (`netlify/functions/sauvegarde.js`) exporte chaque nuit
à 3 h UTC l'intégralité des tables Airtable (Clients, Utilisateurs, Dossiers)
vers un instantané JSON daté, rangé sur Netlify Blobs (magasin « sauvegardes »).
Les 30 instantanés les plus récents sont conservés ; les plus anciens sont
supprimés automatiquement. En cas d'échec, un e-mail d'alerte part vers
l'adresse `FORMALYS_EMAIL_NOTIF`.

**Pour consulter ou récupérer un instantané** (depuis l'interface Netlify
Blobs, ou via un petit script utilisant `getStore({ name: 'sauvegardes' })`
du SDK `@netlify/blobs`) : chaque clé est nommée `sauvegarde-AAAA-MM-JJ.json`
et contient `{ date, clients, utilisateurs, dossiers, compte }`.

**Limite à connaître avant de restaurer quoi que ce soit** : Airtable attribue
lui-même l'identifiant de chaque ligne (`rec...`) et ne permet pas de le
réimposer à la création. Un instantané permet donc de retrouver les *valeurs*
d'une ligne supprimée ou corrompue par erreur (en la recréant à la main ou via
l'API Airtable), mais la ligne recréée aura un **nouvel** identifiant — jamais
l'ancien. Si des dossiers y font référence ailleurs (liens Airtable), il faudra
les remettre à jour manuellement. Pour une restauration fiable des liens entre
tables, la méthode la plus sûre reste l'historique de versions natif
d'Airtable (Base → Historique des modifications), qui conserve les identifiants
d'origine ; l'instantané JSON sert surtout de filet de sécurité en dernier
recours (base supprimée, compte Airtable perdu, etc.).
