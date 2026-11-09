# Procédure du pilote local du module « Projets de voirie et réseaux »

Comment monter, sur un poste de développement, une base **jetable** qui porte toutes les migrations du dépôt, des comptes de test et le backend et le frontend du dépôt, pour rejouer un pilote (dépôt de fichiers réels, contrôles, analyses) **sans toucher la production**. La procédure a été exécutée le 08/11/2026 depuis le commit `3c40dd1` (99 migrations). Elle ne contient ni identifiant, ni mot de passe, ni donnée de projet : tout ce qui est généré vit hors du dépôt et disparaît avec le conteneur.

Ce document est une procédure, pas un compte rendu : les mesures et les défauts relevés pendant le pilote sont consignés hors dépôt (les fichiers du pilote sont confidentiels).

## 0. Règles

- Jamais sur la production, jamais sur un serveur distant, jamais sur le conteneur `bdri-dev-db` d'un autre travail. Conteneur propre, port propre, base nommée par vous, supprimés à la fin.
- Les fichiers réels d'un concessionnaire ou d'une entreprise sont **confidentiels** : ils ne vont ni dans le dépôt, ni dans un commit, ni dans un rapport qui sort du dossier de travail. Les rapports ne portent que des agrégats (nombres, longueurs, durées).
- Aucun code applicatif n'est modifié pour le pilote : ce qui ne marche pas est consigné comme défaut.

## 1. Prérequis

- Docker Desktop lancé (sur ce poste : chemin hors `Program Files`, voir la mémoire utilisateur `docker-dev-apres-redemarrage`).
- Node.js (le dépôt utilise la version 24) et les dépendances installées dans `backend/` et `frontend/` (dans les worktrees de ce poste, `node_modules` est une jonction vers un autre worktree : ne pas lancer `prisma generate` sans raison, il modifie le client de tous les worktrees).
- Image `postgis/postgis:17-3.5` (celle des bancs d'intégration).

## 2. Base jetable

```bash
# Mot de passe de base généré, écrit dans un fichier de travail hors dépôt (jamais affiché, jamais commité)
PGPW=$(head -c 24 /dev/urandom | base64 | tr -d '/+=' | head -c 24)
docker run -d --name pilote-kissi-db -e POSTGRES_PASSWORD="$PGPW" -e POSTGRES_USER=pilote -e POSTGRES_DB=postgres \
  -p 127.0.0.1:5476:5432 postgis/postgis:17-3.5
# attendre la fin de l'initialisation (l'image redémarre PostgreSQL une fois ; pg_isready répond « shutting down » entre-temps)
until docker logs pilote-kissi-db 2>&1 | grep -q "PostgreSQL init process complete"; do sleep 2; done; sleep 5
docker exec pilote-kissi-db psql -U pilote -d postgres -c "CREATE DATABASE kissi_pilote"
docker exec pilote-kissi-db psql -U pilote -d kissi_pilote -c "CREATE EXTENSION IF NOT EXISTS postgis"
```

Écoute sur `127.0.0.1` seulement : la base n'est pas joignable depuis le réseau.

## 3. Appliquer les 99 migrations

`prisma migrate deploy` **échoue sur une base vierge** à la 12e migration (`20260702140000_decomptes` : clé étrangère `uuid` vers `marches.id` en `text`, défaut D-10 documenté dans `backend/prisma/descentes/README.md` et `docs/phase5/MIGRATIONS-NON-REJOUABLES.md`). Mesuré le 08/11 : arrêt après 50 s, erreur `P3018`, code PostgreSQL `42804`.

Le dépôt fournit le **pont** du banc des descentes (`backend/prisma/descentes/ponts/20260702110000_marches_bailleurs_avancement.sql`), qui amène `marches.id` au type de production. Pour rejouer la chaîne sans modifier le dépôt, on construit une **copie** du dossier de migrations **hors dépôt**, dans laquelle le pont est inséré comme migration entre la 11e et la 12e :

```bash
W=/chemin/du/worktree ; T=/chemin/de/travail/hors/depot
mkdir -p "$T/prisma-pilote" && cp -r "$W/backend/prisma/migrations" "$T/prisma-pilote/" && cp "$W/backend/prisma/schema.prisma" "$T/prisma-pilote/"
mkdir "$T/prisma-pilote/migrations/20260702120000_pont_derive_pilote"
cp "$W/backend/prisma/descentes/ponts/20260702110000_marches_bailleurs_avancement.sql" "$T/prisma-pilote/migrations/20260702120000_pont_derive_pilote/migration.sql"
cd "$W/backend"
DATABASE_URL="postgresql://pilote:<mot de passe>@127.0.0.1:5476/kissi_pilote?schema=public" \
  npx prisma migrate deploy --schema "$T/prisma-pilote/schema.prisma"
```

Résultat le 08/11 : 100 migrations appliquées (99 du dépôt + le pont) en 1 min 40 s. Le pont est un artefact de **ce poste** : il n'existe pas en production (construite par `db push`), et la base obtenue a donc une ligne `_prisma_migrations` de plus que la production. Ne jamais copier ce dossier dans `backend/prisma/migrations`.

Contrôles (tous passés le 08/11) :

```sql
SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;   -- 100
SELECT to_regclass('public.referents_concessionnaire'), to_regclass('public.reseau_relations'), to_regclass('public.projets_voirie_import_evenements'); -- aucun NULL
SELECT enum_range(NULL::"FormatJeuProjet");   -- {KML,GEOJSON,KMZ,GPX,CSV}
SELECT count(*) FROM regles_conflit_projet WHERE code = 'RC-2D-0.1' AND version = 0;   -- 1
```

## 4. Comptes de test (graine locale)

Pas de `prisma/seed.ts` (il crée du patrimoine de démonstration et exige une adresse d'administrateur) : une graine minimale, hors dépôt, sur le modèle de `e2e/lib/donnees.ts` :

- 8 régions (`regions`) ;
- un `ADMIN`, un `GESTIONNAIRE`, un `LECTEUR` avec `modulesAutorises = {dashboard, projets-voirie}` ; un `LECTEUR` sans la clé de module ; un `LECTEUR` avec la clé mais rattaché à une autre région que le projet (`perimetres_comptes`, colonne `accordeParId` obligatoire) ;
- adresses sur le domaine réservé `.invalid`, mots de passe tirés au hasard, hachés en Argon2id (`argon2` du backend), écrits dans un fichier de travail en mode 600, jamais dans un rapport.

Si le pilote a besoin d'un référentiel (contrôle « aucune écriture dans `troncons`/`ouvrages` »), insérer quelques lignes **synthétiques** (tracés inventés) ; ne jamais y copier le fichier réel.

## 5. Backend et frontend locaux

Backend (port à vous, ici 4100), variables dans l'environnement du processus, jamais dans un `.env` du dépôt :

```bash
export DATABASE_URL="postgresql://pilote:<mot de passe>@127.0.0.1:5476/kissi_pilote?schema=public"
export PORT=4100 NODE_ENV=development CORS_ORIGIN="http://127.0.0.1:5276"
export JWT_ACCESS_SECRET="<48 caractères aléatoires>" JWT_REFRESH_SECRET="<48 caractères aléatoires>"
cd backend && npx tsx src/server.ts
```

Frontend : une configuration Vite **hors dépôt** qui étend `frontend/vite.config.ts` (même principe qu'`e2e/vite.e2e.config.ts`) avec `root` = le dossier `frontend`, un `cacheDir` hors dépôt, `host: "127.0.0.1"`, `port: 5276`, `strictPort: true` et le proxy `/api` vers `http://127.0.0.1:4100`. Le fichier doit être en `.ts` (le `vite.config.ts` du dépôt importe `./vite-plugin-precache` sans extension, ce qu'un `.mjs` ne résout pas). Puis `cd frontend && npx vite --config <ce fichier>`.

Utiliser **`127.0.0.1` des deux côtés** (pas `localhost`) : le cookie de session et le contrôle d'origine exigent la même origine au caractère près (note d'`e2e/lib/env.ts`).

Contrôles : `GET /api/v2/projets-voirie` sans jeton → 401 ; connecté `ADMIN`, `GESTIONNAIRE`, `LECTEUR` avec la clé → 200 `{ projets: [] }` ; `LECTEUR` sans la clé → 403.

## 6. Empreintes du référentiel (avant / après)

Pour prouver qu'aucune table hors module n'est écrite : un `psql \gexec` qui, pour chaque table publique hors module, hors `audit_logs`, `users`, `refresh_tokens`, `_prisma_migrations` et tables de snapshots, rend `count(*)` et `md5(string_agg(ligne::text ORDER BY ligne::text))`. 90 tables le 08/11, 48 s. À lancer avant le premier dépôt et après la dernière analyse, puis `diff`.

## 7. Retour arrière des migrations du module

Le banc `backend/prisma/descentes/verifier.sh` tourne **dans** le conteneur (il a besoin de `psql` et crée ses bases `rt_<pid>_*`) :

```bash
docker cp backend/prisma pilote-kissi-db:/tmp/prisma-verif
docker exec -e PGUSER=pilote pilote-kissi-db bash /tmp/prisma-verif/descentes/verifier.sh --seulement <migration> --jusqua <migration>
```

Il ne touche pas `kissi_pilote`. Pour une descente **réelle** sur la base du pilote (ordre inverse, une transaction par fichier) : `docker exec -i pilote-kissi-db psql -U pilote -d kissi_pilote -v ON_ERROR_STOP=1 -1 -f - < backend/prisma/descentes/<migration>.sql`, après avoir arrêté le backend ; une descente dont les tables portent des lignes **refuse** (`DESCENTE REFUSEE`) sans `SET LOCAL bdri.perte_autorisee = 'OUI'` (`DEPLOIEMENT-MODULE.md`, section 4).

## 8. Pièges rencontrés le 08-09/11 (poste partagé)

- **Client Prisma partagé** : `backend/node_modules` des worktrees de ce poste est une jonction commune. Si un autre travail régénère le client sur un schéma plus récent, le backend du pilote répond 500 (`P2022`, colonne inconnue) au redémarrage suivant. Parade sans toucher au dépôt : générer un client hors dépôt depuis `backend/prisma/schema.prisma` (copie avec `output` pointant hors dépôt, dans un dossier qui porte son propre `package.json` et une jonction `node_modules`, sinon `prisma generate` lance de lui-même un `npm install` dans un dossier parent), puis lancer le backend avec un préchargement Node (`NODE_OPTIONS=--require <fichier>`) qui redirige la résolution de `@prisma/client` vers ce client.
- **Git Bash sous Windows** : `docker exec ... /tmp/...` est réécrit en chemin Windows ; préfixer par `MSYS_NO_PATHCONV=1` (banc `verifier.sh`).
- **Réglage `jit` de PostgreSQL** : l'image `postgis/postgis:17-3.5` a `jit = on`. Les durées des analyses du module en dépendent fortement ; noter le réglage avec chaque mesure et comparer, si besoin, après `ALTER DATABASE <base> SET jit = off` (nouvelles connexions seulement : redémarrer le backend).
- **Plafond de connexion** : `/api/auth/login` est limité à 10 essais par 15 min et par adresse ; un navigateur piloté peut annoncer sa propre adresse par `X-Forwarded-For` (même parade que les tests de bout en bout). Le jeton d'accès des comptes de test expire : prévoir de se reconnecter.
- **Navigateur piloté** : la version de Chromium attendue par Playwright peut manquer ; `executablePath` vers le Chrome installé convient. Bloquer les adresses externes (fonds de carte) dans le contexte du navigateur pour qu'aucune emprise consultée ne sorte du poste.

## 9. Nettoyage

```bash
docker rm -f -v pilote-kissi-db
```

puis supprimer le dossier de travail (identifiants générés, copies des fichiers réels, configuration Vite, cache Vite), arrêter les deux serveurs, vérifier `git status` du worktree (aucun fichier de données, aucun `.env`) et scanner les octets NUL des fichiers ajoutés.
