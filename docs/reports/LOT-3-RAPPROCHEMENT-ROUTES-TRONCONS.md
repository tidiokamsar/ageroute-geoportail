# Lot 3 : rapprochement des sections du fichier avec les tronçons existants

Fichier : « RESEAU ROUTIER NATIONAL.xls », 88 sections, 41 routes (RN1 à RN41), 7 536,5 km. Rapprochement rejoué sur la base de développement (réseau classé copié en lecture seule de la production le 14/12/2026). Code : `backend/src/reseau-national/rapprochement.ts` ; script : `backend/scripts/importer-reseau-national.ts --simuler --rapport`.

## Méthode

Les tronçons RN portent un code « GN N0001 3-1214 » : route 0001, **rang de section 3**, morceau 1214. Ce rang suit les lignes du fichier (RN2 : 7 rangs pour 7 lignes ; RN1 seule compte à partir de 0). Une section (route, rang) est rapprochée de tous les tronçons de ce rang, puis jugée :

| Correspondance | Règle |
|---|---|
| Partielle | écart de longueur ≤ 35 % et rangs cohérents ; c'est le plafond, car aucun contrôle de position géographique n'est réalisé |
| À vérifier | écart > 35 %, rangs incohérents, ou aucun tronçon |
| Sans correspondance | aucun tronçon à ce rang |

L'écart compare la **longueur géographique PostGIS** des tronçons retenus à la **distance du fichier**. Les localités (origine, extrémité) ne sont pas comparées : le référentiel des tronçons ne les porte pas. Une longueur totale et un rang ne démontrent pas que les lignes sont sur la bonne route. **Les anciens états Exacte/Forte étaient trop affirmatifs et ne validaient pas le tracé** ; depuis le garde-fou, route + rang + longueur donne au mieux « Partielle » et la confiance est plafonnée à 0,50. Il faut comparer les géométries aux traces de référence et contrôler les extrémités avant de certifier l'alignement.

## Résultat

| Correspondance | Sections |
|---|---|
| Exacte | 0 |
| Forte | 0 |
| Partielle | 87 |
| À vérifier | 1 |
| Sans correspondance | 0 |

548 liens section-tronçon. Aucun tronçon créé, modifié ni supprimé (vérifié par empreinte dans le banc).

## Sections non exactes

| Route | Rang | Origine | Extrémité | Distance fichier (km) | Longueur géo. (km) | Écart | Tronçons | Rang réf. | Rangs cohérents | Correspondance | Confiance | Situation |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| RN1 | 1 | Conakry | Pk36 | 36 | 33.234 | 7.7 % | 2 | 0 | oui | FORTE | 0.92 | SANS_INFORMATION |
| RN1 | 2 | Pk36 | Coyah | 16.042 | 17.82 | 11.1 % | 3 | 1 | oui | FORTE | 0.89 | SANS_INFORMATION |
| RN3 | 4 | Kolaboui | Tanènè (Boké) | 33.107 | 25.572 | 22.8 % | 4 | 4 | oui | PARTIELLE | 0.77 | SANS_INFORMATION |
| RN8 | 2 | Mali | Frt Sénégal | 82 | 58.09 | 29.2 % | 4 | 2 | oui | PARTIELLE | 0.71 | CONSTRUCTION_EN_COURS |
| RN11 | 1 | N'Zérékoré | Yomou | 69.374 | 59.072 | 14.8 % | 4 | 1 | oui | FORTE | 0.85 | CONSTRUCTION_EN_COURS |
| RN18 | 2 | Sinko | Frt Côte d'Ivoire | 125 | 80.175 | 35.9 % | 4 | 2 | oui | A_VERIFIER | 0.64 | SANS_INFORMATION |
| RN22 | 1 | Tanènè (Boké) | Sangaredi | 57.573 | 65.387 | 13.6 % | 5 | 1 | oui | FORTE | 0.86 | SANS_INFORMATION |
| RN28 | 1 | RN27(Trambaly) | Koubia | 44.317 | 31.465 | 29 % | 3 | 1 | oui | PARTIELLE | 0.71 | SANS_INFORMATION |
| RN34 | 1 | Koubia | Balaki | 87.667 | 96.363 | 9.9 % | 6 | 1 | oui | FORTE | 0.9 | SANS_INFORMATION |

Lecture : RN18 rang 2 (Sinko – frontière Côte d'Ivoire) annonce un chiffre rond de 125 km contre 80 km de tronçons ; à vérifier sur le terrain ou dans une autre source. Les trois partielles (RN3 rang 4, RN8 rang 2, RN28 rang 1) ont probablement des tronçons manquants dans le référentiel.

## Sections portant une situation de travaux

| Route | Rang | Origine | Extrémité | Distance fichier (km) | Longueur géo. (km) | Écart | Tronçons | Rang réf. | Rangs cohérents | Correspondance | Confiance | Situation |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| RN2 | 1 | Mamou | Faranah | 186.058 | 186.647 | 0.3 % | 13 | 1 | oui | EXACTE | 1 | RECONSTRUCTION_EN_COURS |
| RN2 | 3 | Kissidougou | Guéckédou | 81.303 | 81.382 | 0.1 % | 9 | 3 | oui | EXACTE | 1 | RECONSTRUCTION_EN_COURS |
| RN2 | 5 | Macenta | N'Zérékoré | 133.138 | 133.397 | 0.2 % | 11 | 5 | oui | EXACTE | 1 | EN_PROJET |
| RN2 | 6 | N'Zérékoré | Lola | 40.724 | 38.995 | 4.2 % | 8 | 6 | oui | EXACTE | 0.96 | EN_PROJET |
| RN2 | 7 | Lola | Frt Côte d'Ivoire | 40.589 | 40.378 | 0.5 % | 4 | 7 | oui | EXACTE | 0.99 | CONSTRUCTION_EN_COURS |
| RN3 | 5 | Boké | Frt Bissau | 88.274 | 89.364 | 1.2 % | 8 | 5 | oui | EXACTE | 0.99 | CONSTRUCTION_EN_COURS |
| RN5 | 1 | Mamou | Dalaba | 47.993 | 48.2 | 0.4 % | 4 | 1 | oui | EXACTE | 1 | RECONSTRUCTION_EN_COURS |
| RN5 | 2 | Dalaba | Pita | 53.824 | 54.081 | 0.5 % | 8 | 2 | oui | EXACTE | 1 | RECONSTRUCTION_EN_COURS |
| RN5 | 3 | Pita | Labé | 37.744 | 37.895 | 0.4 % | 6 | 3 | oui | EXACTE | 1 | RECONSTRUCTION_EN_COURS |
| RN5 | 4 | Labé | Kounsitel | 158.169 | 155.601 | 1.6 % | 11 | 4 | oui | EXACTE | 0.98 | SITUATION_PARTICULIERE |
| RN6 | 1 | Kissidougou | Kankan | 185.935 | 186.707 | 0.4 % | 15 | 1 | oui | EXACTE | 1 | RECONSTRUCTION_EN_COURS |
| RN7 | 1 | Kankan | Mandian | 87.426 | 86.653 | 0.9 % | 4 | 1 | oui | EXACTE | 0.99 | CONSTRUCTION_EN_COURS |
| RN8 | 1 | Labé | Mali | 108.272 | 109.485 | 1.1 % | 13 | 1 | oui | EXACTE | 0.99 | CONSTRUCTION_EN_COURS |
| RN8 | 2 | Mali | Frt Sénégal | 82 | 58.09 | 29.2 % | 4 | 2 | oui | PARTIELLE | 0.71 | CONSTRUCTION_EN_COURS |
| RN11 | 1 | N'Zérékoré | Yomou | 69.374 | 59.072 | 14.8 % | 4 | 1 | oui | FORTE | 0.85 | CONSTRUCTION_EN_COURS |
| RN19 | 1 | Lola | Thuo | 21.812 | 22.021 | 1 % | 2 | 1 | oui | EXACTE | 0.99 | CONSTRUCTION_EN_COURS |
| RN23 | 1 | Boké | Gaoual | 180.036 | 178.419 | 0.9 % | 9 | 1 | oui | EXACTE | 0.99 | MARCHE_ATTRIBUE |
| RN27 | 1 | Labé | Tougué | 82.126 | 81.396 | 0.9 % | 9 | 1 | oui | EXACTE | 0.99 | MARCHE_ATTRIBUE |
| RN27 | 2 | Tougué | Selouma | 110.334 | 108.097 | 2 % | 6 | 2 | oui | EXACTE | 0.98 | MARCHE_ATTRIBUE |
| RN30 | 1 | Bissikrima | Dinguiraye | 76.752 | 76.158 | 0.8 % | 5 | 1 | oui | EXACTE | 0.99 | CONSTRUCTION_EN_COURS |
| RN38 | 1 | Tinti Oulen | Sabadou Baranama | 54.648 | 53.911 | 1.3 % | 3 | 1 | oui | EXACTE | 0.99 | CONSTRUCTION_EN_COURS |
| RN38 | 2 | Sabadou Baranama | Frt Côte d'Ivoire | 62.263 | 61.479 | 1.3 % | 3 | 2 | oui | EXACTE | 0.99 | CONSTRUCTION_EN_COURS |

## Limites

- Le linéaire réellement concerné par les travaux n'est pas connu : le fichier ne localise pas les travaux dans la section (exemple : « 35 km en cours de reconstruction » sur RN2 rang 3, 81 km). Il n'est jamais calculé ; la couche colore la section entière et la fiche le dit.
- Aucune section n'est « achevée et confirmée » : le fichier n'en signale aucune.
