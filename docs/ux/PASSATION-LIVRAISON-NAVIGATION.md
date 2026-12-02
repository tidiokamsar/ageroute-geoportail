# Passation : livraison « Simplification de la navigation » (second paquet)

**Statut : BROUILLON du 01/12/2026, non déployable en l'état.** Ce document est complété (commit figé, empreinte, résultats) seulement après :
- le déploiement réussi de `release/vague3-terrain` (premier paquet, passation de la session de livraison) ;
- la barrière de ce paquet : suite frontend complète, e2e en deux passages (dont `40-navigation-parcours`), build, captures.

## 1. Contenu

Branche `ux/simplification-navigation`, rebasée sur `release/vague3-terrain` (028482f). Frontend et e2e seulement :
- menu en 7 espaces, onglets d'espace en navigation, fil d'Ariane, menu du compte, cloche Alertes ;
- mode terrain `/terrain` (seule route ajoutée), arrivée des inspecteurs sur `/terrain` après connexion ;
- compteur « À valider » (n'appelle que les routes que le compte peut lire côté serveur) ;
- textes méthodologiques déplacés, mot pour mot, dans « À propos de ces chiffres » ; mentions décisionnelles restées visibles ;
- libellés renommés (glossaire unique `frontend/src/lib/glossaire.ts`), URL inchangées.

Détail : `docs/ux/NAVIGATION.md`, `docs/ux/RAPPORT_SIMPLIFICATION.md`, note utilisateurs `docs/ux/CE_QUI_CHANGE_POUR_VOUS.md`.

## 2. Ce qui ne change pas

- Aucune migration, aucun changement backend, schéma, `docker-compose.yml`, `nginx.conf`, Dockerfile ni script de déploiement.
- Aucune garde de route ni règle de droits assouplie ; aucune URL modifiée ni retirée.

## 3. Déploiement (après le premier paquet)

- Relever la production juste avant : elle doit porter les 108 migrations du premier paquet, 0 inachevée.
- Dans `infra/deployer-console.sh` : `ATTENDUES_EN_ATTENTE=0` (déploiement sans migration ; `PREMIERE_EN_ATTENTE` est alors ignorée). Ce réglage se commite sur la branche avant de fabriquer l'archive.
- Archive : `git archive --format=tar.gz --prefix=bdri-<court>/ <commit>` ; empreinte sha256 ; dépôt sur le serveur ; vérification de l'empreinte sur place.
- Étape 9 : la saisie `DEPLOYER` reste une attestation humaine (serveur de rebond corrigé, cause de l'arrêt de sshd établie, secrets renouvelés), jamais automatisée.

## 4. Retour arrière

Sans migration : redéployer l'archive du premier paquet (même procédure, `ATTENDUES_EN_ATTENTE=0`). Aucune donnée n'est touchée.

## 5. Après le déploiement

- Diffuser `CE_QUI_CHANGE_POUR_VOUS.md` aux utilisateurs.
- Faire trancher par la Direction les points de `RAPPORT_SIMPLIFICATION.md`, section 7 (placements provisoires de 7 écrans, mode terrain ouvert aux lecteurs du module Inspections, libellé « Prix unitaires », etc.).
- Point ouvert connu : un INSPECTEUR sans module `dashboard` n'arrive pas sur `/terrain` (la garde de « / » le refuse avant ; non corrigé pour ne pas toucher `ProtectedRoute`).
