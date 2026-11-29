// Mesure des quatre lectures du dernier releve de terrain (lot F1), en A/B ENTRELACE sur la meme base, la meme machine et le meme instant.
//
// Prealable : la base d'essai (nom `essai_*`) du banc du lot, conservee par
//   TERRAIN_GARDER=1 npx tsx tests-integration/mises-a-jour-terrain.integration.mts
// puis, DATABASE_URL pointant DESSUS (garde : locale, nom essai_*) :
//   npx tsx tests-integration/perf/terrain-lectures.mts [repetitions] [NOM=chemin/vers/src ...]
// Sans variante, mesure l'arbre courant. Pour comparer avec une version anterieure, extraire ses sources sous `backend/` (les dependances
// sont alors resolues) : `git archive <commit> backend/src | tar -x -C .ab-<commit> --strip-components=1`, puis
//   npx tsx tests-integration/perf/terrain-lectures.mts 25 AVANT=.ab-<commit>/src APRES=src
//
// LECTURE SEULE. Passe par l'application entiere (`createApp()`). Les variantes sont interrogees EN ALTERNANCE dans la meme boucle : la
// charge de la machine, qui varie d'une seconde a l'autre, pese autant sur chacune. Compte les operations du client Prisma par appel.
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { evaluerCible } from "../lib/garde.ts";

const cible = evaluerCible(process.env.DATABASE_URL);
if (!cible.ok || !cible.base.startsWith("essai_")) {
  console.error("Mesure refusee : DATABASE_URL doit pointer une base locale essai_*.");
  process.exit(3);
}
process.env.JWT_ACCESS_SECRET = randomBytes(32).toString("hex");
process.env.JWT_REFRESH_SECRET = randomBytes(32).toString("hex");
process.env.NODE_ENV = "test";
process.env.RATE_LIMIT_V2_MAX = "0";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(BigInt.prototype as any).toJSON = function () { return this.toString(); };

const [premier, ...reste] = process.argv.slice(2);
const REPETITIONS = premier && /^\d+$/.test(premier) ? Number(premier) : 15;
const variantes = (premier && !/^\d+$/.test(premier) ? [premier, ...reste] : reste).map((v) => v.split("=") as [string, string]);
if (variantes.length === 0) variantes.push(["ACTUEL", "src"]);

const racines = variantes.map(([nom, chemin]) => ({ nom, imp: (m: string) => import(pathToFileURL(resolve(chemin, `${m}.ts`)).href) }));

// Un seul client Prisma pour toutes les variantes (lib/prisma le memorise sur `global`) : meme reserve de connexions.
const { prisma } = await racines[0].imp("lib/prisma");
let compte = { n: 0, ms: 0, details: [] as string[] };
prisma.$use(async (params: { model?: string; action: string }, next: (p: unknown) => Promise<unknown>) => {
  const t = performance.now();
  const r = await next(params);
  const d = performance.now() - t;
  compte.n += 1; compte.ms += d; compte.details.push(`${params.model ?? "brut"}.${params.action}:${Math.round(d)}`);
  return r;
});
const request = (await import("supertest")).default;
const applications: Array<{ nom: string; app: unknown; jeton: string }> = [];
const chef = await prisma.user.findUniqueOrThrow({ where: { email: "chefnat@f1.invalid" } });
for (const r of racines) {
  const { createApp } = await r.imp("app");
  const { signAccessToken } = await r.imp("utils/jwt");
  applications.push({ nom: r.nom, app: createApp(), jeton: signAccessToken({ sub: chef.id, role: chef.role, email: chef.email }) });
}
const t1 = await prisma.troncon.findFirstOrThrow({ where: { code: "F1-T1" }, select: { id: true } });
const depuis = encodeURIComponent(new Date(Date.now() - 366 * 86_400_000).toISOString());

const ROUTES: Array<[string, string]> = [
  ["carte petite emprise", "/api/v2/terrain/carte?bbox=-13.62,9.62,-13.56,9.66&limite=200"],
  ["carte grande emprise", `/api/v2/terrain/carte?bbox=-14,9,-11,12&limite=500&depuis=${depuis}`],
  ["dernier releve", `/api/v2/terrain/troncons/${t1.id}/dernier-releve`],
  ["superposition", "/api/v2/terrain/superposition?limite=500"],
];
const quantile = (v: number[], q: number) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * q))];

for (const [nomRoute, url] of ROUTES) {
  const temps = new Map<string, number[]>(applications.map((a) => [a.nom, []]));
  const ops = new Map<string, { n: number; details: string[]; taille: string }>();
  for (let i = 0; i <= REPETITIONS; i += 1) {
    const ordre = i % 2 === 0 ? applications : [...applications].reverse();
    for (const a of ordre) {
      compte = { n: 0, ms: 0, details: [] };
      const t = performance.now();
      const r = await request(a.app as never).get(url).set("Authorization", `Bearer ${a.jeton}`);
      const d = performance.now() - t;
      if (r.status !== 200) { console.error(`${nomRoute} ${a.nom} : ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`); process.exit(1); }
      if (i > 0) temps.get(a.nom)!.push(d); // la premiere passe echauffe
      ops.set(a.nom, { n: compte.n, details: compte.details, taille: r.body.epingles ? `${r.body.epingles.length} epingles` : r.body.elements ? `${r.body.elements.length} elements` : "1 troncon" });
    }
  }
  for (const a of applications) {
    const v = temps.get(a.nom)!;
    const o = ops.get(a.nom)!;
    console.log(`MESURE | ${nomRoute} | ${a.nom} | mediane ${Math.round(quantile(v, 0.5))} ms | q25 ${Math.round(quantile(v, 0.25))} ms | min ${Math.round(Math.min(...v))} ms | ${o.n} operations | ${o.taille}`);
    if (process.env.TERRAIN_DETAIL === "1") console.log(`DETAIL | ${nomRoute} | ${a.nom} | ${o.details.join(" ")}`);
  }
}
await prisma.$disconnect();
