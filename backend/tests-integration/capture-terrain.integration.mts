// Banc d'integration du lot G2 (« capture sur le telephone »). Contrat : docs/terrain/CONTRAT-CAPTURE-TERRAIN.md, section 8.
// Lancer (DATABASE_URL pointe sur `replay`) :
//   npx tsx tests-integration/capture-terrain.integration.mts
//
// CE QUE LE BANC FAIT PASSER PAR LE CODE REEL : l'application ENTIERE (`createApp()` : jetons signes, autorisation lue en base, controle
// territorial, audit transactionnel, multer sur un vrai disque) contre un clone PostGIS jetable portant la migration
// 20261201100000_observations_capture_terrain. RIEN n'est simule.
//
// CE QU'IL PROUVE :
//   - un lot de photos automatiques cree par `sync/push` porte `natureCapture = PHOTOS_AUTO` ; un lot avec une
//     gravite est refuse ; la BASE refuse aussi un lot qui deviendrait un constat (contrainte) ;
//   - un lot n'est jamais le « dernier releve » d'un troncon, ni une epingle de la carte ; il ne fonde aucune proposition d'etat ; il ne
//     se VALIDE pas (422), il se REJETTE ;
//   - une note vocale televersee devient un media AUDIO, servie avec un type audio, et n'est PAS comptee parmi les photos d'un releve ;
//     le meme fichier renvoye ne cree rien ; un contenu sans signature audio est refuse ;
//   - chaque ecriture est auditee ;
//   - REVUE DU LOT (01/12/2026) : un lot n'entre ni dans l'historique d'une section ni dans le classement « a controler » (MAJEUR 1) ; le
//     doublon d'une photo porte le code PHOTO_DEJA_RATTACHEE (MOYEN 1) ; une proposition fondee sur un lot (ecrite hors de l'API) n'est
//     pas affichee par la superposition (mineur 5) ;
//   - D-C1-6 (01/12/2026) : la matrice du LECTEUR, ce qu'il peut (observation, lot, photo, note, proposition, lecture de SES releves) et
//     ce qu'il ne peut pas (valider, trancher, inspection, saisie d'autrui, rattachement, arbitrage), base relue.
// CE QU'IL NE PROUVE PAS : un telephone (camera, capteur de mouvement, micro), ni les volumes de production.
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { ouvrirBancClone } from "./lib/banc-clone.mts";
import { verifier, conclure } from "./lib/verdict.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(BigInt.prototype as any).toJSON = function () { return this.toString(); };

const banc = await ouvrirBancClone("essai_capture_terrain", { migrations: ["20261201100000_observations_capture_terrain", "20261201110000_configuration_collecte"] });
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

  // A2 (refus du LECTEUR) est remplace par la section L (D-C1-6 de l'utilisateur, 01/12/2026) : le LECTEUR cree un lot.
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
  // CONTRAT MODIFIE (D-C1-6, 01/12/2026) : le LECTEUR n'est plus refuse par son role ; la note sur l'observation d'AUTRUI reste refusee (404).
  const parLecteur = await request(app).post(`/api/v2/observations/${constat.id}/audio`).set("Authorization", `Bearer ${T.lecteur}`)
    .attach("audio", Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from(`autre-${randomUUID()}`)]), { filename: "n.webm", contentType: "audio/webm" }) as unknown as Rep;
  verifier("D3 un LECTEUR sur l'observation d'autrui : 404, rien de cree", parLecteur.status === 404
    && Number((await sql<{ n: bigint }>(`SELECT count(*) n FROM medias_observation WHERE type = 'AUDIO'`))[0].n) === 1, parLecteur.body);
  const fauxSon = await request(app).post(`/api/v2/observations/${constat.id}/audio`).set("Authorization", `Bearer ${T.agent}`)
    .attach("audio", Buffer.from(`<html>pas-un-son-${randomUUID()}</html>`), { filename: "n.webm", contentType: "audio/webm" }) as unknown as Rep;
  verifier("D4 un contenu annonce audio/webm sans la signature WebM : 415 FORMAT_AUDIO_REFUSE, rien de cree (revue, mineur 1)", fauxSon.status === 415 && fauxSon.body.code === "FORMAT_AUDIO_REFUSE"
    && Number((await sql<{ n: bigint }>(`SELECT count(*) n FROM medias_observation WHERE type = 'AUDIO'`))[0].n) === 1, fauxSon.body);
  const image = await request(app).post(`/api/v2/observations/${constat.id}/audio`).set("Authorization", `Bearer ${T.agent}`)
    .attach("audio", jpeg("x"), { filename: "n.webm", contentType: "image/jpeg" }) as unknown as Rep;
  verifier("D4 une image envoyee comme note : 415 FORMAT_AUDIO_REFUSE", image.status === 415 && image.body.code === "FORMAT_AUDIO_REFUSE", image.body);
  const servi = await request(app).get(`/api/photos/${chemin}`).set("Authorization", `Bearer ${T.agent}`) as unknown as Rep;
  verifier("D5 servie a l'auteur avec un type AUDIO (audio/webm)", servi.status === 200 && String(servi.headers["content-type"]).startsWith("audio/webm"), servi.headers["content-type"]);
  const serviLecteur = await request(app).get(`/api/photos/${chemin}`).set("Authorization", `Bearer ${T.lecteur}`) as unknown as Rep;
  verifier("D5 un compte qui n'est ni l'auteur, ni de la mission, ni responsable : 404", serviLecteur.status === 404, serviLecteur.status);

  r = await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve`);
  verifier("D6 la note vocale n'est pas comptee parmi les photos du releve (nbPhotos 0, aucune vignette)", r.body.dernierReleve?.id === constat.id && r.body.dernierReleve.nbPhotos === 0 && r.body.dernierReleve.vignette === null, r.body.dernierReleve);

  // ================================================================ R. Corrections de la revue du lot G2 (01/12/2026)
  console.log("\n== R. revue du lot G2 ==");
  const tronconLot = (await sql<{ tronconId: string | null }>(`SELECT "tronconId" FROM observations WHERE id = $1`, lotId))[0].tronconId;
  verifier("R0 le lot est bien rattache a T1 (sinon les verifications suivantes ne prouveraient rien)", tronconLot === T1, tronconLot);
  const histo = await get(T.chef, `/api/v2/fiche-360/troncons/${T1}/constats`);
  verifier("R1 (MAJEUR 1) l'historique de T1 ne compte que le constat, pas le lot (total 1, liste sans le lot)", histo.status === 200 && histo.body.historique?.total === 1
    && !(histo.body.liste ?? []).some((c: { id: string }) => c.id === lotId) && (histo.body.liste ?? []).some((c: { id: string }) => c.id === constat.id), { statut: histo.status, total: histo.body.historique?.total, liste: histo.body.liste?.map((c: { id: string }) => c.id) });
  const classement = await get(T.chef, `/api/v2/fiche-360/a-controler?limite=100`);
  verifier("R1 (MAJEUR 1) le classement « a controler » ne lit que le constat de T1 (constatsLus 1)", classement.status === 200 && classement.body.constatsLus === 1, { statut: classement.status, lus: classement.body.constatsLus });
  const autreObs = await prisma.observation.create({ data: { clientOperationId: randomUUID(), agentId: agent.id, type: "CHAUSSEE", observeA: J(1), tronconId: T1, missionId: mission.id } });
  const photoDouble = jpeg("double");
  const premiere = await request(app).post(`/api/v2/observations/${lotId}/photos`).set("Authorization", `Bearer ${T.agent}`).attach("photo", photoDouble, { filename: "auto-2.jpg", contentType: "image/jpeg" }) as unknown as Rep;
  if (premiere.body?.chemin) fichiersEcrits.push(premiere.body.chemin);
  const doublon = await request(app).post(`/api/v2/observations/${autreObs.id}/photos`).set("Authorization", `Bearer ${T.agent}`).attach("photo", photoDouble, { filename: "auto-2.jpg", contentType: "image/jpeg" }) as unknown as Rep;
  verifier("R2 (MOYEN 1) le meme fichier sur une AUTRE observation : 409 au code type PHOTO_DEJA_RATTACHEE", premiere.status === 201 && doublon.status === 409 && doublon.body.code === "PHOTO_DEJA_RATTACHEE", doublon.body);
  // Une proposition fondee sur un lot ne peut pas naitre par l'API (C3) ; ecrite directement en base, la superposition ne l'affiche pas.
  await sql(`INSERT INTO mises_a_jour_terrain (id, "clientOperationId", "entityType", "tronconId", champ, "valeurProposee", "releveType", "releveId", "releveAuteurId", "auteurId", "constateLe")
    VALUES ($1, $2, 'Troncon', $3, 'etat', 'CRITIQUE', 'Observation', $4, $5, $5, now())`, randomUUID(), randomUUID(), T1, lotId, agent.id);
  const sup = await get(T.chef, "/api/v2/terrain/superposition");
  const eT1 = (sup.body.elements ?? []).find((e: { id: string }) => e.id === T1);
  verifier("R3 (mineur 5) une proposition fondee sur un lot n'est pas affichee comme constat par la superposition", sup.status === 200 && (eT1 === undefined || eT1.champs?.etat?.valeurConstatee !== "CRITIQUE"), eT1);

  // ================================================================ L. D-C1-6 : le LECTEUR en collecte (01/12/2026)
  console.log("\n== L. D-C1-6 : le LECTEUR ==");
  const lObs = randomUUID(); const lLot = randomUUID(); const lObs2 = randomUUID();
  r = await push(T.lecteur, devLecteur.id, [
    opLot(randomUUID(), lObs, { type: "CHAUSSEE", gravite: "FORTE", description: "Nid de poule (lecteur)", observeA: J(0.05).toISOString(), lat: 9.64, lon: -13.585, tronconId: T1 }),
    opLot(randomUUID(), lLot, { ...chargeLot, missionId: undefined, observeA: J(0.04).toISOString() }),
    opLot(randomUUID(), lObs2, { type: "ASSAINISSEMENT", description: "Fosse bouchee (lecteur)", observeA: J(0.03).toISOString(), lat: 9.64, lon: -13.584, tronconId: T1 }),
  ]);
  verifier("L1 PEUT : un LECTEUR cree une observation ordinaire, un lot de photos automatiques et une anomalie (SYNCHRONISE x3)", (r.body.resultats ?? []).length === 3 && r.body.resultats.every((x: { statut: string }) => x.statut === "SYNCHRONISE"), r.body);
  const lignesL = await sql<{ id: string; natureCapture: string | null; statut: string; agentId: string }>(`SELECT id, "natureCapture", statut::text, "agentId" FROM observations WHERE id = ANY($1::text[])`, [lObs, lLot, lObs2]);
  verifier("L1 PEUT : en base, trois observations PROPOSEE du LECTEUR, le lot marque PHOTOS_AUTO", lignesL.length === 3 && lignesL.every((l) => l.statut === "PROPOSEE" && l.agentId === lecteur.id) && lignesL.find((l) => l.id === lLot)?.natureCapture === "PHOTOS_AUTO", lignesL);
  const photoL = await request(app).post(`/api/v2/observations/${lObs}/photos`).set("Authorization", `Bearer ${T.lecteur}`).attach("photo", jpeg("lecteur"), { filename: "p.jpg", contentType: "image/jpeg" }) as unknown as Rep;
  if (photoL.body?.chemin) fichiersEcrits.push(photoL.body.chemin);
  const photoLot = await request(app).post(`/api/v2/observations/${lLot}/photos`).set("Authorization", `Bearer ${T.lecteur}`).attach("photo", jpeg("lecteur-lot"), { filename: "auto.jpg", contentType: "image/jpeg" }) as unknown as Rep;
  if (photoLot.body?.chemin) fichiersEcrits.push(photoLot.body.chemin);
  const noteL = await request(app).post(`/api/v2/observations/${lObs}/audio`).set("Authorization", `Bearer ${T.lecteur}`)
    .attach("audio", Buffer.concat([Buffer.from("OggS"), Buffer.from(`lecteur-${randomUUID()}`)]), { filename: "n.ogg", contentType: "audio/ogg" }) as unknown as Rep;
  if (noteL.body?.chemin) fichiersEcrits.push(noteL.body.chemin);
  verifier("L2 PEUT : photo de son observation, photo de son lot, note vocale (201 x3)", photoL.status === 201 && photoLot.status === 201 && noteL.status === 201, [photoL.status, photoLot.status, noteL.status]);
  const propL = await post(T.lecteur, "/api/v2/terrain/mises-a-jour", { clientOperationId: randomUUID(), cible: { type: "TRONCON", id: T1 }, champ: "etat", valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: lObs } });
  verifier("L3 PEUT : proposer une correction depuis SON releve (201, A_VALIDER)", propL.status === 201 && propL.body.statut === "A_VALIDER", propL.body);
  const propSync = await push(T.lecteur, devLecteur.id, [{ operationId: randomUUID(), entityType: "MiseAJourTerrain", entityId: randomUUID(), operation: "CREATE", baseVersion: null, payload: { cible: { type: "TRONCON", id: T1 }, champ: "revetement", valeur: "LATERITE", releve: { type: "OBSERVATION", id: lObs2 } } }]);
  verifier("L3 PEUT : proposer par la synchronisation (SYNCHRONISE)", propSync.body.resultats?.[0]?.statut === "SYNCHRONISE", propSync.body);
  verifier("L3 l'etat officiel de T1 n'a pas bouge (BON) : une proposition n'est pas officielle", (await sql<{ etat: string }>(`SELECT etat::text FROM troncons WHERE id = $1`, T1))[0].etat === "BON");
  const dernierL = await get(T.lecteur, `/api/v2/terrain/troncons/${T1}/dernier-releve`);
  verifier("L4 PEUT : consulter SON dernier releve sur T1 (le sien, jamais le constat de l'agent)", dernierL.status === 200 && [lObs, lObs2].includes(dernierL.body.dernierReleve?.id), dernierL.body.dernierReleve?.id);
  const carteL = await get(T.lecteur, `/api/v2/terrain/carte?bbox=-13.61,9.63,-13.57,9.65&limite=500`);
  const idsCarteL = (carteL.body.epingles ?? []).map((e: { id: string }) => e.id);
  verifier("L4 PEUT : la carte des releves ne lui montre que les siens (jamais le constat ni le lot de l'agent)", carteL.status === 200 && idsCarteL.includes(lObs) && !idsCarteL.includes(constat.id) && !idsCarteL.includes(lotId), idsCarteL);
  const mesProps = await get(T.lecteur, "/api/v2/terrain/mises-a-jour?statut=A_VALIDER&limite=100");
  verifier("L4 PEUT : suivre le statut de SES propositions (et seulement les siennes)", mesProps.status === 200 && (mesProps.body.items ?? []).length >= 2 && mesProps.body.items.every((m: { auteur: { id: string } }) => m.auteur.id === lecteur.id), (mesProps.body.items ?? []).map((m: { auteur: { id: string } }) => m.auteur.id));
  const mesObs = await get(T.lecteur, "/api/v2/observations?limite=100");
  const listeObs = (mesObs.body.observations ?? mesObs.body.items ?? []) as { id: string; agentId: string; statut: string }[];
  verifier("L4 PEUT : lister SES observations avec leur statut (jamais celles de l'agent)", mesObs.status === 200 && listeObs.length > 0 && listeObs.every((o) => o.agentId === lecteur.id) && listeObs.some((o) => o.id === lObs && o.statut === "PROPOSEE"), { statut: mesObs.status, n: listeObs.length });

  const valObs = await post(T.lecteur, `/api/v2/observations/${constat.id}/validate`, { decision: "VALIDEE" });
  verifier("L5 NE PEUT PAS : valider une observation (403 ROLE_INSUFFISANT), statut inchange", valObs.status === 403
    && (await sql<{ statut: string }>(`SELECT statut::text FROM observations WHERE id = $1`, constat.id))[0].statut === "PROPOSEE", valObs.body);
  const trancheV = await post(T.lecteur, `/api/v2/terrain/mises-a-jour/${propL.body.id}/valider`, {});
  const trancheR = await post(T.lecteur, `/api/v2/terrain/mises-a-jour/${propL.body.id}/rejeter`, { motif: "je retire" });
  verifier("L5 NE PEUT PAS : valider ou rejeter une proposition, meme la sienne (403 x2), toujours A_VALIDER", trancheV.status === 403 && trancheR.status === 403
    && (await sql<{ statut: string }>(`SELECT statut::text FROM mises_a_jour_terrain WHERE id = $1`, propL.body.id))[0].statut === "A_VALIDER", [trancheV.status, trancheR.status]);
  const insp = await post(T.lecteur, "/api/inspections", { tronconId: T1, dateInspection: new Date().toISOString(), etatConstate: "MAUVAIS" });
  verifier("L6 NE PEUT PAS : creer une inspection (elle ecrit l'etat officiel) : 403", insp.status === 403, insp.status);
  const avantConstat = (await sql<{ version: number; description: string | null; deletedAt: Date | null }>(`SELECT version, description, "deletedAt" FROM observations WHERE id = $1`, constat.id))[0];
  const majAutrui = await push(T.lecteur, devLecteur.id, [
    { operationId: randomUUID(), entityType: "Observation", entityId: constat.id, operation: "UPDATE", baseVersion: avantConstat.version, payload: { description: "modifie par le lecteur" } },
    { operationId: randomUUID(), entityType: "Observation", entityId: constat.id, operation: "DELETE", baseVersion: avantConstat.version, payload: {} },
  ]);
  const apresConstat = (await sql<{ version: number; description: string | null; deletedAt: Date | null }>(`SELECT version, description, "deletedAt" FROM observations WHERE id = $1`, constat.id))[0];
  verifier("L7 NE PEUT PAS : modifier ni supprimer l'observation d'autrui (REJETE OPERATION_NON_AUTORISEE x2), base inchangee", (majAutrui.body.resultats ?? []).length === 2
    && majAutrui.body.resultats.every((x: { statut: string; motif: string }) => x.statut === "REJETE" && x.motif === "OPERATION_NON_AUTORISEE")
    && JSON.stringify(avantConstat) === JSON.stringify(apresConstat), majAutrui.body);
  const confirmation = await post(T.lecteur, `/api/v2/observations/${lObs}/appariement/confirmation`, { tronconId: T1 });
  verifier("L8 NE PEUT PAS : confirmer un rattachement (403)", confirmation.status === 403, confirmation.status);
  const conflits = await get(T.lecteur, "/api/v2/sync/conflits");
  verifier("L8 NE PEUT PAS : lister les conflits a arbitrer (403)", conflits.status === 403, conflits.status);
  const propAutrui = await post(T.lecteur, "/api/v2/terrain/mises-a-jour", { clientOperationId: randomUUID(), cible: { type: "TRONCON", id: T1 }, champ: "etat", valeur: "CRITIQUE", releve: { type: "OBSERVATION", id: constat.id } });
  verifier("L9 NE PEUT PAS : proposer depuis le releve d'autrui (404 INTROUVABLE, reference releve)", propAutrui.status === 404 && propAutrui.body.reference === "releve", propAutrui.body);
  const auditsL = await sql<{ n: bigint }>(`SELECT count(*) n FROM audit_logs WHERE "userId" = $1 AND action = 'CREATE'`, lecteur.id);
  verifier("L10 toute ecriture du LECTEUR est auditee (observations, medias, propositions : au moins 7 lignes CREATE)", Number(auditsL[0].n) >= 7, Number(auditsL[0].n));

  // ================================================================ P. Parametres de collecte administres (D-C1-4 « collecte », 01/12/2026)
  console.log("\n== P. parametres de collecte ==");
  const put = (token: string, corps: unknown): Promise<Rep> => request(app).put("/api/v2/parametres-collecte").set("Authorization", `Bearer ${token}`).send(corps as object) as unknown as Promise<Rep>;
  let pc = await get(T.lecteur, "/api/v2/parametres-collecte");
  verifier("P1 un LECTEUR lit les parametres ; sans version posee : DEFAUT, version 0, espacement 100 m, GPS 10/20/50, stockage 70/85", pc.status === 200 && pc.body.parametres?.version === 0 && pc.body.parametres.profil === "DEFAUT"
    && pc.body.parametres.valeurs.espacementPhotoM === 100 && pc.body.parametres.valeurs.precisionGps.degradeeMaxM === 50 && pc.body.parametres.valeurs.stockage.critiquePct === 85, pc.body);
  pc = await put(T.chef, { profil: "EXPERIMENTATION_RN1", justification: "Essai RN1 par un gestionnaire" });
  verifier("P2 un GESTIONNAIRE ne pose pas les parametres (403), rien en base", pc.status === 403 && Number((await sql<{ n: bigint }>(`SELECT count(*) n FROM configuration_collecte`))[0].n) === 0, pc.status);
  pc = await put(T.admin, { profil: "EXPERIMENTATION_RN1", justification: "Lancement de l'experimentation RN1" });
  const hist = await sql<{ version: number; profil: string; justification: string }>(`SELECT version, profil, justification FROM configuration_collecte_historique ORDER BY id`);
  const auditP = await sql<{ n: bigint }>(`SELECT count(*) n FROM audit_logs WHERE "entityType" = 'ConfigurationCollecte' AND action = 'UPDATE' AND "userId" = $1`, admin.id);
  verifier("P3 un ADMIN applique le profil « Experimentation RN1 » : version 1, une ligne d'historique, une ligne d'audit", pc.status === 200 && pc.body.parametres?.profil === "EXPERIMENTATION_RN1" && pc.body.parametres.version === 1
    && hist.length === 1 && hist[0].profil === "EXPERIMENTATION_RN1" && Number(auditP[0].n) === 1, { statut: pc.status, hist, audit: Number(auditP[0].n) });
  pc = await put(T.admin, { valeurs: { espacementPhotoM: 50, precisionGps: { souhaiteeM: 10, acceptableM: 20, degradeeMaxM: 50 }, stockage: { alertePct: 60, critiquePct: 80 }, capaciteIndicative: { photos: 400, mo: 120 } }, justification: "Pas plus serre apres une semaine sur RN1" });
  verifier("P4 un jeu personnalise : version 2, PERSONNALISE, relu par un INSPECTEUR", pc.status === 200 && (await get(T.agent, "/api/v2/parametres-collecte")).body.parametres?.valeurs?.espacementPhotoM === 50 && pc.body.parametres.profil === "PERSONNALISE" && pc.body.parametres.version === 2, pc.body);
  pc = await put(T.admin, { profil: "DEFAUT", justification: "court" });
  verifier("P5 justification trop courte : 422 JUSTIFICATION_REQUISE, version inchangee", pc.status === 422 && pc.body.code === "JUSTIFICATION_REQUISE" && (await sql<{ version: number }>(`SELECT version FROM configuration_collecte`))[0].version === 2, pc.body);
  const effacer = await refuseParLaBase(`DELETE FROM configuration_collecte`);
  const reecrire = await refuseParLaBase(`UPDATE configuration_collecte_historique SET justification = 'efface'`);
  verifier("P6 la BASE refuse de supprimer les parametres et de reecrire leur historique (ajout seul)", effacer.refuse && reecrire.refuse, [effacer.message, reecrire.message]);
  const h2 = await get(T.admin, "/api/v2/parametres-collecte/historique");
  verifier("P7 l'historique est lisible par l'ADMIN, plus recent d'abord (2 puis 1)", h2.status === 200 && h2.body.historique?.map((l: { version: number }) => l.version).join(",") === "2,1", h2.body);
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
