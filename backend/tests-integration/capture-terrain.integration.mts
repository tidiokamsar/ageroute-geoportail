// Banc d'integration du lot G2 (« capture sur le telephone »). Contrat : docs/terrain/CONTRAT-CAPTURE-TERRAIN.md, section 8.
// Lancer (DATABASE_URL pointe sur `replay`) :
//   npx tsx tests-integration/capture-terrain.integration.mts
//
// CE QUE LE BANC FAIT PASSER PAR LE CODE REEL : l'application ENTIERE (`createApp()` : jetons signes, autorisation lue en base, controle
// territorial, audit transactionnel, multer sur un vrai disque) contre un clone PostGIS jetable portant la migration
// 20261201100000_observations_capture_terrain. RIEN n'est simule.
//
// CE QU'IL PROUVE :
//   - un lot de photos automatiques cree par `sync/push` porte `natureCapture = PHOTOS_AUTO` ; un LECTEUR est refuse ; un lot avec une
//     gravite est refuse ; la BASE refuse aussi un lot qui deviendrait un constat (contrainte) ;
//   - un lot n'est jamais le « dernier releve » d'un troncon, ni une epingle de la carte ; il ne fonde aucune proposition d'etat ; il ne
//     se VALIDE pas (422), il se REJETTE ;
//   - une note vocale televersee devient un media AUDIO, servie avec un type audio, et n'est PAS comptee parmi les photos d'un releve ;
//     un LECTEUR ne peut pas en deposer ; le meme fichier renvoye ne cree rien ;
//   - chaque ecriture est auditee.
// CE QU'IL NE PROUVE PAS : un telephone (camera, capteur de mouvement, micro), ni les volumes de production.
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { ouvrirBancClone } from "./lib/banc-clone.mts";
import { verifier, conclure } from "./lib/verdict.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(BigInt.prototype as any).toJSON = function () { return this.toString(); };

const banc = await ouvrirBancClone("essai_capture_terrain", { migrations: ["20261201100000_observations_capture_terrain"] });
process.env.RATE_LIMIT_V2_MAX = "0";
const { prisma } = await banc.imp("lib/prisma");
const { createApp } = await banc.imp("app");
const { signAccessToken } = await banc.imp("utils/jwt");
const request = (await import("supertest")).default;
const app = createApp();
const fichiersEcrits: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rep = { status: number; body: any; headers: Record<string, string> };
const sql = async <T = Record<string, unknown>>(texte: string, ...params: unknown[]): Promise<T[]> => prisma.$queryRawUnsafe(texte, ...params);
const jeton = (u: { id: string; role: string; email: string }) => signAccessToken({ sub: u.id, role: u.role, email: u.email });
const J = (jours: number) => new Date(Date.now() - jours * 86_400_000);
const get = (token: string, url: string): Promise<Rep> => request(app).get(url).set("Authorization", `Bearer ${token}`) as unknown as Promise<Rep>;
const post = (token: string, url: string, corps: unknown): Promise<Rep> => request(app).post(url).set("Authorization", `Bearer ${token}`).send(corps as object) as unknown as Promise<Rep>;

async function refuseParLaBase(requete: string, ...params: unknown[]): Promise<{ refuse: boolean; message: string }> {
  try { await prisma.$executeRawUnsafe(requete, ...params); return { refuse: false, message: "" }; }
  catch (e) { return { refuse: true, message: String((e as Error).message) }; }
}

async function main() {
  // ================================================================ Fixtures
  await sql(`INSERT INTO regions (nom) VALUES ('Region capture 1')`);
  const R1 = Number((await sql<{ id: number }>(`SELECT id FROM regions WHERE nom = 'Region capture 1'`))[0].id);
  const mkUser = (email: string, role: string) => prisma.user.create({ data: { email, nomComplet: `Nom ${email.split("@")[0]}`, passwordHash: "x", role, modulesAutorises: ["inspections", "troncons", "ouvrages", "geoportail"] } });
  const admin = await mkUser("admin@g2.invalid", "ADMIN");
  const chef = await mkUser("chef@g2.invalid", "GESTIONNAIRE");
  const agent = await mkUser("agent@g2.invalid", "INSPECTEUR");
  const lecteur = await mkUser("lecteur@g2.invalid", "LECTEUR");
  const T = { admin: jeton(admin), chef: jeton(chef), agent: jeton(agent), lecteur: jeton(lecteur) };
  for (const u of [chef, agent, lecteur]) {
    await sql(`INSERT INTO perimetres_comptes ("userId", "regionId", "accordeParId") VALUES ($1, $2, $3)`, u.id, R1, admin.id);
  }
  const T1 = randomUUID();
  await sql(`INSERT INTO troncons (id, code, nom, classe, "regionId", "longueurKm", revetement, etat, "pkDebut", "pkFin", geom, "updatedAt")
    VALUES ($1, 'G2-T1', 'Nom G2-T1', 'RN', $2, 2.2, 'BITUME', 'BON'::"EtatPatrimoine", 0, 2.2, ST_SetSRID(ST_MakeLine(ST_MakePoint(-13.60, 9.64), ST_MakePoint(-13.58, 9.64)), 4326), now())`, T1, R1);
  const mission = await prisma.mission.create({ data: { code: "G2-M1", intitule: "Mission banc G2", type: "SURVEILLANCE", createurId: chef.id, assigneId: agent.id, regionId: R1 } });
  const devAgent = await prisma.appareil.create({ data: { userId: agent.id, nom: "tel G2", plateforme: "android" } });
  const devLecteur = await prisma.appareil.create({ data: { userId: lecteur.id, nom: "tel lecteur G2", plateforme: "android" } });
  const push = (token: string, appareilId: string, operations: unknown[]) => post(token, "/api/v2/sync/push", { appareilId, operations });

  // Un constat ordinaire, ANCIEN, sur T1 : c'est lui qui doit rester le dernier releve.
  const constat = await prisma.observation.create({ data: { clientOperationId: randomUUID(), agentId: agent.id, type: "DEGRADATION", gravite: "MOYENNE", observeA: J(5), tronconId: T1, missionId: mission.id, lat: 9.64, lon: -13.595 } });
  await sql(`UPDATE observations SET geom = ST_SetSRID(ST_MakePoint(-13.595, 9.64), 4326) WHERE id = $1`, constat.id);

  // ================================================================ A. Creation d'un lot par la synchronisation
  console.log("\n== A. lot de photos automatiques ==");
  const lotId = randomUUID(); const lotOp = randomUUID();
  const opLot = (operationId: string, entityId: string, payload: Record<string, unknown>) => ({ operationId, entityType: "Observation", entityId, operation: "CREATE", baseVersion: null, payload });
  const chargeLot = { type: "AUTRE", description: "Photos automatiques en roulant, aucun constat (session banc, pas de 100 m).", observeA: J(0.1).toISOString(), lat: 9.64, lon: -13.592, precisionM: 6, tronconId: T1, missionId: mission.id, capture: { nature: "PHOTOS_AUTO" } };
  let r = await push(T.agent, devAgent.id, [opLot(lotOp, lotId, chargeLot)]);
  const res = r.body.resultats?.[0];
  verifier("A1 INSPECTEUR : le lot est cree (SYNCHRONISE)", r.status === 200 && res?.statut === "SYNCHRONISE", r.body);
  const ligne = (await sql<{ natureCapture: string | null; type: string; gravite: string | null; statut: string }>(`SELECT "natureCapture", type::text, gravite::text, statut::text FROM observations WHERE id = $1`, lotId))[0];
  verifier("A1 natureCapture = PHOTOS_AUTO, type AUTRE, sans gravite, PROPOSEE", ligne?.natureCapture === "PHOTOS_AUTO" && ligne.type === "AUTRE" && ligne.gravite === null && ligne.statut === "PROPOSEE", ligne);
  const auditLot = await sql<{ n: bigint }>(`SELECT count(*) n FROM audit_logs WHERE "entityType" = 'Observation' AND "entityId" = $1 AND action = 'CREATE'`, lotId);
  verifier("A1 la creation est auditee", Number(auditLot[0].n) === 1);

  r = await push(T.lecteur, devLecteur.id, [opLot(randomUUID(), randomUUID(), { ...chargeLot, missionId: undefined })]);
  verifier("A2 LECTEUR : REJETE CAPTURE_REFUSEE:ROLE_INSUFFISANT, definitif", r.body.resultats?.[0]?.statut === "REJETE" && r.body.resultats[0].motif === "CAPTURE_REFUSEE:ROLE_INSUFFISANT" && r.body.resultats[0].reessayerDansMs === undefined, r.body);
  r = await push(T.agent, devAgent.id, [opLot(randomUUID(), randomUUID(), { ...chargeLot, gravite: "FORTE" })]);
  verifier("A3 un lot avec une gravite : PAYLOAD_INVALIDE:Observation", r.body.resultats?.[0]?.motif === "PAYLOAD_INVALIDE:Observation", r.body);
  r = await push(T.agent, devAgent.id, [opLot(randomUUID(), randomUUID(), { ...chargeLot, type: "DEGRADATION" })]);
  verifier("A3 un lot de type qualifie : PAYLOAD_INVALIDE:Observation", r.body.resultats?.[0]?.motif === "PAYLOAD_INVALIDE:Observation", r.body);
  r = await push(T.agent, devAgent.id, [opLot(lotOp, lotId, chargeLot)]);
  verifier("A4 la meme operation renvoyee : REJOUEE, aucun doublon", r.body.resultats?.[0]?.statut === "REJOUEE" && Number((await sql<{ n: bigint }>(`SELECT count(*) n FROM observations WHERE "natureCapture" = 'PHOTOS_AUTO'`))[0].n) === 1, r.body);

  const parLaBase = await refuseParLaBase(`UPDATE observations SET gravite = 'FORTE' WHERE id = $1`, lotId);
  verifier("A5 la BASE refuse qu'un lot devienne un constat (gravite)", parLaBase.refuse && /natureCapture_constat_check/.test(parLaBase.message), parLaBase.message);
  const parLaBase2 = await refuseParLaBase(`UPDATE observations SET "natureCapture" = 'VIDEO' WHERE id = $1`, lotId);
  verifier("A5 la BASE refuse une nature inconnue", parLaBase2.refuse && /natureCapture_check/.test(parLaBase2.message), parLaBase2.message);

  const majGravite = await push(T.agent, devAgent.id, [{ operationId: randomUUID(), entityType: "Observation", entityId: lotId, operation: "UPDATE", baseVersion: 1, payload: { gravite: "FORTE" } }]);
  verifier("A6 UPDATE posant une gravite : REJETE CAPTURE_AUTO_NON_CONSTAT, rien d'ecrit", majGravite.body.resultats?.[0]?.motif === "CAPTURE_AUTO_NON_CONSTAT"
    && (await sql<{ gravite: string | null }>(`SELECT gravite::text FROM observations WHERE id = $1`, lotId))[0].gravite === null, majGravite.body);

  // ================================================================ B. Photos du lot (route existante)
  console.log("\n== B. photos du lot ==");
  const jpeg = (graine: string) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`banc-g2-${graine}-${randomUUID()}`), Buffer.from([0xff, 0xd9])]);
  let up = await request(app).post(`/api/v2/observations/${lotId}/photos`).set("Authorization", `Bearer ${T.agent}`)
    .field("lat", "9.64").field("lon", "-13.592").field("cap", "87").field("capturedA", J(0.1).toISOString())
    .attach("photo", jpeg("1"), { filename: "auto-1.jpg", contentType: "image/jpeg" }) as unknown as Rep;
  verifier("B1 une photo rejoint le lot, avec son cap", up.status === 201 && up.body.type === "PHOTO" && up.body.cap === 87, up.body);
  if (up.body?.chemin) fichiersEcrits.push(up.body.chemin);
  await prisma.observation.update({ where: { id: lotId }, data: { agentId: agent.id } });

  // ================================================================ C. Un lot n'est pas un releve
  console.log("\n== C. un lot n'est pas un releve ==");
  r = await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve`);
  verifier("C1 le dernier releve de T1 reste le constat ancien, pas le lot plus recent", r.status === 200 && r.body.dernierReleve?.id === constat.id, r.body.dernierReleve);
  const carte = await get(T.chef, `/api/v2/terrain/carte?bbox=-13.61,9.63,-13.57,9.65&limite=500`);
  verifier("C2 le lot n'est pas une epingle de la carte ; le constat l'est", carte.status === 200 && !(carte.body.epingles ?? []).some((e: { id: string }) => e.id === lotId) && (carte.body.epingles ?? []).some((e: { id: string }) => e.id === constat.id), carte.body.epingles?.map((e: { id: string }) => e.id));
  const prop = await post(T.agent, "/api/v2/terrain/mises-a-jour", { clientOperationId: randomUUID(), cible: { type: "TRONCON", id: T1 }, champ: "etat", valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: lotId } });
  verifier("C3 une proposition d'etat fondee sur un lot est refusee (RELEVE_NON_RETENU, CAPTURE_AUTOMATIQUE)", prop.status === 422 && (prop.body.code === "RELEVE_NON_RETENU" || prop.body.erreur === "RELEVE_NON_RETENU") && JSON.stringify(prop.body).includes("CAPTURE_AUTOMATIQUE"), prop.body);
  const pushProp = await push(T.agent, devAgent.id, [{ operationId: randomUUID(), entityType: "MiseAJourTerrain", entityId: randomUUID(), operation: "CREATE", baseVersion: null, payload: { cible: { type: "TRONCON", id: T1 }, champ: "etat", valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: lotId } } }]);
  verifier("C3 meme refus par la synchronisation (MISE_A_JOUR_REFUSEE:RELEVE_NON_RETENU)", pushProp.body.resultats?.[0]?.motif === "MISE_A_JOUR_REFUSEE:RELEVE_NON_RETENU", pushProp.body);
  const officiel = (await sql<{ etat: string }>(`SELECT etat::text FROM troncons WHERE id = $1`, T1))[0].etat;
  verifier("C3 l'etat officiel de T1 n'a pas bouge", officiel === "BON", officiel);

  const valide = await post(T.chef, `/api/v2/observations/${lotId}/validate`, { decision: "VALIDEE" });
  verifier("C4 un lot ne se VALIDE pas : 422 CAPTURE_AUTOMATIQUE_NON_VALIDABLE, statut inchange", valide.status === 422 && valide.body.code === "CAPTURE_AUTOMATIQUE_NON_VALIDABLE"
    && (await sql<{ statut: string }>(`SELECT statut::text FROM observations WHERE id = $1`, lotId))[0].statut === "PROPOSEE", valide.body);
  const liste = await get(T.chef, `/api/v2/observations?limite=50`);
  const dansListe = (liste.body.observations ?? []).find((o: { id: string }) => o.id === lotId);
  verifier("C5 la liste des observations rend le lot AVEC sa nature (l'ecran de validation le marque)", liste.status === 200 && dansListe?.natureCapture === "PHOTOS_AUTO", { statut: liste.status, trouve: !!dansListe });

  // ================================================================ D. Note vocale
  console.log("\n== D. note vocale ==");
  const son = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from(`banc-g2-son-${randomUUID()}`)]);
  up = await request(app).post(`/api/v2/observations/${constat.id}/audio`).set("Authorization", `Bearer ${T.agent}`)
    .field("lat", "9.64").field("lon", "-13.595").field("capturedA", J(5).toISOString())
    .attach("audio", son, { filename: "note.webm", contentType: "audio/webm;codecs=opus" }) as unknown as Rep;
  verifier("D1 la note vocale devient un media AUDIO au type nu, fichier .weba", up.status === 201 && up.body.type === "AUDIO" && up.body.mimeType === "audio/webm" && /\.weba$/.test(up.body.chemin), up.body);
  const chemin = up.body?.chemin as string;
  if (chemin) fichiersEcrits.push(chemin);
  const auditAudio = await sql<{ n: bigint }>(`SELECT count(*) n FROM audit_logs WHERE "entityType" = 'MediaObservation' AND "entityId" = $1 AND action = 'CREATE'`, up.body?.id);
  verifier("D1 l'ecriture est auditee", Number(auditAudio[0].n) === 1);
  const rejeu = await request(app).post(`/api/v2/observations/${constat.id}/audio`).set("Authorization", `Bearer ${T.agent}`)
    .attach("audio", son, { filename: "note.webm", contentType: "audio/webm" }) as unknown as Rep;
  verifier("D2 le meme fichier renvoye : 200, la ligne existante, rien de cree", rejeu.status === 200 && rejeu.body.id === up.body.id
    && Number((await sql<{ n: bigint }>(`SELECT count(*) n FROM medias_observation WHERE type = 'AUDIO'`))[0].n) === 1, rejeu.body);
  const parLecteur = await request(app).post(`/api/v2/observations/${constat.id}/audio`).set("Authorization", `Bearer ${T.lecteur}`)
    .attach("audio", Buffer.from(`autre-${randomUUID()}`), { filename: "n.webm", contentType: "audio/webm" }) as unknown as Rep;
  verifier("D3 un LECTEUR : 403", parLecteur.status === 403, parLecteur.body);
  const image = await request(app).post(`/api/v2/observations/${constat.id}/audio`).set("Authorization", `Bearer ${T.agent}`)
    .attach("audio", jpeg("x"), { filename: "n.webm", contentType: "image/jpeg" }) as unknown as Rep;
  verifier("D4 une image envoyee comme note : 415 FORMAT_AUDIO_REFUSE", image.status === 415 && image.body.code === "FORMAT_AUDIO_REFUSE", image.body);
  const servi = await request(app).get(`/api/photos/${chemin}`).set("Authorization", `Bearer ${T.agent}`) as unknown as Rep;
  verifier("D5 servie a l'auteur avec un type AUDIO (audio/webm)", servi.status === 200 && String(servi.headers["content-type"]).startsWith("audio/webm"), servi.headers["content-type"]);
  const serviLecteur = await request(app).get(`/api/photos/${chemin}`).set("Authorization", `Bearer ${T.lecteur}`) as unknown as Rep;
  verifier("D5 un compte qui n'est ni l'auteur, ni de la mission, ni responsable : 404", serviLecteur.status === 404, serviLecteur.status);

  r = await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve`);
  verifier("D6 la note vocale n'est pas comptee parmi les photos du releve (nbPhotos 0, aucune vignette)", r.body.dernierReleve?.id === constat.id && r.body.dernierReleve.nbPhotos === 0 && r.body.dernierReleve.vignette === null, r.body.dernierReleve);
}

try {
  await main();
} catch (e) {
  console.error("ERREUR du banc :", e);
  process.exitCode = 1;
} finally {
  conclure();
  for (const f of fichiersEcrits) rmSync(join(process.cwd(), "uploads", "photos", f), { force: true });
  await prisma.$disconnect();
  await banc.fermer();
}
