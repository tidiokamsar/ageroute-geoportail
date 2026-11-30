// Mesure du pack geographique (lot G1) sur un reseau SYNTHETIQUE a l'echelle du registre.
// Voir docs/terrain/CONTRAT-TRONCON-EN-DIRECT.md et docs/reports/LOT-G1-RAPPORT.md. Lancer (DATABASE_URL pointe sur `replay`) :
//   npx tsx tests-integration/perf/pack-troncons-volume.mts
//
// CE QUE LE SCRIPT FABRIQUE (aucune donnee reelle) : 8 regions ; 1 690 troncons classes aux densites de sommets mesurees le 01/09/2026
// sur la production (nationales 12 sommets par km, regionales 2,2) ; 260 000 voies « promues » (`voirie_locale:`), dont 90 000 dans une
// region dense. LA REPARTITION PAR REGION ET LA FORME DES TRACES SONT SUPPOSEES : ce script mesure un ordre de grandeur, pas la production.
// Il se rejoue tel quel sur une copie anonymisee du reseau reel pour obtenir les vrais chiffres.
//
// CE QU'IL MESURE : par tolerance de simplification, le nombre de troncons et de sommets, les octets bruts (JSON) et compresses (gzip,
// niveau par defaut, celui de l'intergiciel `compression`), le temps de preparation, l'ecart maximal du trace simplifie, l'erreur
// d'abscisse induite ; le pack avec la voirie ; le corridor d'une mission ; le plafond de 80 000 troncons.
import { gzipSync } from "node:zlib";
import { randomUUID } from "node:crypto";
import { ouvrirBancClone } from "../lib/banc-clone.mts";
import { verifier, conclure } from "../lib/verdict.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(BigInt.prototype as any).toJSON = function () { return this.toString(); };

const banc = await ouvrirBancClone("essai_pack_volume");
// `banc.imp` resout `src/` depuis le dossier du script lance : ce script vit un cran plus bas, il importe donc par chemin relatif,
// APRES la bascule de DATABASE_URL vers le clone (faite par `ouvrirBancClone`).
const { prisma } = await import("../../src/lib/prisma.ts");
const { lirePack, ErreurPack } = await import("../../src/terrain-direct/pack.service.ts");

const sql = async <T = Record<string, unknown>>(texte: string, ...params: unknown[]): Promise<T[]> => prisma.$queryRawUnsafe(texte, ...params);
const ko = (octets: number) => `${(octets / 1024).toFixed(0)} ko`;
const VOIRIE = Number(process.env.PACK_VOIRIE ?? 260_000);

/** Un lot de troncons synthetiques : trace sinueux (ondulation large) plus un bruit de numerisation de 2 m. Tirage aleatoire : les chiffres varient de quelques pour cent d'un lancement a l'autre. */
async function fabriquer(o: { prefixe: string; classe: string; n: number; sommets: string; pasM: number; ampM: number; lambdaM: number; region: string; source: string | null }) {
  await sql(`
    INSERT INTO troncons (id, code, nom, classe, "regionId", "longueurKm", revetement, etat, "pkDebut", "pkFin", geom, "sourceReference", "updatedAt")
    SELECT gen_random_uuid()::text, '${o.prefixe}-' || k.g, 'Route synthetique ${o.prefixe} ' || k.g, '${o.classe}'::"ClasseRoute", k.region,
           round((k.n * ${o.pasM} / 1000.0)::numeric, 2)::float8, 'BITUME', 'BON', 0, CASE WHEN '${o.classe}' = 'RN' THEN round((k.n * ${o.pasM} / 1000.0)::numeric, 2)::float8 ELSE 0 END,
           (SELECT ST_SetSRID(ST_MakeLine(array_agg(ST_MakePoint(
                     k.x0 + ((i * ${o.pasM}) * cos(k.h) - (${o.ampM} * sin(i * ${o.pasM} / ${o.lambdaM}::float8 + k.phase) + 2 * sin(i * 1.7 + k.g)) * sin(k.h)) / 109700.0,
                     k.y0 + ((i * ${o.pasM}) * sin(k.h) + (${o.ampM} * sin(i * ${o.pasM} / ${o.lambdaM}::float8 + k.phase) + 2 * sin(i * 1.7 + k.g)) * cos(k.h)) / 110600.0) ORDER BY i)), 4326)
              FROM generate_series(0, k.n) i),
           ${o.source === null ? "NULL" : `'${o.source}' || k.g`}, now()
      FROM (SELECT g, (${o.sommets})::int AS n, (${o.region})::int AS region, random() * 6.283 AS h, random() * 6.283 AS phase, random() AS rx, random() AS ry FROM generate_series(1, ${o.n}) g) base
      CROSS JOIN LATERAL (SELECT base.g, base.n, base.h, base.phase, r.id AS region, r.lon0 + base.rx * 0.9 AS x0, r.lat0 + base.ry * 0.9 AS y0
                            FROM regions_vol r WHERE r.rang = base.region) k`);
}

async function main() {
  // ---------------------------------------------------------------- Reseau synthetique
  const t0 = performance.now();
  await sql(`CREATE TABLE regions_vol (rang int PRIMARY KEY, id int, lon0 float8, lat0 float8)`);
  for (let r = 1; r <= 8; r++) {
    await sql(`INSERT INTO regions (nom) VALUES ($1)`, `Region volume ${r}`);
    await sql(`INSERT INTO regions_vol SELECT $1, id, $2, $3 FROM regions WHERE nom = $4`, r, -14.5 + ((r - 1) % 4) * 1.2, 8 + Math.floor((r - 1) / 4) * 1.5, `Region volume ${r}`);
  }
  // Classes : effectifs du registre (621 nationales, 1 029 regionales, 40 urbaines), repartis egalement sur les 8 regions.
  await fabriquer({ prefixe: "VN", classe: "RN", n: 621, sommets: "150", pasM: 84, ampM: 150, lambdaM: 800, region: "1 + g % 8", source: null });
  await fabriquer({ prefixe: "VR", classe: "RR", n: 1029, sommets: "28", pasM: 464, ampM: 200, lambdaM: 1500, region: "1 + g % 8", source: null });
  await fabriquer({ prefixe: "VU", classe: "RU", n: 40, sommets: "12", pasM: 75, ampM: 20, lambdaM: 200, region: "1", source: null });
  // Voirie promue : 90 000 voies dans la region 1 (dense), le reste reparti sur les 7 autres.
  const dense = Math.min(90_000, Math.round(VOIRIE * 0.35));
  await fabriquer({ prefixe: "VV1", classe: "NON_CLASSEE", n: dense, sommets: "4 + g % 5", pasM: 50, ampM: 15, lambdaM: 120, region: "1", source: "voirie_locale:vol/a" });
  await fabriquer({ prefixe: "VV", classe: "NON_CLASSEE", n: VOIRIE - dense, sommets: "4 + g % 5", pasM: 50, ampM: 15, lambdaM: 120, region: "2 + g % 7", source: "voirie_locale:vol/b" });
  // 1 172 ouvrages (effectif du registre), poses sur des troncons classes.
  await sql(`
    INSERT INTO ouvrages (id, nom, type, etat, "regionId", "tronconId", pk, geom, "updatedAt")
    SELECT gen_random_uuid()::text, 'Ouvrage synthetique ' || row_number() OVER (), 'PONT', 'MOYEN', t."regionId", t.id, 0, ST_LineInterpolatePoint(t.geom, 0.37), now()
      FROM (SELECT id, "regionId", geom FROM troncons WHERE "sourceReference" IS NULL ORDER BY id LIMIT 1172) t`);
  await sql(`ANALYZE troncons`); await sql(`ANALYZE ouvrages`);
  const eff = (await sql<{ classes: bigint; voirie: bigint; sommets: bigint; km: number }>(
    `SELECT count(*) FILTER (WHERE "sourceReference" IS NULL) classes, count(*) FILTER (WHERE "sourceReference" IS NOT NULL) voirie,
            sum(ST_NPoints(geom)) FILTER (WHERE "sourceReference" IS NULL) sommets, sum(ST_Length(geom::geography)) FILTER (WHERE "sourceReference" IS NULL) / 1000 km FROM troncons`))[0];
  console.log(`\nReseau synthetique fabrique en ${((performance.now() - t0) / 1000).toFixed(1)} s : ${eff.classes} troncons classes (${eff.sommets} sommets, ${Math.round(eff.km)} km), ${eff.voirie} voies promues, 1 172 ouvrages, 8 regions.`);
  verifier("le reseau classe synthetique est a l'echelle du registre (1 690 troncons, de l'ordre de 100 000 sommets et 21 000 km)", Number(eff.classes) === 1690 && Number(eff.sommets) > 90_000 && Number(eff.sommets) < 140_000 && eff.km > 18_000 && eff.km < 25_000, eff);

  const admin = { id: randomUUID(), role: "ADMIN" };
  const regions = await sql<{ rang: number; id: number }>(`SELECT rang, id FROM regions_vol ORDER BY rang`);
  const R = (rang: number) => Number(regions.find((x) => x.rang === rang)!.id);

  /** Telecharge toutes les pages comme le ferait l'appareil, et mesure. */
  async function mesurer(options: Record<string, unknown>) {
    const debut = performance.now();
    let apres: string | undefined; let brut = 0; let gz = 0; let troncons = 0; let pages = 0; let ouvrages = 0; let lePlusLong = 0; let caracteresTrace = 0;
    let empreinte = "";
    for (;;) {
      const t = performance.now();
      const page = await lirePack(admin, null, { corridorKm: 5, reseau: "reference", toleranceM: 5, limite: 1000, resume: false, ...options, apres });
      lePlusLong = Math.max(lePlusLong, performance.now() - t);
      const texte = Buffer.from(JSON.stringify(page), "utf8");
      brut += texte.length; gz += gzipSync(texte).length; troncons += page.troncons.length; ouvrages += page.ouvrages.length; pages += 1;
      for (const x of page.troncons) caracteresTrace += x.trace.length;
      empreinte = page.empreinte;
      if (page.page.suivant === null) break;
      apres = Buffer.from(page.page.suivant, "base64url").toString("utf8");
    }
    return { troncons, ouvrages, pages, brut, gz, ms: Math.round(performance.now() - debut), pageMaxMs: Math.round(lePlusLong), caracteresTrace, empreinte };
  }

  // ---------------------------------------------------------------- 1. Reseau classe d'une region, par tolerance
  console.log("\n== 1. Reseau classe d'UNE region (region 2), par tolerance de simplification ==");
  console.log("tolerance | troncons | sommets | brut | gzip | temps | ecart max du trace | erreur d'abscisse max (p95)");
  const lignes: Record<number, Awaited<ReturnType<typeof mesurer>>> = {};
  for (const tol of [0, 2, 5, 10, 20]) {
    const m = await mesurer({ regionId: R(2), toleranceM: tol });
    lignes[tol] = m;
    const deg = tol / 111_320;
    const g = tol === 0 ? `t.geom` : `ST_SimplifyPreserveTopology(t.geom, ${deg})`;
    const q = (await sql<{ sommets: bigint; h: number; amax: number; a95: number }>(`
      WITH s AS (SELECT t.id, t.geom, ${g} AS gs, ST_Length(t.geom::geography) AS l FROM troncons t WHERE t."regionId" = $1 AND t."sourceReference" IS NULL),
           p AS (SELECT s.*, ST_LineInterpolatePoint(s.geom, f) AS pt, f FROM s, unnest(ARRAY[0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95]) f),
           e AS (SELECT abs(ST_LineLocatePoint(gs, pt) * l - f * l) AS da FROM p)
      SELECT (SELECT sum(ST_NPoints(gs)) FROM s) sommets, (SELECT max(ST_HausdorffDistance(geom, gs)) * 111320 FROM s) h,
             (SELECT max(da) FROM e) amax, (SELECT percentile_cont(0.95) WITHIN GROUP (ORDER BY da) FROM e) a95`, R(2)))[0];
    console.log(`${String(tol).padStart(6)} m | ${String(m.troncons).padStart(8)} | ${String(q.sommets).padStart(7)} | ${ko(m.brut).padStart(8)} | ${ko(m.gz).padStart(7)} | ${String(m.ms).padStart(5)} ms | ${q.h.toFixed(2).padStart(6)} m | ${q.amax.toFixed(1)} m (${q.a95.toFixed(1)} m)`);
    if (tol > 0) verifier(`tolerance ${tol} m : l'ecart maximal du trace simplifie reste sous la tolerance annoncee`, q.h <= tol + 0.01, q.h);
  }
  verifier("le pack classe d'une region a 5 m tient en une page et en moins de 100 ko compresses", lignes[5].pages === 1 && lignes[5].gz < 100 * 1024, lignes[5]);
  verifier("simplifier a 5 m reduit le pack par rapport au trace d'origine", lignes[5].brut < lignes[0].brut && lignes[5].gz < lignes[0].gz, { brut0: lignes[0].brut, brut5: lignes[5].brut });

  // ---------------------------------------------------------------- 2. Avec la voirie
  console.log("\n== 2. Avec la voirie promue (reseau=tout), tolerance 5 m ==");
  const tout2 = await mesurer({ regionId: R(2), reseau: "tout" });
  console.log(`region 2 (classe + voirie) : ${tout2.troncons} troncons, ${tout2.pages} pages, ${ko(tout2.brut)} bruts, ${ko(tout2.gz)} gzip, ${tout2.ms} ms au total, page la plus longue ${tout2.pageMaxMs} ms`);
  verifier("une region avec sa voirie se telecharge en pages de 1 000 troncons, chacune en moins de 15 s", tout2.troncons > 20_000 && tout2.pageMaxMs < 15_000, tout2);
  let plafond: unknown = null;
  try { await lirePack(admin, null, { regionId: R(1), corridorKm: 5, reseau: "tout", toleranceM: 5, limite: 1000, resume: true }); } catch (e) { plafond = e; }
  verifier("region dense (plus de 80 000 troncons avec la voirie) : 422 PACK_TROP_GRAND, avec le nombre et le plafond",
    plafond instanceof ErreurPack && plafond.status === 422 && plafond.code === "PACK_TROP_GRAND" && plafond.details.plafond === 80_000 && Number(plafond.details.troncons) > 80_000,
    plafond instanceof ErreurPack ? plafond.details : String(plafond));
  const classe1 = await mesurer({ regionId: R(1) });
  console.log(`region 1 dense, reseau classe seul : ${classe1.troncons} troncons, ${ko(classe1.brut)} bruts, ${ko(classe1.gz)} gzip, ${classe1.ms} ms`);

  // ---------------------------------------------------------------- 3. Corridor d'une mission
  console.log("\n== 3. Corridor d'une mission (compte national, mission seule) ==");
  const createur = await prisma.user.create({ data: { email: "volume@g1.invalid", nomComplet: "Volume", passwordHash: "x", role: "ADMIN", modulesAutorises: [] } });
  const compte = { id: createur.id, role: "ADMIN" };
  const mission = await prisma.mission.create({ data: { code: "VOL-M1", intitule: "Mission volume", type: "SURVEILLANCE", createurId: createur.id } });
  // Itineraire de 120 km a travers les regions 2 et 3.
  const r2 = (await sql<{ lon0: number; lat0: number }>(`SELECT lon0, lat0 FROM regions_vol WHERE rang = 2`))[0];
  await sql(`UPDATE missions SET itineraire = ST_SetSRID(ST_MakeLine(ST_MakePoint($1, $2), ST_MakePoint($3, $4)), 4326) WHERE id = $5`, r2.lon0 + 0.3, r2.lat0 + 0.45, r2.lon0 + 1.4, r2.lat0 + 0.45, mission.id);
  for (const [reseau, km] of [["reference", 5], ["reference", 20], ["tout", 5]] as const) {
    const debut = performance.now();
    let apres: string | undefined; let n = 0; let brut = 0; let gz = 0;
    for (;;) {
      const page = await lirePack(compte, null, { missionId: mission.id, corridorKm: km, reseau, toleranceM: 5, limite: 1000, resume: false, apres });
      const texte = Buffer.from(JSON.stringify(page), "utf8"); brut += texte.length; gz += gzipSync(texte).length; n += page.troncons.length;
      if (page.page.suivant === null) break;
      apres = Buffer.from(page.page.suivant, "base64url").toString("utf8");
    }
    console.log(`corridor ${km} km, reseau ${reseau} : ${n} troncons, ${ko(brut)} bruts, ${ko(gz)} gzip, ${Math.round(performance.now() - debut)} ms`);
    if (reseau === "reference" && km === 5) verifier("le corridor de 5 km d'un itineraire de 120 km ne rend qu'une petite part du reseau classe", n > 0 && n < 400, n);
  }

  // ---------------------------------------------------------------- 4. L'en-tete seul (verification de fraicheur)
  console.log("\n== 4. En-tete seul (resume=1) : ce que l'appareil demande pour savoir si son pack est a jour ==");
  for (const [nom, o] of [["region 2, classe", { regionId: R(2) }], ["region 2, avec voirie", { regionId: R(2), reseau: "tout" }]] as const) {
    const t = performance.now();
    const r = await lirePack(admin, null, { corridorKm: 5, reseau: "reference", toleranceM: 5, limite: 500, resume: true, ...o });
    console.log(`${nom} : ${Math.round(performance.now() - t)} ms, ${r.totaux.troncons} troncons, empreinte ${r.empreinte.slice(0, 8)}...`);
  }
  verifier("l'empreinte de l'en-tete seul est celle du pack telecharge", (await lirePack(admin, null, { regionId: R(2), corridorKm: 5, reseau: "reference", toleranceM: 5, limite: 500, resume: true })).empreinte === lignes[5].empreinte);
}

try {
  await main();
} catch (e) {
  console.error("ERREUR de la mesure :", e);
  process.exitCode = 1;
} finally {
  conclure();
  await prisma.$disconnect();
  if (process.env.PACK_GARDER !== "1") await banc.fermer();
}
