# Guide de support — équipe FORMALYS CONSEIL

Procédures pour les cas que l'assistant intégré et la page [`aide.html`](aide.html)
(destinée aux salariés clients) ne couvrent pas, parce qu'ils demandent une
action côté FORMALYS. Public : l'équipe FORMALYS qui gère le back-office
(`admin.html`), pas les salariés des sociétés clientes.

Avant toute action qui lève une protection de sécurité pour quelqu'un
(réinitialiser sa 2FA, par exemple), **vérifiez son identité par un autre
canal** que le portail (téléphone à un numéro déjà connu, e-mail déjà
enregistré) — jamais sur la seule foi d'un message reçu.

## Mot de passe oublié

Le salarié utilise le lien « Mot de passe oublié » sur la page de connexion :
il reçoit un lien de réinitialisation valable 1 heure, à usage unique, par
e-mail. Rien à faire côté FORMALYS dans le cas normal.

S'il ne reçoit jamais le lien : vérifiez que son adresse e-mail dans
`admin.html` → Comptes est correcte, et que SMTP est bien configuré
(`GET /api/sante` → `verifications.smtp`). Vous pouvez aussi lui envoyer vous-
même un nouveau mot de passe provisoire : Comptes → bouton clé (🔑) sur sa
ligne → un mot de passe provisoire est généré et envoyé par e-mail, et affiché
à l'écran pour le lui communiquer de vive voix si besoin.

## Compte bloqué après plusieurs tentatives

Après 6 échecs de mot de passe (ou de code 2FA, ou de demande de
réinitialisation) en 15 minutes sur un même identifiant, le portail bloque
temporairement les nouvelles tentatives (429) pour empêcher le bourrage — ce
n'est pas un blocage du compte, seulement de la cadence. **Le blocage se lève
tout seul 15 minutes après la dernière tentative** ; il n'existe pas
aujourd'hui de bouton pour le lever plus tôt. Si un salarié rapporte un blocage
persistant au-delà de 15 à 20 minutes, c'est probablement un problème distinct
(mauvais identifiant, Caps Lock...) plutôt que le plafond lui-même.

## Téléphone perdu et codes de secours épuisés (2FA bloquante)

S'il lui reste au moins un code de secours ou l'accès à son application TOTP,
le salarié se débloque seul (page de connexion, étape « second facteur »).

S'il a **perdu le téléphone et les 8 codes de secours**, deux cas :

- **Il se souvient encore de son mot de passe** : qu'il aille dans
  Mon compte → Double authentification → Désactiver (demande seulement le mot
  de passe, pas de code) ; il peut ensuite se reconnecter normalement et, s'il
  le souhaite, réactiver la 2FA avec un nouveau téléphone.
- **Il a aussi oublié son mot de passe** : la réinitialisation de mot de passe
  seule ne suffit pas, puisque la 2FA reste exigée après coup. Dans
  `admin.html` → Comptes, un bouton cadenas (🔒) apparaît sur la ligne de
  tout compte ayant la 2FA active : après avoir vérifié son identité par un
  autre canal, cliquez-le pour désactiver sa double authentification (une
  confirmation est demandée). Il peut alors se reconnecter avec son seul mot
  de passe (ou le réinitialiser normalement s'il l'a oublié aussi), puis
  réactiver la 2FA s'il le souhaite.

## Dossier supprimé ou modifié par erreur

Un instantané quotidien de la base (clients, utilisateurs, dossiers, comptes)
est conservé 30 jours dans Netlify Blobs — voir la section « Sauvegardes »
de `DEPLOIEMENT.md` pour la procédure de consultation. Limite à connaître :
une ligne recréée à partir d'un instantané obtient un nouvel identifiant
Airtable, jamais l'ancien ; pour une restauration fiable des liens entre
tables, l'historique de versions natif d'Airtable (Base → Historique des
modifications) reste la méthode la plus sûre.

## Demande RGPD reçue par e-mail

Le bouton « Demander la suppression de mon compte ou exercer un autre droit »
(Mon compte → Mes données personnelles) envoie un e-mail au délégué à la
protection des données (`FORMALYS_EMAIL_NOTIF`) avec le type de demande et
l'identité du salarié. Vous avez un mois pour répondre (voir
`REGISTRE-DES-TRAITEMENTS.md`, section 3). Pour une suppression : désactivez
d'abord le compte (Comptes → bouton bloquer), confirmez par écrit avec le
demandeur, puis supprimez la ligne Airtable correspondante.

## Retracer un événement (qui a fait quoi, quand)

`admin.html` → **Journal des accès** liste les 500 derniers événements
sensibles : connexions (réussies et échouées), activation/désactivation de
la 2FA, changement ou réinitialisation de mot de passe, demandes RGPD,
création/désactivation de compte, téléchargement d'une pièce. Utile pour
retracer un accès contesté ou confirmer qu'une action a bien eu lieu, sans
avoir à fouiller Airtable.

## Vérifier que le portail et ses intégrations fonctionnent

`GET /api/sante` (ouvert, sans authentification, réponse en quelques
millisecondes) indique si les variables essentielles sont configurées ;
`GET /api/sante?profond=1` ajoute un vrai aller-retour Airtable. À utiliser en
premier réflexe avant d'aller chercher plus loin, ou à brancher sur un outil
de supervision externe (UptimeRobot, StatusCake...). Si un webhook ou l'API
externe (voir `DEPLOIEMENT.md`, section Intégrations) semble muet, vérifiez
d'abord que la variable d'environnement correspondante
(`FORMALYS_WEBHOOK_URL`, `FORMALYS_API_EXTERNE_CLE`) est bien définie dans
Netlify.
