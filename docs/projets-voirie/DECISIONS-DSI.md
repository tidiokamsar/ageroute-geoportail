# Décisions à prendre par le DSI : module « Projets de voirie et réseaux »

Document de synthèse du 10/11/2026 (branche `feat/vague3-integration`). Il rassemble en un seul endroit les questions laissées ouvertes par les rapports des lots (`docs/reports/`) et par les revues indépendantes, et les décisions que l'architecte a prises seul en vertu de l'instruction du 08/11/2026. Chaque ligne renvoie au document qui la détaille. Aucune de ces décisions ne bloque le déploiement de la vague 1 (commit `0782ea4`).

Lecture : **A** = à trancher avant la préproduction de la vague 3 ; **B** = avant la production de la vague 3 ; **C** = peut attendre l'usage réel.

## 1. Décisions prises par l'architecte, à confirmer ou à renverser

| Sujet | Décision appliquée | Où |
|---|---|---|
| Classe de précision et corridor de comparaison | Une classe A à E n'est pas une précision en mètres. La règle système n'a aucun barème ; sans deux précisions en mètres, le résultat est `RAPPROCHEMENT_INCERTAIN`. Un barème par classe n'existe que dans une règle approuvée par un ADMIN autre que son auteur. | `DECISION-ARCHITECTURALE-2.md` (précisions après revue), `CONTRAT-SOURCES.md` |
| Approbation de sa propre règle de rapprochement | Interdite, même avec dérogation. | `CONTRAT-SOURCES.md` |
| Justification de la configuration nationale | Obligatoire (10 caractères au moins). | `CONTRAT-TERRITOIRES.md` |
| Méthodes d'acquisition | Une seule source de vérité : le référentiel `METHODE_ACQUISITION`. | `CORRECTIFS-REVUE-T1S1.md` (M2) |
| Identité d'un réseau | Concessionnaire et type de réseau configurable (et non la seule famille). | idem (M3) |
| Confidentialité d'une nouvelle version | Elle hérite du niveau le plus restrictif de sa lignée ; seul un ADMIN abaisse un niveau, avec justification. | `CONTRAT-IMPORT.md` section 16, `CONTRAT-EXPORTS.md` section 9 |
| Dérogation d'export | Accordée par un ADMIN à une **autre** personne, nominative, à usage unique, consommée seulement après l'envoi complet. | `CONTRAT-EXPORTS.md` |
| Délai de fabrication d'un export | 45 s par défaut, 50 s au plus, sous le délai de 60 s du mandataire nginx (aucune modification de `nginx.conf`). | idem |
| Dossiers de couverture insuffisante | Un dossier par axe (colonne `identifiant` du mapping, sinon nom normalisé), et non par morceau d'axe ; un axe sans nom garde son dossier ; le détail par morceau reste sur la fiche. | `CORRECTIFS-PILOTE-D4-D7.md` |
| Capacité des calculs | Comptage préalable sans calcul géométrique et refus 422 au-delà des plafonds, jamais un 500 ou un 504 tardif. | idem |
| Classe de précision « inconnue » | Champ absent, jamais une valeur inventée. | défaut D1 du pilote |

## 2. Gouvernance et séparation des tâches

| Niv. | Question | Choix actuel | Où |
|---|---|---|---|
| A | Référentiels et configuration : une écriture ADMIN vaut approbation immédiate. Faut-il un brouillon puis l'approbation d'un second ADMIN, comme pour les règles de conflit ? | approbation immédiate, historisée | `LOT-T1-RAPPORT.md` I.2 |
| A | Documents : le déposant ne valide jamais sa pièce, sans dérogation. Une petite équipe à un seul gestionnaire doit passer par un ADMIN. Acceptable ? | oui, sans dérogation | `LOT-D1-RAPPORT.md` 6.3 |
| B | Un GESTIONNAIRE peut-il bénéficier d'une dérogation d'export ? Faut-il une révocation explicite ? | oui, nommément ; pas de révocation | `LOT-X1-RAPPORT.md` 6.3 |
| B | Retour d'un document `VALIDE` après une erreur constatée | retrait ADMIN ou nouvelle version seulement | `LOT-D1-RAPPORT.md` 6.7 |
| C | Règles de conflit propres à un territoire | non faites (nationales seulement) | `LOT-T1-RAPPORT.md` I.3 |

## 3. Données, territoires et sources

| Niv. | Question | Choix actuel | Où |
|---|---|---|---|
| A | Corridor interrégional : placé sous la nation (comptes nationaux seulement) ou périmètre multi-régions (nouveau modèle) ? | sous la nation | `LOT-T1-RAPPORT.md` I.1 |
| A | Kissidougou : le plan d'axes livré porte 36 axes, le plan d'origine en annonce 31. Demander l'explication et la source CAO (DXF ou LandXML) à l'entreprise. | non expliqué ; le pilote avance sur le fichier livré (décision du 30/11/2026, section 8) | `RAPPORT-PILOTE-LOCAL.md` (hors dépôt) |
| B | Import des limites administratives officielles et des territoires réels, validation des emprises des corridors réels | aucune donnée réelle dans le dépôt | `LOT-T1-RAPPORT.md` I.5 et I.6 |
| B | Précision typique de chaque méthode d'acquisition, libellés et couleurs définitifs | non renseignés (aucune valeur inventée) | `LOT-T1-RAPPORT.md` I.4 |
| B | « Source de référence » par réseau : toutes les sources autorisées comptent aujourd'hui, le double compte est signalé et non évité | toutes comptent | `CORRECTIFS-REVUE-T1S1.md` (décisions, 1) |
| B | Règles de rapprochement créées par des personnes avant la correction M6 : elles portent le barème posé par défaut ; à revoir une à une | à revoir | idem (décisions, 2) |
| B | Codes de méthode d'acquisition en double (`LEVE_TOPOGRAPHIQUE` et `TOPOGRAPHIE`, codes GNSS) : désactiver par administration ceux à ne plus proposer | tous actifs | idem (décisions, 5) |
| B | Rattachements incohérents laissés par la migration T1 (`NON_RENSEIGNE` sans région, communes homonymes) : requête de contrôle à passer en préproduction | non corrigés (la migration ne se réécrit pas) | `CORRECTIFS-REVUE-T1S1.md` (m5) |
| B | Jeux déposés avant la règle d'héritage de confidentialité : à relever par un ADMIN si nécessaire | niveau d'origine conservé | `LOT-X1-RAPPORT.md` section 8 |
| C | Repointage d'un dossier de divergence après remplacement de la version de référence ; ouverture d'un dossier depuis un rapprochement incertain | non faits | `LOT-S1-RAPPORT.md` 8 |

## 4. Documents et formats d'ingénierie

| Niv. | Question | Choix actuel | Où |
|---|---|---|---|
| B | Tolérance de discrétisation des arcs LandXML | 10 mm (réglable, 1 à 1 000 mm) | `LOT-D1-RAPPORT.md` 6.1 |
| B | Spirales (clothoïdes) | refusées avec un code typé | idem 6.2 |
| B | Types de document obligatoires et fonctions qu'ils débloquent | ceux du lot T1 (deux obligatoires) | idem 6.5 |
| B | Faut-il une pièce `VALIDE` (et pas seulement un jeu autorisé) pour annoncer une fonction disponible ? | non | idem 6.4 |
| C | Conservation des fichiers PDF et DWG eux-mêmes | empreinte seulement | idem 6.6 |

## 5. Exports et tableaux de bord

| Niv. | Question | Choix actuel | Où |
|---|---|---|---|
| A | `RESTREINT_PROJET` exportable sans dérogation ? C'est le niveau par défaut des plans d'axes : le retirer les rend inexportables. | exportable | `LOT-X1-RAPPORT.md` 6.1 |
| B | Valeurs de protection : 50 000 objets, 1 000 000 de sommets, plafond non compressé, 45 s, 10 exports par heure et par compte, 30 tableaux par minute, dérogation de 24 h (7 jours au plus) | valeurs de départ | idem 6.2 et section 8 |
| B | Signature de l'archive (clé de l'organisme) pour un dossier transmis hors d'AGEROUTE | non signée (manifeste SHA-256) | idem 6.4 |
| C | Rétention du journal des exports et des dérogations | illimitée, ajout seul | idem 6.5 |
| C | Attributs des fichiers source dans le GeoJSON exporté | jamais | idem 6.6 |

## 6. Capacité, GDAL et exploitation

| Niv. | Question | Choix actuel | Où |
|---|---|---|---|
| A | Conteneur GDAL `ageroute-geoconv` : hébergement de l'image (environ 600 Mo, empreinte épinglée), cadence de mise à jour, profil seccomp, scan de vulnérabilités, antivirus des fichiers déposés | désactivé par défaut ; conditions non remplies | `LOT-B2-RAPPORT.md` J.2 à J.5 |
| A | Plafonds GDAL de production : 50 000 objets, 25 Mo en entrée, 80 Mo en sortie, 90 s, 2 jobs par compte, 3 par projet, file de 20, 12 créations par heure | valeurs de départ | idem J.1 |
| A | Plafonds de l'analyse 2D, du comptage et de l'analyse persistée (défaut D4 du pilote) : 5 000 objets linéaires et 200 000 sommets par défaut, mesurés sur un poste chargé ; au-delà, refus 422 `ANALYSE_TROP_VOLUMINEUSE` en moins d'une seconde. À fixer après mesure sur le serveur réel (banc `projets-voirie-capacite` avec `PV_CAPACITE_MESURE=1`). | 5 000 / 200 000 | `CORRECTIFS-PILOTE-D4-D7.md` |
| B | Traitement asynchrone des très gros projets (au-delà des plafonds) et borne mémoire de l'analyse 2D sur un très grand plan | refus 422, pas de traitement en tâche de fond | idem, `LOT-X1-RAPPORT.md` section 8 |
| B | Dossiers de couverture regroupés par axe (défaut D7) : deux axes distincts de même nom, sans colonne `identifiant` dans le mapping, sont réunis en un seul dossier | nom normalisé, sinon identifiant mappé | `CORRECTIFS-PILOTE-D4-D7.md` |
| B | Rétention du spool GDAL et droit de purge du backend | 24 h (72 h au plus) | `LOT-B2-RAPPORT.md` J.4 |
| C | Politique d'échec par objet d'un fichier converti | fichier entier refusé | idem J.7 |

## 7. Ce qui reste à la main du responsable, quoi qu'il arrive

- L'étape 9 du script `infra/deployer-console.sh` (`DEPLOYER`) : attestation GLPI (serveur de rebond corrigé, cause de l'arrêt sshd établie, secrets renouvelés). Elle n'est jamais automatisée.
- L'attribution de la clé de module `projets-voirie` aux comptes après le déploiement.
- L'activation de GDAL (`PROJETS_VOIRIE_GDAL=1`), seulement après les décisions de la section 6.

## 8. Décisions du 30/11/2026

| Sujet | Décision | Décidé par |
|---|---|---|
| Livraison | La vague 3, le dernier relevé de terrain et, s'il passe sa revue, le tronçon en direct (lot G1) partent en production sans nouvelle consultation ; l'étape 9 du script (`DEPLOYER`) reste l'attestation humaine de la section 7 | Utilisateur |
| Kissidougou | Le pilote avance sur le fichier de 36 axes tel que livré. L'écart avec les 31 axes du plan d'origine reste documenté et ouvert. Une future version CAO (DXF ou LandXML) entre par le circuit des versions : nouveau jeu en quarantaine, revue explicite des suppressions (409 `SUPPRESSIONS_A_REVOIR`), autorisation, retour arrière possible | Utilisateur |
| Données du pilote | Le plan d'axes et le réseau du concessionnaire ne sont jamais dans le dépôt, les tests ni les rapports ; ils sont déposés en production par un ADMIN, par l'interface, après le déploiement (`PROCEDURE-KISSIDOUGOU.md`) | Architecte |

## 9. Décision du 15/12/2026 : ADMIN super-utilisateur

Décision de l'utilisateur, citée telle quelle : « En tant qu'ADMIN on doit avoir tous les droits et valider tout. La règle s'applique aux autres comptes, pas à ADMIN. ADMIN est le super-utilisateur : il valide tout, modifie tout, fait tout ce qui est possible dans tous les modules et a accès à tout. »

Elle révise, **pour le seul rôle ADMIN**, les lignes suivantes, qui restent en vigueur telles quelles pour GESTIONNAIRE, INSPECTEUR et LECTEUR. Les lignes d'origine ne sont pas réécrites.

| Ligne révisée | Avant | À compter du 15/12/2026 | Décidé par |
|---|---|---|---|
| §1 « Classe de précision et corridor de comparaison » | barème par classe seulement dans une règle approuvée par un ADMIN autre que son auteur | un ADMIN qui approuve sa propre règle rend aussi son barème applicable ; la règle est marquée `autoValidationAdmin` en base et dans l'audit. Les auto-approbations antérieures (non marquées) restent sans barème | Utilisateur |
| §1 « Approbation de sa propre règle de rapprochement » | interdite, même avec dérogation | permise à un ADMIN, sans dérogation, tracée (`autoValidationAdmin: true`) | Utilisateur |
| §1 « Dérogation d'export » | accordée par un ADMIN à une autre personne | un ADMIN peut se l'accorder à lui-même (marquée `autoValidationAdmin`) ; nominative, à usage unique, consommée après l'envoi complet : inchangé | Utilisateur |
| §2 « Documents : le déposant ne valide jamais sa pièce, sans dérogation » | sans dérogation, pour tous | un ADMIN valide la pièce qu'il a déposée (marquée `autoValidationAdmin`) ; le GESTIONNAIRE déposant reste refusé | Utilisateur |
| §2 « Référentiels et configuration » (question A) | approbation immédiate, historisée | inchangé (déjà sans second ADMIN) | Utilisateur |
| Matrice du workflow (`profils.noyau.ts`, `DROITS_SOCLE`) | décision de conflit, clôture, règle de conflit, récolement, tâche : dérogation motivée exigée de l'auteur | un ADMIN auteur passe sans dérogation ; la colonne de dérogation reçoit un texte fixe qui le dit (« Auto-validation par un administrateur… ») et l'audit porte `autoValidationAdmin: true` | Utilisateur |

Ce qui reste interdit même à l'ADMIN (règles impératives d'`AGENTS.md`, non levées par l'utilisateur) : écriture non auditée, suppression physique, changement de schéma hors migration versionnée, modification des données existantes par ce changement, données incohérentes (transition d'état impossible, version concurrente, valeur invalide, justification minimale). Détail et inventaire : `docs/securite/CONTROLE-ACCES.md` section 4.3 et `docs/reports/ADMIN-SUPER-UTILISATEUR-RAPPORT.md`.


## Décisions prises le 16/12/2026 sur délégation

Le DSI m'a délégué ces arbitrages par écrit le 16/12/2026 (« pour les décisions prends-les, je te fais confiance »). Même cadre que
`docs/pilotage/DECISIONS-PRISES-SUR-DELEGATION.md` : la délégation porte sur la conduite du logiciel, pas sur une valeur, un texte ou
une donnée qui relève de l'AGEROUTE ; chaque décision est réversible.

| Question | Décision | Pourquoi |
|---|---|---|
| Section 1, décisions de l'architecte | **Toutes confirmées.** | Prudentes, déjà appliquées et testées ; aucune ne crée de donnée officielle. |
| Référentiels et configuration : écriture ADMIN = approbation immédiate | **Confirmé** (pas de second ADMIN). | Petite équipe ; l'audit trace chaque écriture et la décision du 15/12 fait de l'ADMIN un super-utilisateur. |
| Documents : le déposant ne valide pas sa pièce | **Confirmé pour les autres rôles** ; un ADMIN peut valider la sienne (décision ADMIN super-utilisateur du 15/12). | Cohérence avec la règle des quatre yeux et avec la décision du 15/12. |
| Dérogation d'export pour un GESTIONNAIRE | **Oui, nominative, sans révocation** (usage unique, 24 h). | Déjà bornée par l'usage unique et la durée. |
| Document `VALIDE` erroné | **Retrait ADMIN ou nouvelle version**, jamais de modification en place. | Garde l'historique. |
| Corridor interrégional | **Sous la nation** (comptes nationaux seulement). | Pas de nouveau modèle de périmètre sans besoin avéré. |
| `RESTREINT_PROJET` exportable sans dérogation | **Oui.** | Sinon les plans d'axes deviennent inexportables. |
| Valeurs de protection des exports, tolérance LandXML (10 mm), spirales refusées, types de document obligatoires, archive non signée (manifeste SHA-256) | **Valeurs actuelles retenues.** | Valeurs de départ prudentes, réglables par administration. |
| Pièce `VALIDE` exigée pour annoncer une fonction | **Non.** | Un jeu autorisé suffit ; évite de bloquer l'usage. |
| Source de référence par réseau | **Toutes les sources autorisées comptent**, double compte signalé. | Aucune source n'est aujourd'hui désignée comme maîtresse. |
| Codes de méthode d'acquisition en double | **Tous restent actifs** jusqu'à la revue par un ADMIN. | Désactiver est réversible et relève de l'administration courante. |
| Kissidougou (36 axes contre 31), limites administratives officielles, précisions par méthode, hébergement et plafonds GDAL, règles et rattachements anciens à revoir | **Non tranchables par délégation** : ils attendent une donnée, une explication de l'entreprise ou un moyen d'exploitation. Valeurs provisoires conservées, étiquetées. | Aucune valeur inventée (V10, § A.5.11). |

**Réglages de la collecte (lots G1 et D-C1).** Les valeurs par défaut des paramètres de collecte (`configuration_collecte`, historique
en ajout seul) sont **retenues comme valeurs de production**. Le tronçon identifié en direct (lot G1) est en production depuis le
02/12/2026. Rien n'est modifié dans le code par cette décision.
