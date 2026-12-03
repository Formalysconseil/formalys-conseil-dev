# Paiement en ligne (Stripe Checkout) — configuration et exploitation

## Comment ça marche
1. Le client souscrit sur `/souscrire.html` (convention conclue au clic, comme avant).
2. Si Stripe est configuré, le serveur recalcule le prix (jamais lu dans le navigateur) : honoraires HT, TVA 20 %, provision pour frais officiels. Le client reçoit par e-mail un lien « Régler ma commande ».
3. Le lien ouvre la page de paiement hébergée par Stripe (carte, Apple Pay, Google Pay). FORMALYS ne voit jamais les données bancaires.
4. Stripe confirme le paiement au webhook signé `/api/stripe-webhook`. Seul ce webhook marque la commande « Payé » : la page de retour n'est jamais une preuve.
5. À la confirmation : dossier créé automatiquement et rattaché au compte du client, provision marquée reçue (plus de demande de virement), honoraires enregistrés comme acompte, mails client et équipe.
6. Facture finale (admin, comme avant) : frais officiels réels, honoraires déjà réglés et provision déduits ; excédent à restituer si la provision dépasse les frais.

Sans `STRIPE_SECRET_KEY`, rien ne change : parcours par virement.

## 1. Compte Stripe (à faire par toi)
- Créer le compte sur https://dashboard.stripe.com et compléter l'activation (identité, société, RIB) : c'est toi qui saisis ces informations.
- Rester en **mode test** pour commencer.
- Développeurs > Clés API : copier la clé secrète de test `sk_test_…`.

## 2. Webhook
- Développeurs > Webhooks > Ajouter un point de terminaison.
- URL : `https://formalysconseil.fr/api/stripe-webhook`
- Événements : `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`.
- Copier le secret de signature `whsec_…`.

## 3. Variables Netlify (Site configuration > Environment variables)
| Variable | Valeur |
|---|---|
| `STRIPE_SECRET_KEY` | `sk_test_…` (test) puis `sk_live_…` (production) |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` du point de terminaison correspondant |

Test et production ont chacun leur clé et leur webhook : ne jamais mélanger. Redéployer après changement.

## 4. Test sans argent réel (mode test)
Carte `4242 4242 4242 4242`, date future, CVC quelconque : paiement accepté. `4000 0000 0000 0002` : refusée. `4000 0027 6000 3184` : authentification 3-D Secure.
Vérifier : commande « Payé », dossier créé, mails reçus (copie cachée comprise), facture avec acompte.

## 5. Passage en production
Clés `sk_live_…` + nouveau webhook en mode production + nouveau `whsec_…`. Faire une première vraie commande de faible montant et la rembourser.

## 6. Exploitation
- Remboursement : depuis le tableau de bord Stripe ; le webhook met la commande à « Remboursé » ou « Partiellement remboursé » et alerte l'équipe (avoir à émettre).
- Événement en échec : Stripe retente automatiquement ; le traitement est idempotent (un paiement ne crée jamais deux dossiers).
- Tarifs et codes promo : magasins Netlify Blobs `tarifs` (clé `surcharges`) et `promos` (une clé par code) ; une commande déjà passée garde son prix (instantané).
  Exemple promo : `{ "type": "pourcent", "valeur": 10, "fin": "2026-12-31", "maxUtilisations": 50 }`.

## Retour à la version précédente
- Désactiver le paiement en ligne sans redéployer : supprimer `STRIPE_SECRET_KEY` dans Netlify et redéployer (le parcours par virement reprend aussitôt).
- Revenir au code précédent : Netlify > Deploys > déploiement précédent > « Publish deploy ».

## Limites actuelles
- Pas encore d'écran admin pour les tarifs et codes promo (magasins à renseigner à la main), ni de tableau de bord financier, de devis avec lien de paiement ou de relance des commandes abandonnées (phases 3 et 4).
- La facture est émise à la fin de la formalité (pas de facture d'acompte automatique) : à faire valider par ton comptable.
- Le calendrier de facturation électronique obligatoire reste à vérifier avec ton comptable.
- TVA des frais administratifs : la provision est traitée hors TVA (débours) ; à faire valider par ton comptable.
