// Banc d'integration du pack geographique et du rattachement « troncon en direct » (lot G1).
// Voir tests-integration/README.md et docs/terrain/CONTRAT-TRONCON-EN-DIRECT.md. Lancer (DATABASE_URL pointe sur `replay`) :
//   npx tsx tests-integration/pack-troncons.integration.mts
//
// CE QUE LE BANC FAIT PASSER PAR LE CODE REEL : l'application ENTIERE (`createApp()` : jetons signes, modules et perimetre lus en base,
// controle territorial, synchronisation, audit) contre un clone PostGIS jetable. RIEN n'est simule.
//
// CE QU'IL PROUVE :
//   A. acces : module `inspections` (pas `geoportail`), roles de terrain, 401 sans jeton ;
//   B. perimetre : un compte regional ne recoit RIEN hors de ses regions, meme par le corridor d'une mission ; un compte national doit
//      choisir une region ou une mission ; une mission invisible repond le meme 404 qu'une mission inconnue ;
//   C. contenu : valeurs officielles, drapeau `etatDeclare`, trace simplifie dans la tolerance annoncee, extremites conservees,
//      longueur du trace d'origine, abscisse des ouvrages, pagination sans doublon, empreinte stable ;
//   D. NON-CONTAMINATION : une proposition de mise a jour en attente (constat non valide) ne change NI le contenu NI l'empreinte du
//      pack ; la validation, elle, les change (la comparaison n'est donc pas vide) ;
//   E. rattachement : le serveur rejoue l'appariement sur sa geometrie et fait foi ; l'ecart est conserve ; rien n'est invente ;
//   F. revue du lot (M1, M2, M3, m2) : une observation NON rattachee garde la region de sa saisie (elle reste visible de son auteur et
//      des responsables de cette region, jamais d'une autre) ; l'appareil ne peut pas defaire l'arbitrage par une modification ; un
//      choix de l'agent ne tient pas contre une designation franche ; un rejeu rend l'arbitrage enregistre ;
//   G. contre-revue du lot (C1, C2, C3, C5) : la delegation de validation lit la region de la saisie ; le rattachement confirme juge
//      aussi la region du troncon pose ; un choix declare n'est garde que si le serveur hesite lui-meme ; la confirmation ecrit le detail.
// CE QU'IL NE PROUVE PAS : les volumes (voir tests-integration/perf/pack-troncons-volume.mts), ni un telephone.
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ouvrirBancClone } from "./lib/banc-clone.mts";
import { verifier, conclure } from "./lib/verdict.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(BigInt.prototype as any).toJSON = function () { return this.toString(); };

// Les migrations des lots F1 et G1 (a partir du 05/11/2026) sont appliquees au clone si `replay` ne les porte pas encore. Elles sont LUES
// dans le dossier des migrations plutot que nommees ici : ce banc ne lit ni n'ecrit la table des propositions (il passe par les routes),
// et n'a donc pas a figurer dans la liste blanche de `securite/non-contamination.test.ts`.
const recentes = readdirSync(fileURLToPath(new URL("../prisma/migrations/", import.meta.url))).filter((n) => /^\d{14}_/.test(n) && n >= "20261105").sort();
const banc = await ouvrirBancClone("essai_pack_troncons", { migrations: recentes });
process.env.RATE_LIMIT_V2_MAX = "0";
const { prisma } = await banc.imp("lib/prisma");
const { createApp } = await banc.imp("app");
const { signAccessToken } = await banc.imp("utils/jwt");
const { candidatsServeur } = await banc.imp("terrain-direct/rattachement");
const request = (await import("supertest")).default;
const app = createApp();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rep = { status: number; body: any; headers: Record<string, string> };
const sql = async <T = Record<string, unknown>>(texte: string, ...params: unknown[]): Promise<T[]> => prisma.$queryRawUnsafe(texte, ...params);
const jeton = (u: { id: string; role: string; email: string }) => signAccessToken({ sub: u.id, role: u.role, email: u.email });
const get = (token: string | null, url: string): Promise<Rep> => {
  const r = request(app).get(url);
  return (token ? r.set("Authorization", `Bearer ${token}`) : r) as unknown as Promise<Rep>;
};
const post = (token: string, url: string, corps: unknown): Promise<Rep> => request(app).post(url).set("Authorization", `Bearer ${token}`).send(corps as object) as unknown as Promise<Rep>;
const URL_PACK = "/api/v2/field/pack-troncons";

/** Decodeur de polyligne encodee (5 decimales, latitude puis longitude), ecrit ici pour ne rien devoir au code teste. */
function decoder(trace: string): [number, number][] {
  const points: [number, number][] = [];
  let i = 0, lat = 0, lon = 0;
  const lire = () => {
    let resultat = 0, decalage = 0, octet: number;
    do { octet = trace.charCodeAt(i++) - 63; resultat |= (octet & 0x1f) << decalage; decalage += 5; } while (octet >= 0x20);
    return resultat & 1 ? ~(resultat >> 1) : resultat >> 1;
  };
  while (i < trace.length) { lat += lire(); lon += lire(); points.push([lat / 1e5, lon / 1e5]); }
  return points;
}

/** Toutes les pages d'un pack. */
async function packComplet(token: string, requete: string, limite = 500): Promise<{ pages: Rep[]; troncons: any[]; ouvrages: any[] }> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const pages: Rep[] = [];
  let curseur: string | null = null;
  do {
    const r: Rep = await get(token, `${URL_PACK}?${requete}&limite=${limite}${curseur ? `&curseur=${curseur}` : ""}`);
    pages.push(r);
    if (r.status !== 200) break;
    curseur = r.body.page.suivant;
  } while (curseur && pages.length < 50);
  return { pages, troncons: pages.flatMap((p) => p.body.troncons ?? []), ouvrages: pages.flatMap((p) => p.body.ouvrages ?? []) };
}

async function main() {
  // ================================================================ Fixtures (toutes synthetiques)
  await sql(`INSERT INTO regions (nom) VALUES ('Region pack 1'), ('Region pack 2'), ('Region pack 3')`);
  const regionId = async (nom: string) => Number((await sql<{ id: number }>(`SELECT id FROM regions WHERE nom = $1`, nom))[0].id);
  const [R1, R2, R3] = [await regionId("Region pack 1"), await regionId("Region pack 2"), await regionId("Region pack 3")];

  const TERRAIN = ["inspections", "troncons", "ouvrages"];
  const mkUser = (email: string, role: string, modules = TERRAIN) => prisma.user.create({ data: { email, nomComplet: `Nom ${email.split("@")[0]}`, passwordHash: "x", role, modulesAutorises: modules } });
  const admin = await mkUser("admin@g1.invalid", "ADMIN");
  const chefR1 = await mkUser("chefr1@g1.invalid", "GESTIONNAIRE");
  const agentR1 = await mkUser("agentr1@g1.invalid", "INSPECTEUR");
  const agentR1b = await mkUser("agentr1b@g1.invalid", "INSPECTEUR");
  const agentNat = await mkUser("agentnat@g1.invalid", "INSPECTEUR");
  const lecteur = await mkUser("lecteur@g1.invalid", "LECTEUR");
  const sansModule = await mkUser("sansmodule@g1.invalid", "INSPECTEUR", ["geoportail", "troncons"]);
  const T = Object.fromEntries(Object.entries({ admin, chefR1, agentR1, agentR1b, agentNat, lecteur, sansModule }).map(([k, u]) => [k, jeton(u as never)])) as Record<string, string>;
  for (const u of [chefR1, agentR1, agentR1b, lecteur, sansModule]) {
    await sql(`INSERT INTO perimetres_comptes ("userId", "regionId", "accordeParId") VALUES ($1, $2, $3)`, u.id, R1, admin.id);
  }

  // A 9,64 degres nord : 0,001 degre de latitude = 110,6 m ; 0,001 degre de longitude = 109,7 m.
  const mkTroncon = async (code: string, region: number, wkt: string, opts: { etat?: string; source?: string | null; supprime?: boolean } = {}) => {
    const id = randomUUID();
    await sql(`INSERT INTO troncons (id, code, nom, classe, "regionId", "longueurKm", revetement, etat, "pkDebut", "pkFin", geom, "sourceReference", "deletedAt", "updatedAt")
      VALUES ($1, $2, $3, 'RN', $4, 2.2, 'BITUME', $5::"EtatPatrimoine", 0, 2.2, CASE WHEN $6::text IS NULL THEN NULL ELSE ST_GeomFromText($6, 4326) END, $7, CASE WHEN $8::boolean THEN now() ELSE NULL END, now())`,
      id, code, `Nom ${code}`, region, opts.etat ?? "BON", wkt === "" ? null : wkt, opts.source ?? null, opts.supprime === true);
    return id;
  };
  const T1 = await mkTroncon("G1-T1", R1, "LINESTRING(-13.60 9.64, -13.58 9.64)");                  // est-ouest, 2,2 km
  const T1c = await mkTroncon("G1-T1C", R1, "LINESTRING(-13.59 9.63, -13.59 9.65)", { etat: "MOYEN" }); // croise T1 a angle droit
  const T1v = await mkTroncon("G1-T1V", R1, "LINESTRING(-13.61 9.66, -13.605 9.66)", { source: "voirie_locale:osm/1" });
  const T1del = await mkTroncon("G1-T1DEL", R1, "LINESTRING(-13.62 9.64, -13.61 9.64)", { supprime: true });
  const T1nogeom = await mkTroncon("G1-T1NOGEOM", R1, "");
  const T2 = await mkTroncon("G1-T2", R2, "LINESTRING(-13.58 9.64, -13.56 9.64)");                  // prolonge T1 dans la region 2
  const T2far = await mkTroncon("G1-T2FAR", R2, "LINESTRING(-12.00 10.50, -11.98 10.50)");
  const T3 = await mkTroncon("G1-T3", R3, "LINESTRING(-10.00 8.00, -9.98 8.00)");
  // T1b : 201 sommets, une ondulation de 2 m (sous la tolerance de 5 m) et un vrai coude au milieu, a 6,6 km au nord de T1.
  const T1b = randomUUID();
  await sql(`INSERT INTO troncons (id, code, nom, classe, "regionId", "longueurKm", revetement, etat, "pkDebut", "pkFin", geom, "updatedAt")
    SELECT $1, 'G1-T1B', 'Nom G1-T1B', 'RR', $2, 11, 'LATERITE', 'MAUVAIS'::"EtatPatrimoine", 0, 0,
           ST_SetSRID(ST_MakeLine(array_agg(ST_MakePoint(-13.60 + i * 0.0005, 9.70 + CASE WHEN i <= 100 THEN 0 ELSE (i - 100) * 0.0003 END + 0.00002 * sin(i)) ORDER BY i)), 4326), now()
      FROM generate_series(0, 200) i`, T1b, R1);
  // 120 petits troncons en region 3, loin de T3 : pour la pagination.
  await sql(`INSERT INTO troncons (id, code, nom, classe, "regionId", "longueurKm", revetement, etat, "pkDebut", "pkFin", geom, "updatedAt")
    SELECT gen_random_uuid()::text, 'G1-P' || g, 'Page ' || g, 'RR', $1, 1, 'TERRE', 'NON_EVALUE'::"EtatPatrimoine", 0, 0,
           ST_SetSRID(ST_MakeLine(ST_MakePoint(-9.0 + g * 0.01, 8.5), ST_MakePoint(-9.0 + g * 0.01 + 0.005, 8.5)), 4326), now()
      FROM generate_series(1, 120) g`, R3);

  const mkOuvrage = async (nom: string, region: number, tronconId: string | null, lon: number | null, lat: number | null, supprime = false) => {
    const o = await prisma.ouvrage.create({ data: { nom, type: "PONT", regionId: region, tronconId, etat: "MOYEN", code: `G1-${nom}`, pk: 0.5, deletedAt: supprime ? new Date() : null } });
    if (lon !== null && lat !== null) await sql(`UPDATE ouvrages SET geom = ST_SetSRID(ST_MakePoint($1, $2), 4326) WHERE id = $3`, lon, lat, o.id);
    return o.id as string;
  };
  const O1 = await mkOuvrage("O1", R1, T1, -13.595, 9.64);          // a un quart de T1
  const O2 = await mkOuvrage("O2", R2, T2, -13.57, 9.64);
  const O3 = await mkOuvrage("O3", R3, T3, -9.99, 8.0);
  const Odel = await mkOuvrage("ODEL", R1, T1, -13.59, 9.64, true);
  const Onogeom = await mkOuvrage("ONOGEOM", R1, T1, null, null);
  const Olibre = await mkOuvrage("OLIBRE", R1, null, -13.55, 9.75); // sans troncon

  const mkMission = (code: string, d: Record<string, unknown>) => prisma.mission.create({ data: { code, intitule: `Mission ${code}`, type: "SURVEILLANCE", createurId: chefR1.id, ...d } as never });
  const M1 = await mkMission("G1-M1", { assigneId: agentR1.id, regionId: R1 });
  await sql(`UPDATE missions SET itineraire = ST_GeomFromText('LINESTRING(-13.60 9.64, -13.565 9.64)', 4326) WHERE id = $1`, M1.id);
  const M2 = await mkMission("G1-M2", { assigneId: agentR1b.id, regionId: R1 });
  const M3 = await mkMission("G1-M3", { assigneId: agentR1.id, regionId: R1 });
  const M4 = await mkMission("G1-M4", { createurId: admin.id, assigneId: agentNat.id, regionId: null });
  const programmeId = randomUUID();
  await sql(`INSERT INTO programmes_patrouille (id, code, libelle, "regionId", "periodiciteJours", "moisActifs", "responsableId", "creeParId", actif, "updatedAt")
    VALUES ($1, 'G1-PROG', 'Programme banc G1', $2, 30, '{}', $3, $3, true, now())`, programmeId, R3, admin.id);
  await sql(`INSERT INTO programme_troncons ("programmeId", "tronconId", ordre) VALUES ($1, $2, 1)`, programmeId, T3);
  const M6 = await mkMission("G1-M6", { createurId: admin.id, assigneId: agentNat.id, regionId: null, programmeId });
  const chantier = await prisma.chantier.create({ data: { intitule: "Chantier banc G1", entreprise: "Entreprise banc", regionId: R2, tronconId: T2far } });
  const M7 = await mkMission("G1-M7", { createurId: admin.id, assigneId: agentNat.id, regionId: null, chantierId: chantier.id });
  const M8 = await mkMission("G1-M8", { createurId: admin.id, assigneId: agentR1.id, regionId: R2 });

  const codes = (l: { code: string }[]) => l.map((t) => t.code).sort();
  const ids = (l: { id: string }[]) => new Set(l.map((t) => t.id));

  // ================================================================ A. Acces
  console.log("\n== A. acces ==");
  verifier("A1 sans jeton : 401", (await get(null, URL_PACK)).status === 401);
  const aLecteur = await get(T.lecteur, URL_PACK);
  verifier("A2 LECTEUR (avec le module inspections) : 403, rien n'est rendu", aLecteur.status === 403 && aLecteur.body.troncons === undefined, aLecteur.body);
  const aSans = await get(T.sansModule, URL_PACK);
  verifier("A3 INSPECTEUR sans le module inspections (mais avec geoportail) : 403", aSans.status === 403 && aSans.body.troncons === undefined, aSans.body);
  const aAgent = await get(T.agentR1, URL_PACK);
  verifier("A4 INSPECTEUR avec le module inspections et SANS geoportail : 200, sans cache", aAgent.status === 200 && aAgent.headers["cache-control"] === "no-store", { s: aAgent.status, c: aAgent.headers["cache-control"] });

  // ================================================================ B. Perimetre
  console.log("\n== B. perimetre ==");
  const r1 = aAgent.body;
  verifier("B1 compte regional, sans parametre : SES regions, reseau classe ; ni supprime, ni sans geometrie, ni voirie, ni autre region",
    JSON.stringify(codes(r1.troncons)) === JSON.stringify(["G1-T1", "G1-T1B", "G1-T1C"]) && r1.perimetre.regions.length === 1 && r1.perimetre.regions[0].id === R1 && r1.totaux.troncons === 3,
    { codes: codes(r1.troncons), regions: r1.perimetre.regions });
  verifier("B1 ses ouvrages : positionnes et non supprimes, avec ou sans troncon ; aucun d'une autre region",
    JSON.stringify(r1.ouvrages.map((o: { nom: string }) => o.nom).sort()) === JSON.stringify(["O1", "OLIBRE"]) && !ids(r1.ouvrages).has(Odel) && !ids(r1.ouvrages).has(Onogeom) && !ids(r1.ouvrages).has(O2),
    r1.ouvrages.map((o: { nom: string }) => o.nom));
  const tout = await get(T.agentR1, `${URL_PACK}?reseau=tout`);
  verifier("B2 reseau=tout : la voirie promue de SA region s'ajoute, rien d'autre", JSON.stringify(codes(tout.body.troncons)) === JSON.stringify(["G1-T1", "G1-T1B", "G1-T1C", "G1-T1V"]), codes(tout.body.troncons ?? []));
  const hors = await get(T.agentR1, `${URL_PACK}?regionId=${R2}`);
  verifier("B3 compte regional, region d'un autre : 403 HORS_PERIMETRE, aucun troncon", hors.status === 403 && hors.body.code === "HORS_PERIMETRE" && hors.body.troncons === undefined, hors.body);
  const natRien = await get(T.agentNat, URL_PACK);
  const adminRien = await get(T.admin, URL_PACK);
  verifier("B4 compte national (sans rattachement, ou ADMIN) sans region ni mission : 400 PERIMETRE_REQUIS, jamais le pays",
    natRien.status === 400 && natRien.body.code === "PERIMETRE_REQUIS" && adminRien.status === 400 && adminRien.body.code === "PERIMETRE_REQUIS", { nat: natRien.body, admin: adminRien.body });
  const natR2 = await get(T.agentNat, `${URL_PACK}?regionId=${R2}`);
  verifier("B5 compte national, une region : elle seule", natR2.status === 200 && JSON.stringify(codes(natR2.body.troncons)) === JSON.stringify(["G1-T2", "G1-T2FAR"]), codes(natR2.body.troncons ?? []));

  const agentM1 = await get(T.agentR1, `${URL_PACK}?missionId=${M1.id}`);
  const idsR1 = new Set([T1, T1b, T1c]);
  verifier("B6 compte regional + mission dont le corridor deborde en region 2 : AUCUN troncon ni ouvrage de la region 2",
    agentM1.status === 200 && agentM1.body.troncons.every((t: { id: string; regionId: number }) => idsR1.has(t.id) && t.regionId === R1) && agentM1.body.ouvrages.every((o: { regionId: number }) => o.regionId === R1) && !ids(agentM1.body.troncons).has(T2),
    { codes: codes(agentM1.body.troncons ?? []), ouvrages: agentM1.body.ouvrages?.map((o: { nom: string }) => o.nom) });
  verifier("B6 l'en-tete dit que le corridor est defini et combien de ses troncons sont hors perimetre (sans les decrire)",
    agentM1.body.perimetre.corridor.defini === true && agentM1.body.perimetre.corridor.horsPerimetre >= 1 && agentM1.body.perimetre.mission.id === M1.id && !JSON.stringify(agentM1.body).includes("G1-T2"),
    agentM1.body.perimetre);
  const adminM1 = await get(T.admin, `${URL_PACK}?missionId=${M1.id}`);
  verifier("B7 compte national + mission : le corridor a 5 km de l'itineraire, toutes regions (T1, T1C, T2), pas T1B a 6,6 km, pas la voirie, pas T2FAR",
    adminM1.status === 200 && JSON.stringify(codes(adminM1.body.troncons)) === JSON.stringify(["G1-T1", "G1-T1C", "G1-T2"]) && adminM1.body.perimetre.regions.length === 0,
    codes(adminM1.body.troncons ?? []));
  verifier("B7 les ouvrages du corridor : ceux de ses troncons", JSON.stringify(adminM1.body.ouvrages.map((o: { nom: string }) => o.nom).sort()) === JSON.stringify(["O1", "O2"]), adminM1.body.ouvrages?.map((o: { nom: string }) => o.nom));
  const adminM1large = await get(T.admin, `${URL_PACK}?missionId=${M1.id}&corridorKm=10`);
  verifier("B8 corridorKm=10 : T1B (a 6,6 km) entre dans le corridor", codes(adminM1large.body.troncons ?? []).includes("G1-T1B"), codes(adminM1large.body.troncons ?? []));
  const adminM6 = await get(T.admin, `${URL_PACK}?missionId=${M6.id}`);
  verifier("B9 mission d'un programme de patrouille : les troncons du programme (T3), et rien des 120 troncons lointains de la meme region",
    adminM6.status === 200 && JSON.stringify(codes(adminM6.body.troncons)) === JSON.stringify(["G1-T3"]) && adminM6.body.ouvrages.length === 1 && adminM6.body.ouvrages[0].id === O3, codes(adminM6.body.troncons ?? []));
  const adminM7 = await get(T.admin, `${URL_PACK}?missionId=${M7.id}`);
  verifier("B10 mission d'un chantier : le troncon du chantier (T2FAR)", adminM7.status === 200 && JSON.stringify(codes(adminM7.body.troncons)) === JSON.stringify(["G1-T2FAR"]), codes(adminM7.body.troncons ?? []));
  const adminM3 = await get(T.admin, `${URL_PACK}?missionId=${M3.id}`);
  verifier("B11 mission sans itineraire : repli sur SA region, dit dans l'en-tete",
    adminM3.status === 200 && adminM3.body.perimetre.corridor.defini === false && adminM3.body.perimetre.corridor.repli === "REGION_DE_LA_MISSION" && JSON.stringify(codes(adminM3.body.troncons)) === JSON.stringify(["G1-T1", "G1-T1B", "G1-T1C"]), adminM3.body.perimetre);
  const adminM4 = await get(T.admin, `${URL_PACK}?missionId=${M4.id}`);
  verifier("B12 mission sans itineraire ni region, compte national : 422 CORRIDOR_INDEFINI", adminM4.status === 422 && adminM4.body.code === "CORRIDOR_INDEFINI", adminM4.body);

  const inconnue = await get(T.agentR1, `${URL_PACK}?missionId=${randomUUID()}`);
  const pasAMoi = await get(T.agentR1, `${URL_PACK}?missionId=${M2.id}`);
  const autreRegion = await get(T.agentR1, `${URL_PACK}?missionId=${M8.id}`);
  verifier("B13 mission inconnue, mission d'un autre agent, mission d'une autre region : le MEME 404, corps identique",
    inconnue.status === 404 && pasAMoi.status === 404 && autreRegion.status === 404 && JSON.stringify(inconnue.body) === JSON.stringify(pasAMoi.body) && JSON.stringify(inconnue.body) === JSON.stringify(autreRegion.body),
    { inconnue: inconnue.body, pasAMoi: pasAMoi.body, autreRegion: autreRegion.body });
  const chefM2 = await get(T.chefR1, `${URL_PACK}?missionId=${M2.id}`);
  verifier("B14 un GESTIONNAIRE de la region voit la mission d'un agent de sa region", chefM2.status === 200, chefM2.body.code);

  // ================================================================ C. Contenu
  console.log("\n== C. contenu ==");
  const t1 = r1.troncons.find((t: { id: string }) => t.id === T1);
  const t1b = r1.troncons.find((t: { id: string }) => t.id === T1b);
  const longueurs = await sql<{ id: string; l: number; n: number }>(`SELECT id, ST_Length(geom::geography) l, ST_NPoints(geom)::int n FROM troncons WHERE id = ANY($1::text[])`, [T1, T1b]);
  const L = Object.fromEntries(longueurs.map((x) => [x.id, x]));
  verifier("C1 attributs officiels rendus tels que la base les porte", t1.code === "G1-T1" && t1.nom === "Nom G1-T1" && t1.classe === "RN" && t1.revetement === "BITUME" && t1.etat === "BON" && t1.etatDeclare === false
    && t1.regionId === R1 && t1.longueurKm === 2.2 && t1.pkDebut === 0 && t1.pkFin === 2.2 && t1.evalueLe === null, t1);
  verifier("C2 longueurM est la longueur geodesique du trace D'ORIGINE (pas du trace simplifie)", Math.abs(t1.longueurM - L[T1].l) < 0.1 && Math.abs(t1b.longueurM - L[T1b].l) < 0.1, { t1: [t1.longueurM, L[T1].l], t1b: [t1b.longueurM, L[T1b].l] });
  verifier("C3 en-tete : version, tolerance, methode, encodage", r1.version === 1 && r1.simplification.toleranceM === 5 && r1.simplification.methode === "ST_SimplifyPreserveTopology" && r1.simplification.encodage === "polyline5" && /^[0-9a-f]{32}$/.test(r1.empreinte), r1.simplification);

  const mesureTrace = async (id: string, trace: string) => (await sql<{ h: number; n1: number; d0: number; d1: number }>(
    `SELECT ST_HausdorffDistance(t.geom, s.g) * 111320 AS h, ST_NPoints(s.g)::int AS n1,
            ST_Distance(ST_StartPoint(t.geom)::geography, ST_StartPoint(s.g)::geography) AS d0, ST_Distance(ST_EndPoint(t.geom)::geography, ST_EndPoint(s.g)::geography) AS d1
       FROM troncons t, (SELECT ST_LineFromEncodedPolyline($2, 5) AS g) s WHERE t.id = $1`, id, trace))[0];
  const m1b = await mesureTrace(T1b, t1b.trace);
  // 5 m de tolerance, plus l'arrondi a 5 decimales (0,8 m au plus en diagonale).
  verifier(`C4 simplification a 5 m : T1B passe de ${L[T1b].n} a ${m1b.n1} sommets, ecart maximal ${m1b.h.toFixed(2)} m (borne : 5 m + arrondi), extremites conservees`,
    L[T1b].n === 201 && m1b.n1 <= 6 && m1b.n1 >= 3 && m1b.h <= 5.9 && m1b.d0 <= 1.2 && m1b.d1 <= 1.2, m1b);
  const local = decoder(t1.trace);
  verifier("C5 la polyligne se decode (latitude puis longitude) : T1 va de (9,64 ; -13,60) a (9,64 ; -13,58)",
    local.length === 2 && Math.abs(local[0][0] - 9.64) < 1e-5 && Math.abs(local[0][1] - -13.6) < 1e-5 && Math.abs(local[1][0] - 9.64) < 1e-5 && Math.abs(local[1][1] - -13.58) < 1e-5, local);
  const brut = await get(T.agentR1, `${URL_PACK}?toleranceM=0`);
  const t1bBrut = brut.body.troncons.find((t: { id: string }) => t.id === T1b);
  verifier("C6 toleranceM=0 : aucune simplification (201 sommets), dit dans l'en-tete, et l'empreinte differe de celle du pack a 5 m",
    decoder(t1bBrut.trace).length === 201 && brut.body.simplification.methode === "AUCUNE" && brut.body.empreinte !== r1.empreinte, { n: decoder(t1bBrut.trace).length });
  const o1 = r1.ouvrages.find((o: { id: string }) => o.id === O1);
  const olibre = r1.ouvrages.find((o: { id: string }) => o.id === Olibre);
  verifier("C7 ouvrage : position, type, etat officiel, abscisse le long de son troncon (un quart de T1) ; sans troncon : abscisse nulle",
    o1.type === "PONT" && o1.etat === "MOYEN" && o1.tronconId === T1 && Math.abs(o1.lat - 9.64) < 1e-6 && Math.abs(o1.lon - -13.595) < 1e-6 && Math.abs(o1.abscisseM - L[T1].l / 4) < 1 && olibre.tronconId === null && olibre.abscisseM === null,
    { o1, olibre });

  const p3 = await packComplet(T.admin, `regionId=${R3}`, 50);
  const idsP3 = p3.troncons.map((t: { id: string }) => t.id);
  verifier("C8 pagination : 121 troncons en 3 pages de 50 au plus, sans doublon, total annonce exact, fin dite par suivant = null",
    p3.pages.length === 3 && p3.pages.every((p) => p.status === 200 && p.body.troncons.length <= 50) && idsP3.length === 121 && new Set(idsP3).size === 121 && p3.pages[0].body.totaux.troncons === 121 && p3.pages[2].body.page.suivant === null,
    { pages: p3.pages.map((p) => p.body.troncons?.length), total: p3.pages[0].body.totaux });
  verifier("C8 la MEME empreinte sur toutes les pages ; les ouvrages avec la premiere page seulement",
    new Set(p3.pages.map((p) => p.body.empreinte)).size === 1 && p3.pages[0].body.ouvrages.length === 1 && p3.pages[1].body.ouvrages.length === 0 && p3.pages[2].body.ouvrages.length === 0);
  const ordre = [...idsP3].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  verifier("C8 ordre stable par identifiant (octets) : le curseur ne saute ni ne repete rien", JSON.stringify(ordre) === JSON.stringify(idsP3));
  const curseurFaux = await get(T.admin, `${URL_PACK}?regionId=${R3}&curseur=%2A%2A`);
  verifier("C9 curseur invalide : 400 PARAMETRES_INVALIDES", curseurFaux.status === 400 && curseurFaux.body.code === "PARAMETRES_INVALIDES", curseurFaux.body);
  const resume = await get(T.agentR1, `${URL_PACK}?resume=1`);
  verifier("C10 resume=1 : la meme empreinte et les memes totaux, sans troncon ni ouvrage", resume.status === 200 && resume.body.empreinte === r1.empreinte && resume.body.totaux.troncons === 3 && resume.body.troncons.length === 0 && resume.body.ouvrages.length === 0, resume.body);
  const encore = await get(T.agentR1, URL_PACK);
  verifier("C11 empreinte stable d'un appel a l'autre", encore.body.empreinte === r1.empreinte);
  await sql(`INSERT INTO valeurs_qualite (id, "entityType", "entityId", champ, statut, "updatedAt") VALUES ($1, 'Troncon', $2, 'etat', 'IMPORTED_UNVERIFIED', now())`, randomUUID(), T1b);
  const declare = await get(T.agentR1, URL_PACK);
  verifier("C12 etatDeclare : vrai pour le seul troncon dont l'etat est une declaration importee non verifiee, et l'empreinte change",
    declare.body.troncons.find((t: { id: string }) => t.id === T1b).etatDeclare === true && declare.body.troncons.filter((t: { etatDeclare: boolean }) => t.etatDeclare).length === 1 && declare.body.empreinte !== r1.empreinte);

  // ================================================================ D. Non-contamination
  console.log("\n== D. non-contamination ==");
  const avant = await get(T.chefR1, URL_PACK);
  const obs = await prisma.observation.create({ data: { clientOperationId: randomUUID(), agentId: agentR1.id, type: "DEGRADATION", gravite: "FORTE", statut: "PROPOSEE", observeA: new Date(), tronconId: T1, lat: 9.64, lon: -13.596, description: "Constat non valide du banc G1" } });
  const prop = await post(T.agentR1, "/api/v2/terrain/mises-a-jour", { clientOperationId: randomUUID(), cible: { type: "TRONCON", id: T1 }, champ: "etat", valeur: "CRITIQUE", releve: { type: "OBSERVATION", id: obs.id } });
  const superposition = await get(T.chefR1, `/api/v2/terrain/superposition?regionId=${R1}`);
  const constatVisible = (superposition.body.elements ?? []).some((e: { id: string; etatConstate: string }) => e.id === T1 && e.etatConstate === "CRITIQUE");
  verifier("D0 la proposition existe et le constat non valide s'affiche bien dans la superposition (la suite ne compare pas du vide)", prop.status === 201 && constatVisible, { prop: prop.body, n: superposition.body.elements?.length });
  const pendant = await get(T.chefR1, URL_PACK);
  const sansHorodatage = (b: Record<string, unknown>) => JSON.stringify({ ...b, genereLe: null });
  verifier("D1 proposition EN ATTENTE : le pack est IDENTIQUE (contenu et empreinte), T1 reste a son etat officiel BON",
    sansHorodatage(pendant.body) === sansHorodatage(avant.body) && pendant.body.empreinte === avant.body.empreinte && pendant.body.troncons.find((t: { id: string }) => t.id === T1).etat === "BON");
  const texte = JSON.stringify(pendant.body);
  verifier("D2 rien du constat n'est dans le pack : ni la valeur proposee, ni la gravite, ni la description, ni l'identifiant du releve",
    !texte.includes("CRITIQUE") && !texte.includes("FORTE") && !texte.includes("Constat non valide") && !texte.includes(obs.id) && !texte.includes(prop.body.id));
  const valide = await post(T.chefR1, `/api/v2/terrain/mises-a-jour/${prop.body.id}/valider`, {});
  const apres = await get(T.chefR1, URL_PACK);
  verifier("D3 apres VALIDATION par un tiers : l'etat officiel du pack devient CRITIQUE et l'empreinte change",
    valide.status === 200 && apres.body.troncons.find((t: { id: string }) => t.id === T1).etat === "CRITIQUE" && apres.body.empreinte !== avant.body.empreinte, { valide: valide.body.code ?? valide.body.statut });

  // ================================================================ E. Rattachement : le serveur fait foi
  console.log("\n== E. rattachement ==");
  const cand = await candidatsServeur(prisma, { lat: 9.64003, lon: -13.595 }, T1c);
  const cT1 = cand.find((x: { tronconId: string }) => x.tronconId === T1);
  const cT1c = cand.find((x: { tronconId: string }) => x.tronconId === T1c);
  verifier("E0 candidats du serveur : distance au trace et ORIENTATION LOCALE (T1 est-ouest : 90 degres ; T1C nord-sud : 0 degre)",
    !!cT1 && !!cT1c && Math.abs(cT1.distanceM - 3.3) < 0.5 && Math.abs(cT1.capTronconDeg - 90) < 1 && Math.abs(cT1c.capTronconDeg % 180) < 1, { cT1, cT1c });

  const appareil = await prisma.appareil.create({ data: { userId: agentR1.id, nom: "tel G1", plateforme: "android" } });
  const lireLigne = async (id: string) => (await sql<{ tronconId: string | null; o: string | null; d: any; g: boolean; c: number | null; pk: number | null; rs: number | null; version: number; lat: number | null; description: string | null }>( // eslint-disable-line @typescript-eslint/no-explicit-any
    `SELECT "tronconId", "rattachementOrigine" AS o, "rattachementDetail" AS d, geom IS NOT NULL AS g, "confianceAppariement" AS c, pk, "regionSaisieId" AS rs, version, lat, description FROM observations WHERE id = $1`, id))[0];
  const pousser = async (payload: Record<string, unknown>) => {
    const id = randomUUID();
    const charge = { type: "CHAUSSEE", observeA: new Date().toISOString(), precisionM: 8, ...payload };
    const r = await post(T.agentR1, "/api/v2/sync/push", { appareilId: appareil.id, operations: [{ operationId: id, entityType: "Observation", entityId: id, operation: "CREATE", baseVersion: null, payload: charge }] });
    const ligne = await lireLigne(id);
    const operation = { operationId: id, entityType: "Observation", entityId: id, operation: "CREATE", baseVersion: null, payload: charge };
    return { id, resultat: r.body.resultats?.[0], ligne, operation };
  };
  const bloc = (tronconId: string, p: Record<string, unknown> = {}) => ({ origine: "LOCAL_PROVISOIRE", tronconId, abscisseM: 550, distanceM: 3, confiance: 0.95, capDeg: 90, vitesseKmH: 40, tronconPrecedentId: null, pack: { version: 1, empreinte: r1.empreinte }, ...p });

  const e1 = await pousser({ lat: 9.64003, lon: -13.595, tronconId: T1, rattachement: bloc(T1) });
  verifier("E1 le serveur confirme le troncon du telephone : SYNCHRONISE, decision SERVEUR, sans ecart ; origine, detail, confiance, PK et point enregistres",
    e1.resultat?.statut === "SYNCHRONISE" && e1.resultat.rattachement?.decision === "SERVEUR" && e1.resultat.rattachement.ecart === false && e1.ligne.tronconId === T1 && e1.ligne.o === "LOCAL_PROVISOIRE"
    && e1.ligne.d?.decision === "SERVEUR" && e1.ligne.d.local.tronconId === T1 && e1.ligne.g === true && (e1.ligne.c ?? 0) >= 0.85 && Math.abs((e1.ligne.pk ?? 0) - 0.55) < 0.01, e1);

  const e2 = await pousser({ lat: 9.64003, lon: -13.595, tronconId: T1c, rattachement: bloc(T1c) });
  verifier("E2 le telephone proposait T1C (pack ancien), la position est sur T1 : le serveur REMPLACE par T1, et l'ecart est rendu et conserve",
    e2.resultat?.statut === "SYNCHRONISE" && e2.resultat.rattachement?.decision === "SERVEUR" && e2.resultat.rattachement.ecart === true && e2.resultat.rattachement.tronconId === T1 && e2.ligne.tronconId === T1
    && e2.ligne.d?.ecart === true && e2.ligne.d.local.tronconId === T1c && e2.ligne.d.tronconId === T1, e2);
  const surLocal = await post(T.agentR1, "/api/v2/terrain/mises-a-jour", { clientOperationId: randomUUID(), cible: { type: "TRONCON", id: T1c }, champ: "etat", valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: e2.id } });
  verifier("E2 une proposition qui vise le troncon du TELEPHONE est refusee : 422 RELEVE_NON_RATTACHE (le rattachement du serveur fait foi)", surLocal.status === 422 && surLocal.body.code === "RELEVE_NON_RATTACHE", surLocal.body);

  const e3 = await pousser({ lat: 9.64, lon: -13.58998, precisionM: 10, tronconId: T1, rattachement: bloc(T1, { tronconPrecedentId: T1 }) });
  verifier("E3 au carrefour de T1 et T1C, en suivant T1 : le serveur ne tranche pas seul, verifie que T1 est son premier candidat et le GARDE (LOCAL_RETENU)",
    e3.resultat?.rattachement?.decision === "LOCAL_RETENU" && e3.ligne.tronconId === T1 && e3.ligne.d?.ecart === false && e3.ligne.d.serveur.local.rang === 1, e3);

  const e4 = await pousser({ lat: 9.6427, lon: -13.595, tronconId: T1, rattachement: bloc(T1) });
  verifier("E4 position a 300 m de tout trace : NON rattachee (tronconId nul), ecart dit, la position et le point sont conserves ; aucun troncon invente",
    e4.resultat?.statut === "SYNCHRONISE" && e4.resultat.rattachement?.decision === "NON_RATTACHE" && e4.resultat.rattachement.tronconId === null && e4.resultat.rattachement.ecart === true
    && e4.ligne.tronconId === null && e4.ligne.g === true && e4.ligne.c === null && e4.ligne.pk === null && e4.ligne.d?.local.tronconId === T1, e4);

  const e5 = await pousser({ lat: 9.64003, lon: -13.595, tronconId: T1, rattachement: bloc(T1, { origine: "CHOISI_PAR_L_AGENT" }), precisionM: 80 });
  verifier("E5 precision de 80 m, meme sur un choix de l'agent : NON rattachee (PRECISION_INSUFFISANTE)", e5.resultat?.rattachement?.decision === "NON_RATTACHE" && e5.resultat.rattachement.motif === "PRECISION_INSUFFISANTE" && e5.ligne.tronconId === null && e5.ligne.o === "CHOISI_PAR_L_AGENT", e5);

  const e6 = await pousser({ lat: 9.64003, lon: -13.595, tronconId: T1c });
  verifier("E6 SANS le bloc rattachement (saisie par formulaire) : comportement d'avant, le troncon saisi est enregistre tel quel, aucune origine",
    e6.resultat?.statut === "SYNCHRONISE" && e6.resultat.rattachement === undefined && e6.ligne.tronconId === T1c && e6.ligne.o === null && e6.ligne.d === null && e6.ligne.g === true, e6);

  const e7 = await pousser({ lat: 9.64003, lon: -13.595, tronconId: T1, rattachement: bloc(T1c) });
  verifier("E7 bloc incoherent (troncon du bloc different de celui de l'observation) : REJETE PAYLOAD_INVALIDE:Observation, rien n'est ecrit", e7.resultat?.statut === "REJETE" && e7.resultat.motif === "PAYLOAD_INVALIDE:Observation" && e7.ligne === undefined, e7);

  // T1D : une route parallele a T1, 30 m plus au nord. La position est a 12 m de T1D et a 18 m de T1.
  const T1d = await mkTroncon("G1-T1D", R1, "LINESTRING(-13.60 9.64027, -13.58 9.64027)");
  const e9 = await pousser({ lat: 9.64016, lon: -13.585, precisionM: 10, tronconId: T1, rattachement: bloc(T1) });
  verifier("E9 le troncon du telephone (T1) est a portee mais DEVANCE par une route parallele (T1D) : le serveur ne le garde pas, l'observation n'est PAS rattachee, et les deux sont dans le detail",
    e9.resultat?.rattachement?.decision === "NON_RATTACHE" && e9.resultat.rattachement.motif === "TRONCON_LOCAL_DEVANCE" && e9.ligne.tronconId === null
    && e9.ligne.d?.local.tronconId === T1 && e9.ligne.d.serveur.premier.tronconId === T1d && e9.ligne.d.serveur.local.rang === 2, e9);
  const e10 = await pousser({ lat: 9.64016, lon: -13.585, precisionM: 10, tronconId: T1, rattachement: bloc(T1, { origine: "CHOISI_PAR_L_AGENT" }) });
  verifier("E10 au meme endroit, l'agent a CHOISI T1 parmi les candidats : son choix est garde (CHOIX_AGENT_RETENU), sans ecart",
    e10.resultat?.rattachement?.decision === "CHOIX_AGENT_RETENU" && e10.ligne.tronconId === T1 && e10.ligne.o === "CHOISI_PAR_L_AGENT" && e10.resultat.rattachement.ecart === false, e10);

  // ================================================================ F. Corrections demandees par la revue du lot
  console.log("\n== F. revue du lot : region de la saisie (M1), arbitrage non contournable (M2), choix de l'agent (M3), rejeu (m2) ==");
  const chefR2 = await mkUser("chefr2@g1.invalid", "GESTIONNAIRE");
  await sql(`INSERT INTO perimetres_comptes ("userId", "regionId", "accordeParId") VALUES ($1, $2, $3)`, chefR2.id, R2, admin.id);
  const tChefR2 = jeton(chefR2 as never);
  /** Pousse UNE operation brute et rend son resultat. Par defaut : l'agent regional R1 et son appareil. */
  const operer = async (operation: Record<string, unknown>, token = T.agentR1, appareilId: string = appareil.id) =>
    (await post(token, "/api/v2/sync/push", { appareilId, operations: [operation] })).body.resultats?.[0];
  const modifier = (entityId: string, baseVersion: number | null, payload: Record<string, unknown>) =>
    operer({ operationId: randomUUID(), entityType: "Observation", entityId, operation: "UPDATE", baseVersion, payload });
  const idsObs = (r: Rep) => (r.body.observations ?? []).map((o: { id: string }) => o.id) as string[];
  const tire = async (token: string) => idsObs(await post(token, "/api/v2/sync/pull", { entityType: "Observation" }));
  const liste = async (token: string) => idsObs(await get(token, "/api/v2/observations?limite=200"));
  const BBOX = "-13.70,9.60,-13.50,9.70";
  const surLaCarte = async (token: string, id: string) => JSON.stringify((await get(token, `/api/v2/terrain/carte?bbox=${BBOX}`)).body.epingles ?? []).includes(id);

  // ---- M1 : l'observation E4 (agent regional R1, SANS mission, non rattachee par le serveur)
  verifier("F1 (M1) l'observation non rattachee porte la REGION DE SA SAISIE (R1, celle du troncon propose) et aucun troncon ; une observation rattachee n'en porte pas",
    e4.ligne.tronconId === null && e4.ligne.rs === R1 && e1.ligne.rs === null && e2.ligne.rs === null && e9.ligne.rs === R1 && e5.ligne.rs === R1 && e6.ligne.rs === null,
    { e4: e4.ligne.rs, e1: e1.ligne.rs, e2: e2.ligne.rs, e9: e9.ligne.rs, e5: e5.ligne.rs, e6: e6.ligne.rs, R1 });
  verifier("F2 (M1) son AUTEUR regional la retrouve : au pull de l'appareil, dans la liste et en detail", (await tire(T.agentR1)).includes(e4.id) && (await liste(T.agentR1)).includes(e4.id)
    && (await get(T.agentR1, `/api/v2/observations/${e4.id}`)).status === 200);
  verifier("F3 (M1) le RESPONSABLE de la region R1 la voit (liste, detail, pull) et peut lancer son rattachement (suggestion : 200)",
    (await liste(T.chefR1)).includes(e4.id) && (await get(T.chefR1, `/api/v2/observations/${e4.id}`)).status === 200 && (await tire(T.chefR1)).includes(e4.id)
    && (await post(T.chefR1, `/api/v2/observations/${e4.id}/appariement/suggestion`, {})).status === 200);
  const suggestionR2 = await post(tChefR2, `/api/v2/observations/${e4.id}/appariement/suggestion`, {});
  verifier("F4 (M1) le responsable d'une AUTRE region (R2) ne la voit pas et ne peut pas la rattacher : la region n'est pas devenue « toutes »",
    !(await liste(tChefR2)).includes(e4.id) && !(await tire(tChefR2)).includes(e4.id) && [403, 404].includes((await get(tChefR2, `/api/v2/observations/${e4.id}`)).status) && suggestionR2.status === 403,
    { suggestionR2: suggestionR2.status });
  verifier("F5 (M1) elle est SUR LA CARTE des releves pour son auteur, pour le responsable R1 et pour l'administrateur ; pas pour le responsable R2",
    (await surLaCarte(T.agentR1, e4.id)) && (await surLaCarte(T.chefR1, e4.id)) && !(await surLaCarte(tChefR2, e4.id)) && (await surLaCarte(T.admin, e4.id)));
  const f6 = await modifier(e4.id, e4.ligne.version, { description: "Precision ajoutee par l'auteur" });
  verifier("F6 (M1) une modification ulterieure par l'auteur n'est plus refusee REGION_INCONNUE : elle est appliquee, et la region de la saisie reste",
    f6?.statut === "SYNCHRONISE" && (await lireLigne(e4.id)).description === "Precision ajoutee par l'auteur" && (await lireLigne(e4.id)).rs === R1, f6);
  // Le piege de l'ordre des liens : le controle territorial ne juge que le PREMIER lien (le troncon, R1). Si la region de la saisie
  // passait APRES l'ouvrage ou la mission, l'observation non rattachee heriterait d'une region (R2) que personne n'a jugee.
  const f7 = await pousser({ lat: 9.6427, lon: -13.595, tronconId: T1, ouvrageId: O2, rattachement: bloc(T1) });
  verifier("F7 (M1) troncon propose en R1 ET ouvrage en R2, non rattachee : la region reste R1 (celle qui a ete jugee), jamais R2",
    f7.resultat?.rattachement?.decision === "NON_RATTACHE" && f7.ligne.tronconId === null && f7.ligne.rs === R1
    && (await liste(T.chefR1)).includes(f7.id) && !(await liste(tChefR2)).includes(f7.id) && (await tire(T.agentR1)).includes(f7.id)
    && (await surLaCarte(T.chefR1, f7.id)) && !(await surLaCarte(tChefR2, f7.id)), f7);
  // Les deux derivations en SQL (carte et observation de la Terre) rendent la meme region que les ecritures, sur la vraie base.
  const { regionObservationSql } = await banc.imp("teledetection/observation.perimetre");
  const { regionObservation } = await banc.imp("territoire/territoire.v2");
  const { Prisma } = await import("@prisma/client");
  const regionsSql = await prisma.$queryRaw<{ id: string; r: number | null }[]>(Prisma.sql`SELECT o."id", (${regionObservationSql("o")}) AS r FROM "observations" o WHERE o."id" IN (${e4.id}, ${f7.id}, ${e1.id})`);
  const regionSql = (id: string) => { const l = regionsSql.find((x: { id: string }) => x.id === id); return l && l.r !== null ? Number(l.r) : null; };
  verifier("F7b (M1) les derivations sont d'accord sur la base reelle : ecritures (`regionObservation`) et SQL de l'observation de la Terre rendent R1 pour E4 et F7, et la region du troncon pour E1",
    regionSql(e4.id) === R1 && regionSql(f7.id) === R1 && regionSql(e1.id) === R1 && (await regionObservation(e4.id)) === R1 && (await regionObservation(f7.id)) === R1 && (await regionObservation(e1.id)) === R1,
    { sql: regionsSql, R1 });
  const sansOrigine = await prisma.$executeRawUnsafe(`UPDATE observations SET "regionSaisieId" = $2 WHERE id = $1`, e6.id, R1).then(() => false, () => true);
  verifier("F8 (M1) la base refuse une region de saisie sur une observation qui n'a pas ete arbitree (aucune autre ecriture ne peut en poser une)", sansOrigine);
  const sansBloc = await pousser({ lat: 9.6427, lon: -13.595 });
  verifier("F9 (m1, regle inchangee) SANS troncon ni mission, un compte regional reste refuse : REGION_INCONNUE, rien n'est ecrit, aucune region n'est inventee",
    sansBloc.resultat?.statut === "REJETE" && sansBloc.resultat.motif === "DROITS_MODIFIES" && sansBloc.resultat.cause === "REGION_INCONNUE" && sansBloc.ligne === undefined, sansBloc.resultat);

  // ---- M2 : l'appareil ne defait pas l'arbitrage. E2 : le telephone proposait T1C, le serveur a enregistre T1.
  const v2 = (await lireLigne(e2.id)).version;
  const m2a = await modifier(e2.id, v2, { tronconId: T1c });
  const apresM2a = await lireLigne(e2.id);
  verifier("F10 (M2) UPDATE { tronconId: T1C } a la bonne version : REJETE RATTACHEMENT_ARBITRE ; la ligne garde T1, sa version, et un detail qui dit vrai",
    m2a?.statut === "REJETE" && m2a.motif === "RATTACHEMENT_ARBITRE" && apresM2a.tronconId === T1 && apresM2a.version === v2 && apresM2a.d.tronconId === T1 && apresM2a.d.local.tronconId === T1c, { m2a, apresM2a });
  const compterConflits = async (id: string) => Number((await sql<{ n: bigint }>(`SELECT count(*) AS n FROM conflits_sync WHERE "entityId" = $1`, id))[0].n);
  const conflitsAvant = await compterConflits(e2.id);
  const m2b = await modifier(e2.id, v2 + 7, { tronconId: T1c });
  const conflitsApres = await compterConflits(e2.id);
  verifier("F11 (M2) le meme UPDATE avec une version PERIMEE : REJETE aussi, AUCUN conflit n'est cree (un conflit aurait porte T1C jusqu'a l'arbitrage d'un responsable)",
    m2b?.statut === "REJETE" && m2b.motif === "RATTACHEMENT_ARBITRE" && conflitsAvant === 0 && conflitsApres === 0 && (await lireLigne(e2.id)).tronconId === T1, { m2b, conflitsAvant, conflitsApres });
  const m2c = await modifier(e2.id, v2, { lat: 9.63, lon: -13.59 });
  const m2d = await modifier(e2.id, v2, { pk: 1.9 });
  const m2e = await modifier(e2.id, v2, { precisionM: 2 });
  verifier("F12 (M2) la position, le PK et la precision qui ont servi a l'arbitrage ne se modifient pas non plus : trois REJETE, ligne intacte",
    [m2c, m2d, m2e].every((r) => r?.statut === "REJETE" && r.motif === "RATTACHEMENT_ARBITRE") && (await lireLigne(e2.id)).version === v2 && Math.abs(((await lireLigne(e2.id)).lat ?? 0) - 9.64003) < 1e-9, { m2c, m2d, m2e });
  const propApres = await post(T.agentR1, "/api/v2/terrain/mises-a-jour", { clientOperationId: randomUUID(), cible: { type: "TRONCON", id: T1c }, champ: "etat", valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: e2.id } });
  verifier("F13 (M2) RELEVE_NON_RATTACHE ne se contourne plus : apres ces tentatives, la proposition sur le troncon du telephone (T1C) est toujours refusee 422",
    propApres.status === 422 && propApres.body.code === "RELEVE_NON_RATTACHE", propApres.body);
  const m2f = await modifier(e2.id, v2, { description: "Texte corrige", tronconId: T1, lat: 9.64003, lon: -13.595 });
  const apresM2f = await lireLigne(e2.id);
  verifier("F14 (M2) ce qui ne touche pas a l'arbitrage reste modifiable par l'auteur (description), y compris en renvoyant les valeurs enregistrees a l'identique",
    m2f?.statut === "SYNCHRONISE" && apresM2f.description === "Texte corrige" && apresM2f.tronconId === T1 && apresM2f.version === v2 + 1 && apresM2f.o === "LOCAL_PROVISOIRE" && apresM2f.d.tronconId === T1, { m2f, apresM2f });
  const v4 = (await lireLigne(e4.id)).version;
  const m2g = await modifier(e4.id, v4, { tronconId: T1 });
  verifier("F15 (M2) une observation NON rattachee ne se rattache pas elle-meme : UPDATE { tronconId } par l'auteur REJETE, le rattachement reste au responsable",
    m2g?.statut === "REJETE" && m2g.motif === "RATTACHEMENT_ARBITRE" && (await lireLigne(e4.id)).tronconId === null, m2g);
  const v6 = (await lireLigne(e6.id)).version;
  const m2h = await modifier(e6.id, v6, { tronconId: T1 });
  verifier("F16 (M2) une observation SANS arbitrage (saisie par formulaire) garde le comportement d'avant : son troncon reste modifiable par l'auteur",
    m2h?.statut === "SYNCHRONISE" && (await lireLigne(e6.id)).tronconId === T1, m2h);
  // Defense en profondeur : un conflit qui porterait un troncon (enregistre avant cette garde) ne doit pas l'ecrire a l'arbitrage.
  const vF = (await lireLigne(e2.id)).version;
  const opConflit = randomUUID();
  await prisma.operationSync.create({ data: { operationId: opConflit, appareilId: appareil.id, userId: agentR1.id, entityType: "Observation", entityId: e2.id, operation: "UPDATE", payload: { tronconId: T1c, description: "Version locale" }, baseVersion: 1, statut: "CONFLIT", derniereErreur: "VERSION_PERIMEE", traiteeA: new Date() } as never });
  const conflit = await prisma.conflitSync.create({ data: { operationId: opConflit, entityType: "Observation", entityId: e2.id, payloadLocal: { tronconId: T1c, lat: 9.63, description: "Version locale" }, payloadServeur: { version: vF } } });
  const resolu = await post(T.chefR1, "/api/v2/sync/resolve", { conflitId: conflit.id, resolution: "LOCAL" });
  const apresResolu = await lireLigne(e2.id);
  verifier("F17 (M2) arbitrage d'un conflit ANCIEN qui porte un troncon : la version locale est appliquee SANS les champs arbitres (T1 et la position restent, la description passe)",
    resolu.status === 200 && apresResolu.tronconId === T1 && Math.abs((apresResolu.lat ?? 0) - 9.64003) < 1e-9 && apresResolu.description === "Version locale" && apresResolu.d.tronconId === T1, { statut: resolu.status, corps: resolu.body, apresResolu });

  // ---- M3 : a la limite de region. T2 (R2) prolonge T1 (R1) a -13.58 ; la position est 220 m a l'interieur de T2, a 3 m de son trace.
  const f18 = await pousser({ lat: 9.64003, lon: -13.578, tronconId: T1, rattachement: bloc(T1, { origine: "CHOISI_PAR_L_AGENT" }) });
  verifier("F18 (M3) le serveur designe franchement T2 (autre region) contre un « choix de l'agent » T1 : NON rattachee, ecart VRAI, motif TRONCON_SERVEUR_AUTRE_REGION, region de la saisie R1",
    f18.resultat?.rattachement?.decision === "NON_RATTACHE" && f18.resultat.rattachement.ecart === true && f18.resultat.rattachement.motif === "TRONCON_SERVEUR_AUTRE_REGION"
    && f18.ligne.tronconId === null && f18.ligne.rs === R1 && f18.ligne.d?.serveur.issue === "PRESELECTION" && f18.ligne.d.serveur.premier.tronconId === T2 && f18.ligne.d.ecart === true, f18);
  // T1E (R1) longe T2 a 33 m au nord : la position est a 3 m de T2 et a 30 m de T1E, que l'appareil declare « choisi par l'agent ».
  const T1e = await mkTroncon("G1-T1E", R1, "LINESTRING(-13.5795 9.6403, -13.5765 9.6403)");
  const f19 = await pousser({ lat: 9.64003, lon: -13.578, tronconId: T1e, rattachement: bloc(T1e, { origine: "CHOISI_PAR_L_AGENT" }) });
  verifier("F19 (M3) la sonde de la revue, par l'application entiere : choix declare T1E A PORTEE (30 m), serveur franc sur T2 (3 m, autre region) : jamais « ecart: false », rien n'est rattache",
    f19.resultat?.rattachement?.decision === "NON_RATTACHE" && f19.resultat.rattachement.ecart === true && f19.ligne.tronconId === null && f19.ligne.rs === R1
    && f19.ligne.d?.serveur.issue === "PRESELECTION" && f19.ligne.d.serveur.premier.tronconId === T2 && f19.ligne.d.serveur.local.rang === 2, f19);

  // ---- m2 : un rejeu (reponse perdue en zone blanche) rend l'arbitrage enregistre
  const rejeu = await operer(e2.operation);
  verifier("F20 (m2) le REJEU de la creation E2 rend REJOUEE AVEC l'arbitrage enregistre (decision SERVEUR, T1, ecart vrai) : l'appareil peut montrer l'ecart",
    rejeu?.statut === "REJOUEE" && rejeu.entityId === e2.id && rejeu.rattachement?.decision === "SERVEUR" && rejeu.rattachement.tronconId === T1 && rejeu.rattachement.ecart === true, rejeu);
  const rejeu4 = await operer(e4.operation);
  const rejeu6 = await operer(e6.operation);
  verifier("F21 (m2) rejeu d'une non rattachee : decision NON_RATTACHE et son motif ; rejeu d'une creation SANS bloc : aucun arbitrage rendu",
    rejeu4?.statut === "REJOUEE" && rejeu4.rattachement?.decision === "NON_RATTACHE" && rejeu4.rattachement.tronconId === null && rejeu4.rattachement.ecart === true && typeof rejeu4.rattachement.motif === "string"
    && rejeu6?.statut === "REJOUEE" && rejeu6.rattachement === undefined, { rejeu4, rejeu6 });
  const appareilAutre = await prisma.appareil.create({ data: { userId: agentR1b.id, nom: "tel G1 bis", plateforme: "android" } });
  const rejeuAutre = await operer(e2.operation, T.agentR1b, appareilAutre.id);
  verifier("F22 (m2) la meme operation rejouee par un AUTRE compte : refusee, sans arbitrage ni identifiant (une cle connue n'est pas un oracle)",
    rejeuAutre?.statut === "REJETE" && rejeuAutre.rattachement === undefined && rejeuAutre.entityId === undefined, rejeuAutre);

  // ================================================================ G. Corrections demandees par la contre-revue du lot
  console.log("\n== G. contre-revue : delegation (C1), confirmation hors region (C2, C5), choix declare (C3) ==");
  // ---- C3 : au carrefour de T1 (suivi, cap 90) et T1C (en travers), l'appareil declare avoir « choisi » T1C. Le noyau ne voit pas
  // d'ambiguite entre candidats (T1 est son premier, T1C a une qualite nulle) : le choix declare n'est pas garde.
  const g1 = await pousser({ lat: 9.64, lon: -13.58998, precisionM: 10, tronconId: T1c, rattachement: bloc(T1c, { origine: "CHOISI_PAR_L_AGENT", tronconPrecedentId: T1 }) });
  verifier("G1 (C3) carrefour, choix DECLARE du troncon en travers (pas au premier rang, qualite nulle) : NON rattachee, ecart enregistre, region de la saisie R1",
    g1.resultat?.rattachement?.decision === "NON_RATTACHE" && g1.resultat.rattachement.ecart === true && g1.resultat.rattachement.motif === "TRONCON_LOCAL_DEVANCE"
    && g1.ligne.tronconId === null && g1.ligne.rs === R1 && g1.ligne.d?.serveur.local.rang >= 2 && g1.ligne.d.serveur.local.qualite < 0.35 && g1.ligne.d.serveur.premier.tronconId === T1, g1);
  verifier("G2 (C3) la meme position et le meme choix, origine LOCAL_PROVISOIRE : meme issue (l'origine declaree n'y change rien) ; E10 (liste a trancher du noyau) reste garde",
    (await pousser({ lat: 9.64, lon: -13.58998, precisionM: 10, tronconId: T1c, rattachement: bloc(T1c, { tronconPrecedentId: T1 }) })).resultat?.rattachement?.motif === "TRONCON_LOCAL_DEVANCE"
    && e10.resultat?.rattachement?.decision === "CHOIX_AGENT_RETENU" && e10.ligne.d?.serveur.issue === "CHOIX_AGENT");

  // ---- C2 et C5 : F18 est non rattachee (region de saisie R1) ; le serveur y designe franchement T2, de la region 2.
  const sugg = await post(T.chefR1, `/api/v2/observations/${f18.id}/appariement/suggestion`, {});
  const versionF18 = (await lireLigne(f18.id)).version;
  const horsRegion = await post(T.chefR1, `/api/v2/observations/${f18.id}/appariement/confirmation`, { tronconId: T2 });
  const apresRefus = await lireLigne(f18.id);
  verifier("G3 (C2) le responsable REGIONAL R1 se voit suggerer T2 (region 2) et ne peut PAS le poser : 403 HORS_PERIMETRE, l'observation reste en R1, intacte",
    sugg.status === 200 && sugg.body.suggestion?.tronconId === T2 && horsRegion.status === 403 && horsRegion.body.code === "HORS_PERIMETRE"
    && apresRefus.tronconId === null && apresRefus.rs === R1 && apresRefus.version === versionF18 && (await liste(T.chefR1)).includes(f18.id),
    { sugg: sugg.body, horsRegion: horsRegion.body, apresRefus });
  const national = await post(T.admin, `/api/v2/observations/${f18.id}/appariement/confirmation`, { tronconId: T2 });
  const apresNational = await lireLigne(f18.id);
  verifier("G4 (C2, C5) un compte NATIONAL pose T2 : 200 ; le detail garde la decision de l'envoi ET dit la confirmation (troncon, avant, auteur) ; la region de saisie s'efface",
    national.status === 200 && apresNational.tronconId === T2 && apresNational.rs === null && apresNational.d?.decision === "NON_RATTACHE"
    && apresNational.d.confirmation?.tronconId === T2 && apresNational.d.confirmation.tronconAvant === null && apresNational.d.confirmation.parId === admin.id
    && typeof apresNational.d.confirmation.le === "string" && apresNational.o === "CHOISI_PAR_L_AGENT", { statut: national.status, apresNational });
  verifier("G5 (C2) rattachee a T2 : elle est maintenant de la region 2, vue du responsable R2, plus du responsable R1 (le troncon donne la region)",
    (await liste(tChefR2)).includes(f18.id) && !(await liste(T.chefR1)).includes(f18.id));

  // ---- C1 : une delegation OBSERVATION region R1 au responsable R1. E4 (non rattachee, sans mission, region de saisie R1).
  await prisma.delegationValidation.create({ data: { domaine: "OBSERVATION", validateurId: chefR1.id, regionId: R1, delegueParId: admin.id } as never });
  const valideG6 = await post(T.chefR1, `/api/v2/observations/${e4.id}/validate`, { decision: "VALIDEE" });
  verifier("G6 (C1) le delegue de la region R1 valide l'observation non rattachee sans mission de R1 : 200, delegation couvrante (la region de saisie est lue)",
    valideG6.status === 200 && (await sql<{ statut: string }>(`SELECT statut::text AS statut FROM observations WHERE id = $1`, e4.id))[0].statut === "VALIDEE"
    && (await sql<{ source: string }>(`SELECT source FROM validations WHERE "entityId" = $1 ORDER BY "createdAt" DESC LIMIT 1`, e4.id))[0]?.source === "terrain:DELEGATION_COUVRANTE",
    { statut: valideG6.status, corps: valideG6.body });
  await prisma.delegationValidation.create({ data: { domaine: "OBSERVATION", validateurId: chefR2.id, regionId: R2, delegueParId: admin.id } as never });
  const horsDelegation = await post(tChefR2, `/api/v2/observations/${f7.id}/validate`, { decision: "VALIDEE" });
  verifier("G7 (C1) le delegue de la region R2 ne valide pas F7 (troncon propose R1, ouvrage R2, non rattachee) : sa region est R1, pas celle de l'ouvrage",
    [403, 404].includes(horsDelegation.status) && (await sql<{ statut: string }>(`SELECT statut::text AS statut FROM observations WHERE id = $1`, f7.id))[0].statut === "PROPOSEE",
    { statut: horsDelegation.status, corps: horsDelegation.body });

  const contrainte = await prisma.$executeRawUnsafe(`UPDATE observations SET "rattachementOrigine" = 'AUTRE' WHERE id = $1`, e1.id).then(() => false, () => true);
  const paire = await prisma.$executeRawUnsafe(`UPDATE observations SET "rattachementDetail" = NULL WHERE id = $1`, e1.id).then(() => false, () => true);
  verifier("E8 la base refuse une origine hors liste, et un detail sans origine (ou l'inverse)", contrainte && paire);
  void T1del; void T1nogeom; void T1v; void T2far; void T1e;
}

try {
  await main();
} catch (e) {
  console.error("ERREUR du banc :", e);
  process.exitCode = 1;
} finally {
  conclure();
  await prisma.$disconnect();
  if (process.env.PACK_GARDER !== "1") await banc.fermer();
}
