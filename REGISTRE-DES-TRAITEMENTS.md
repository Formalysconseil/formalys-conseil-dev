# Registre des activités de traitement — FORMALYS CONSEIL

Document interne tenu en application de l'**article 30 du RGPD**. Il ne fait
pas partie du site déployé : il est conservé par FORMALYS CONSEIL (ou son
délégué à la protection des données) comme preuve de conformité, à présenter
à la CNIL en cas de contrôle. Il reprend et détaille ce qui est déjà expliqué
au client dans [`confidentialite.html`](confidentialite.html) ; c'est ce
dernier document, plus synthétique, qui fait foi auprès des personnes
concernées.

À mettre à jour à chaque évolution significative du portail (nouveau
sous-traitant, nouvelle finalité, nouvelle catégorie de données).

## 1. Responsable du traitement

FORMALYS CONSEIL, SAS au capital de 1 000 €, SIREN 104 941 323, RCS Paris.
173 rue de Courcelles, 75017 Paris. Contact DPO : dpo@formalysconseil.fr.

## 2. Traitements recensés

### 2.1 Gestion des comptes du portail client

| | |
|---|---|
| Finalité | Créer et administrer l'accès des salariés clients et des collaborateurs FORMALYS au portail |
| Base légale | Exécution du contrat (mandat) pour les clients ; intérêt légitime / exécution du contrat de travail pour les salariés FORMALYS |
| Données traitées | Prénom, nom, identifiant, e-mail, mot de passe (haché, jamais en clair), rôle, société de rattachement, secret 2FA et codes de secours (hachés) le cas échéant |
| Personnes concernées | Salariés des sociétés clientes désignés comme déposants, référents clients, collaborateurs FORMALYS |
| Destinataires internes | Personne habilitée selon son rôle (cloisonnement applicatif : un client ne voit que ses dossiers) |
| Sous-traitants | Airtable (hébergement de la base), Netlify (hébergement applicatif) |
| Durée de conservation | Durée de la relation contractuelle, puis suppression ou anonymisation ; désactivation immédiate en cas de départ |
| Mesures de sécurité | Hachage PBKDF2-SHA256 (210 000 itérations), jetons de session signés et à durée limitée, 2FA (TOTP) disponible, HTTPS, plafonnement des tentatives de connexion |

### 2.2 Dossiers de formalités juridiques et administratives

| | |
|---|---|
| Finalité | Accomplissement des formalités mandatées (immatriculation, modifications statutaires, dépôts d'actes…) et suivi du dossier par le client |
| Base légale | Exécution du mandat |
| Données traitées | SIREN, dénomination, forme sociale, capital social, identité des mandataires sociaux ; pièces déposées (statuts, PV d'assemblée, pièces d'identité, attestations de domiciliation…), qui peuvent contenir des données de tiers (dirigeants, bénéficiaires effectifs) |
| Personnes concernées | Dirigeants et mandataires des sociétés clientes, et le cas échéant des tiers mentionnés dans les pièces déposées |
| Destinataires externes | Greffes des tribunaux de commerce, INPI / Guichet unique, dans la stricte mesure nécessaire à la formalité |
| Sous-traitants | Airtable (métadonnées du dossier), Netlify Blobs (fichiers des pièces), Anthropic (assistance IA au contrôle des pièces : suggestion d'avis relue par un juriste, aucune décision automatisée) |
| Durée de conservation | Durée du mandat, puis 5 ans à compter de la clôture du dossier (délais de conservation applicables aux actes juridiques) |
| Transferts hors UE | Airtable, Netlify et Anthropic : États-Unis, sous clauses contractuelles types |

### 2.3 Notifications et relances par e-mail

| | |
|---|---|
| Finalité | Informer le client de l'avancement de son dossier ; relancer un client qui n'a pas transmis une pièce demandée (J+3, J+7) ; alerter l'équipe FORMALYS d'un nouveau dossier ou d'une pièce reçue |
| Base légale | Exécution du contrat |
| Données traitées | Adresse e-mail, référence et statut du dossier |
| Sous-traitant | IONOS (messagerie professionnelle, Union européenne) |
| Durée de conservation | Journal d'envoi non conservé au-delà de la relance elle-même ; les données du dossier suivent la durée de conservation du dossier (2.2) |

### 2.4 Sauvegardes

| | |
|---|---|
| Finalité | Pouvoir restaurer les données en cas de suppression ou de corruption accidentelle |
| Base légale | Intérêt légitime (sécurité des données traitées) |
| Données traitées | Instantané quotidien des tables Clients, Utilisateurs et Dossiers |
| Sous-traitant | Netlify Blobs |
| Durée de conservation | 30 jours (purge automatique au-delà) |
| Limite connue | Airtable attribue ses identifiants de ligne à la création : une restauration rétablit les valeurs mais pas nécessairement l'identifiant d'une ligne supprimée puis recréée (voir `DEPLOIEMENT.md`) |

### 2.5 Assistant conversationnel

| | |
|---|---|
| Finalité | Répondre aux questions du client sur ses dossiers en cours ou la grille tarifaire |
| Base légale | Intérêt légitime (qualité de service), avec bannière précisant que les questions juridiques de fond restent du ressort des juristes |
| Données traitées | Message saisi par l'utilisateur, historique de conversation (16 derniers échanges, non persisté au-delà de la session navigateur) |
| Sous-traitant | Fournisseur du modèle de langage utilisé par `/api/assistant` (voir variables d'environnement du projet) |
| Durée de conservation | Non persisté côté serveur au-delà de la requête ; l'historique vit uniquement dans le navigateur du client |

## 3. Exercice des droits par les personnes concernées

Depuis le 14 novembre 2026, le portail propose un self-service (rubrique
« Mon compte » > « Mes données personnelles ») :
- **Export** de ses propres données (compte + dossiers dont l'utilisateur est
  personnellement le déposant) au format JSON — droit à la portabilité.
- **Formulaire de demande** (suppression, accès, autre), qui envoie un e-mail
  au DPO. Aucune suppression n'est automatique : chaque demande est à
  vérifier manuellement au regard des durées de conservation légales
  (§2.2) avant toute action, et une réponse doit être apportée dans le
  délai légal d'un mois.

## 4. Violation de données — procédure à suivre

En cas de suspicion de violation de données (accès non autorisé, perte,
divulgation) :
1. Couper l'accès concerné sans attendre (désactivation du compte depuis
   `admin.html`, ou rotation des clés d'API/SMTP côté Netlify si le risque
   est en dehors de l'application).
2. Qualifier le périmètre : quelles données, combien de personnes, depuis
   quand — s'appuyer si besoin sur les sauvegardes quotidiennes (§2.4) pour
   comparer l'état des données.
3. Si la violation est susceptible d'engendrer un risque pour les droits et
   libertés des personnes concernées, notifier la CNIL dans les 72 heures
   (article 33 du RGPD) via [cnil.fr](https://www.cnil.fr).
4. Si le risque est élevé, informer individuellement les personnes
   concernées (article 34 du RGPD).
5. Documenter l'incident (nature, mesures prises, date) dans ce registre.

## 5. Sous-traitants

| Sous-traitant | Rôle | Localisation | Garantie |
|---|---|---|---|
| Netlify, Inc. | Hébergement du site, des fonctions serveur, des pièces jointes et des sauvegardes | États-Unis | Clauses contractuelles types |
| Airtable, Inc. | Base de données (comptes, dossiers, historique) | États-Unis | Clauses contractuelles types |
| IONOS | Messagerie professionnelle | Union européenne | — |

---

*Dernière mise à jour : 14 novembre 2026. À réviser à chaque changement de
sous-traitant, de finalité ou de catégorie de données traitée.*
