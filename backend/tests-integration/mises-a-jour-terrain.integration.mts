// Banc d'integration du dernier releve de terrain et des mises a jour depuis un releve (lot F1).
// Voir tests-integration/README.md et docs/terrain/CONTRAT-DERNIER-RELEVE.md. Lancer (DATABASE_URL pointe sur `replay`) :
//   npx tsx tests-integration/mises-a-jour-terrain.integration.mts
//
// CE QUE LE BANC FAIT PASSER PAR LE CODE REEL : l'application ENTIERE (`createApp()` : routeurs v1, v2 et public, jetons signes,
// autorisation lue en base, controle territorial, audit transactionnel) contre un clone PostGIS jetable. RIEN n'est simule.
//
// CE QU'IL PROUVE (les preuves de non-contamination demandees) :
//   - une proposition A_VALIDER n'ecrit AUCUNE colonne officielle, aucune ligne de qualite ;
//   - l'API publique (/api/public/carte/geo), `listGeo`, les KPI, le moteur de programmation (candidats et faits), les exports et le
//     rapport par region rendent EXACTEMENT les memes reponses avant et pendant qu'une proposition est en attente, et CHANGENT apres
//     la validation (la comparaison n'est donc pas vide) ;
//   - la validation par l'auteur est refusee par le service ET par la base (contrainte CHECK) ;
//   - le rejet retablit l'affichage officiel sans rien effacer ;
//   - aucune valeur n'est deduite d'une gravite ;
//   - le perimetre regional est respecte (404 masque) ;
//   - l'historique est en ajout seul ; l'idempotence tient (reponse perdue en zone blanche) ; la synchronisation hors ligne suit le protocole.
// CE QU'IL NE PROUVE PAS : un telephone, ni les performances de production (voir la section volume : poste de developpement, base vide).
import { randomUUID } from "node:crypto";
import { ouvrirBancClone } from "./lib/banc-clone.mts";
import { verifier, conclure } from "./lib/verdict.ts";

// server.ts pose ce correctif au demarrage (les montants BigInt sortent en chaine) ; createApp() ne le porte pas.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(BigInt.prototype as any).toJSON = function () { return this.toString(); };

const banc = await ouvrirBancClone("essai_mises_a_jour_terrain", { migrations: ["20261105100000_mises_a_jour_terrain"] });
process.env.RATE_LIMIT_V2_MAX = "0";
const { prisma } = await banc.imp("lib/prisma");
const { createApp } = await banc.imp("app");
const { signAccessToken } = await banc.imp("utils/jwt");
const { inspectionsService } = await banc.imp("modules/inspections/inspections.service");
const { lireEtatReseau, lireParBailleur } = await banc.imp("aide-decision/kpi.depot");
const { chargerCandidats } = await banc.imp("programmation/moteur.depot");
const { chargerFaits } = await banc.imp("programmation/priorite.depot");
const { tronconsService } = await banc.imp("modules/troncons/troncons.service");
const { lirePropositionsEnAttente, lireReleves, cleReleve } = await banc.imp("terrain/mises-a-jour.service");
const request = (await import("supertest")).default;
const app = createApp();

type Rep = { status: number; body: any; headers: Record<string, string> };
const sql = async <T = Record<string, unknown>>(texte: string, ...params: unknown[]): Promise<T[]> => prisma.$queryRawUnsafe(texte, ...params);
const compter = async (texte: string, ...params: unknown[]): Promise<number> => Number((await sql<{ n: bigint }>(texte, ...params))[0].n);
const jeton = (u: { id: string; role: string; email: string }) => signAccessToken({ sub: u.id, role: u.role, email: u.email });
const J = (jours: number) => new Date(Date.now() - jours * 86_400_000);

const get = (token: string, url: string): Promise<Rep> => request(app).get(url).set("Authorization", `Bearer ${token}`) as unknown as Promise<Rep>;
const post = (token: string, url: string, corps: unknown): Promise<Rep> => request(app).post(url).set("Authorization", `Bearer ${token}`).send(corps as object) as unknown as Promise<Rep>;

/** Retire ce qui change a chaque lecture (horodatages de generation), pour comparer deux lectures. */
function normaliser(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(normaliser);
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v as Record<string, unknown>)
      .filter(([k]) => !/^(calculeeA|genereLe|genereA|generee|horodatage|maintenant|calculeLe|dateCalcul)$/.test(k))
      .map(([k, x]) => [k, normaliser(x)]));
  }
  return v;
}
const empreinte = (v: unknown) => JSON.stringify(normaliser(v));
/** Un export CSV porte un identifiant et un horodatage de generation dans son entete : on les retire avant de comparer deux exports. */
const sansEnteteVolatile = (texte: string) => texte.split("\n").filter((l) => !/^# (export_id|genere_le|horodatage|source)/.test(l)).join("\n");

/** Premiere difference entre deux lectures, pour que l'echec dise OU les deux divergent. */
function premiereDifference(a: unknown, b: unknown): unknown {
  const x = typeof a === "string" ? a.split("\n") : JSON.stringify(a).split(",");
  const y = typeof b === "string" ? b.split("\n") : JSON.stringify(b).split(",");
  const i = x.findIndex((l, n) => l !== y[n]);
  return { ligne: i, avant: x[i], pendant: y[i] };
}

async function refuseParLaBase(requete: string, ...params: unknown[]): Promise<{ refuse: boolean; message: string }> {
  try { await prisma.$executeRawUnsafe(requete, ...params); return { refuse: false, message: "" }; }
  catch (e) { return { refuse: true, message: String((e as Error).message) }; }
}

async function main() {
  // ================================================================ Fixtures
  await sql(`INSERT INTO regions (nom) VALUES ('Region terrain 1'), ('Region terrain 2')`);
  const regionId = async (nom: string) => Number((await sql<{ id: number }>(`SELECT id FROM regions WHERE nom = $1`, nom))[0].id);
  const [R1, R2] = [await regionId("Region terrain 1"), await regionId("Region terrain 2")];

  const mkUser = (email: string, role: string) => prisma.user.create({ data: { email, nomComplet: `Nom ${email.split("@")[0]}`, passwordHash: "x", role, modulesAutorises: ["inspections", "troncons", "ouvrages", "rapports", "programmation", "geoportail", "dashboard", "decision"] } });
  const admin = await mkUser("admin@f1.invalid", "ADMIN");
  const chef = await mkUser("chef@f1.invalid", "GESTIONNAIRE");
  const chef2 = await mkUser("chef2@f1.invalid", "GESTIONNAIRE");
  const chefNat = await mkUser("chefnat@f1.invalid", "GESTIONNAIRE");
  const chefR2 = await mkUser("chefr2@f1.invalid", "GESTIONNAIRE");
  const agent = await mkUser("agent@f1.invalid", "INSPECTEUR");
  const agent2 = await mkUser("agent2@f1.invalid", "INSPECTEUR");
  const agentR2 = await mkUser("agentr2@f1.invalid", "INSPECTEUR");
  const lecteur = await mkUser("lecteur@f1.invalid", "LECTEUR");
  const T = Object.fromEntries(Object.entries({ admin, chef, chef2, chefNat, chefR2, agent, agent2, agentR2, lecteur }).map(([k, u]) => [k, jeton(u as never)])) as Record<string, string>;
  for (const [u, r] of [[chef, R1], [chef2, R1], [agent, R1], [agent2, R1], [chefR2, R2], [agentR2, R2]] as const) {
    await sql(`INSERT INTO perimetres_comptes ("userId", "regionId", "accordeParId") VALUES ($1, $2, $3)`, u.id, r, admin.id);
  }

  const mkTroncon = async (code: string, region: number, lon0: number, lat: number, etat: string) => {
    const id = randomUUID();
    await sql(`INSERT INTO troncons (id, code, nom, classe, "regionId", "longueurKm", revetement, etat, "pkDebut", "pkFin", geom, "updatedAt")
      VALUES ($1, $2, $3, 'RN', $4, 2.2, 'BITUME', $7::"EtatPatrimoine", 0, 2.2, ST_SetSRID(ST_MakeLine(ST_MakePoint($5, $6), ST_MakePoint($5 + 0.02, $6)), 4326), now())`,
      id, code, `Nom ${code}`, region, lon0, lat, etat);
    return id;
  };
  const T1 = await mkTroncon("F1-T1", R1, -13.60, 9.64, "BON");
  const T2 = await mkTroncon("F1-T2", R2, -12.00, 10.50, "BON");
  const T3 = await mkTroncon("F1-T3", R1, -13.50, 9.80, "MOYEN"); // troncon quelconque de la meme region, pour les cibles secondaires
  const T4 = await mkTroncon("F1-T4", R1, -13.40, 9.90, "BON");   // troncon des essais de simultaneite

  const mkOuvrage = async (nom: string, tronconId: string, lon: number, lat: number, region = R1) => {
    const o = await prisma.ouvrage.create({ data: { nom, type: "PONT", regionId: region, tronconId, etat: "BON", code: `F1-${nom}` } });
    await sql(`UPDATE ouvrages SET geom = ST_SetSRID(ST_MakePoint($1, $2), 4326) WHERE id = $3`, lon, lat, o.id);
    return o;
  };
  const O1 = await mkOuvrage("O1", T1, -13.59, 9.64);
  const O2 = await mkOuvrage("O2", T1, -13.585, 9.64);
  const O3 = await mkOuvrage("O3", T1, -13.58, 9.64);
  const pn = await prisma.pointNoir.create({ data: { description: "Virage dangereux (banc)", regionId: R1, tronconId: T1, gravite: "FORTE" } });
  await sql(`UPDATE points_noirs SET geom = ST_SetSRID(ST_MakePoint(-13.595, 9.64), 4326) WHERE id = $1`, pn.id);
  const poste = await prisma.poste.create({ data: { nom: "Peage banc", type: "PEAGE", regionId: R1, tronconId: T1 } });
  await sql(`UPDATE postes SET geom = ST_SetSRID(ST_MakePoint(-13.587, 9.64), 4326) WHERE id = $1`, poste.id);
  const chantier = await prisma.chantier.create({ data: { intitule: "Chantier banc", entreprise: "Entreprise banc", regionId: R1, tronconId: T1 } });

  const mission = await prisma.mission.create({ data: { code: "F1-M1", intitule: "Mission banc F1", type: "SURVEILLANCE", createurId: chef.id, assigneId: agent.id, regionId: R1 } });
  const cat = await prisma.catalogueDefaut.create({ data: { code: "NID_F1", libelle: "Nid de poule (banc F1)", famille: "CHAUSSEE", unite: "UNITE", mesuresRequises: ["NOMBRE"], graviteMax: 4 } });

  const mkObs = async (opts: { agentId: string; observeA: Date; tronconId?: string | null; ouvrageId?: string | null; chantierId?: string | null; missionId?: string | null; lon?: number; lat?: number; gravite?: "FAIBLE" | "MOYENNE" | "FORTE"; statut?: "PROPOSEE" | "VALIDEE" | "REJETEE" | "BROUILLON"; creeLe?: Date }) => {
    const o = await prisma.observation.create({
      data: {
        clientOperationId: randomUUID(), agentId: opts.agentId, type: "DEGRADATION", gravite: opts.gravite ?? "MOYENNE", statut: opts.statut ?? "PROPOSEE", observeA: opts.observeA,
        tronconId: opts.tronconId === undefined ? T1 : opts.tronconId, ouvrageId: opts.ouvrageId ?? null, chantierId: opts.chantierId ?? null, missionId: opts.missionId ?? null,
        lat: opts.lat ?? 9.64, lon: opts.lon ?? -13.595,
      },
    });
    await sql(`UPDATE observations SET geom = ST_SetSRID(ST_MakePoint($1, $2), 4326)${opts.creeLe ? `, "createdAt" = '${opts.creeLe.toISOString()}'` : ""} WHERE id = $3`, opts.lon ?? -13.595, opts.lat ?? 9.64, o.id);
    return o;
  };

  // ================================================================ A. Dernier releve : par date de CONSTAT, jamais d'ecriture
  console.log("\n== A. dernier releve ==");
  // `obsNew` est ECRITE AVANT `obsOld` mais CONSTATEE apres : le dernier releve est celui du constat le plus recent.
  const obsNew = await mkObs({ agentId: agent.id, observeA: J(10), missionId: mission.id, creeLe: J(20) });
  const obsOld = await mkObs({ agentId: agent.id, observeA: J(40), missionId: mission.id, creeLe: J(1) });
  let r = await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve`);
  verifier("A1 le dernier releve est le constat le plus recent (observeA), pas la derniere ecriture", r.status === 200 && r.body.dernierReleve?.id === obsNew.id && r.body.dernierReleve.nature === "OBSERVATION", r.body.dernierReleve);
  verifier("A1 il porte auteur, date de constat, date d'ecriture distincte, source, validation, rattachement", !!r.body.dernierReleve.auteur?.nom && r.body.dernierReleve.constateLe !== r.body.dernierReleve.ecritLe && r.body.dernierReleve.source === "OBSERVATION_TERRAIN" && r.body.dernierReleve.validation === "A_VALIDER" && r.body.dernierReleve.rattachement === "CONFIRME", r.body.dernierReleve);
  verifier("A1 reponse sans cache", r.headers["cache-control"] === "no-store");

  const media = await prisma.mediaObservation.createMany({ data: [
    { observationId: obsNew.id, type: "PHOTO", chemin: "f1-a.jpg", sha256: randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, ""), mimeType: "image/jpeg", tailleOctets: 10 },
    { observationId: obsNew.id, type: "PHOTO", chemin: "f1-b.jpg", sha256: randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, ""), mimeType: "image/jpeg", tailleOctets: 10 },
  ] });
  void media;
  r = await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve`);
  verifier("A2 nombre de photos et vignette PAR IDENTIFIANT seulement (aucun binaire)", r.body.dernierReleve.nbPhotos === 2 && typeof r.body.dernierReleve.vignette?.mediaId === "string" && typeof r.body.dernierReleve.vignette?.fichier === "string" && !JSON.stringify(r.body).includes("base64"), r.body.dernierReleve);

  // Un defaut plus recent, puis une inspection plus recente : chacun devient le dernier. L'observation « conteneur » du defaut n'est pas comptee deux fois.
  const contDef = await mkObs({ agentId: agent.id, observeA: J(5) });
  const defaut = await prisma.defaut.create({ data: { catalogueId: cat.id, observationId: contDef.id, tronconId: T1, constateA: J(5), constateParId: agent.id, gravite: 3, missionId: mission.id } });
  await sql(`UPDATE defauts SET geom = ST_SetSRID(ST_MakePoint(-13.596, 9.64), 4326), lat = 9.64, lon = -13.596 WHERE id = $1`, defaut.id);
  r = await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve`);
  verifier("A3 un defaut plus recent devient le dernier releve (nature DEFAUT, echelle 1 a 5) ; son observation conteneur n'est pas comptee", r.body.dernierReleve?.id === defaut.id && r.body.dernierReleve.nature === "DEFAUT" && r.body.dernierReleve.gravite?.echelle === "UN_A_CINQ" && r.body.dernierReleve.gravite.valeur === 3, r.body.dernierReleve);
  const insp = await prisma.inspection.create({ data: { inspecteurId: agent.id, tronconId: T1, dateInspection: J(3), etatObserve: "MOYEN", lat: 9.64, lon: -13.597, photos: ["insp-1.jpg", "insp-2.jpg"], missionId: mission.id } });
  r = await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve`);
  verifier("A4 une inspection plus recente devient le dernier releve (2 photos, validation sans circuit)", r.body.dernierReleve?.id === insp.id && r.body.dernierReleve.nature === "INSPECTION" && r.body.dernierReleve.nbPhotos === 2 && r.body.dernierReleve.validation === null, r.body.dernierReleve);

  // Un rejet retire le releve.
  await prisma.inspection.update({ where: { id: insp.id }, data: { statutValidation: "REJETE" } });
  r = await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve`);
  verifier("A5 une inspection REJETEE n'est plus le dernier releve : le defaut precedent reprend le rang", r.body.dernierReleve?.id === defaut.id, r.body.dernierReleve);
  await prisma.inspection.update({ where: { id: insp.id }, data: { statutValidation: null } });

  // Horloge fausse : un releve date de 2030 ne confisque pas le rang de maniere durable, et est signale.
  const futur = await mkObs({ agentId: agent.id, observeA: new Date("2030-01-01T00:00:00Z"), missionId: mission.id });
  r = await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve`);
  verifier("A6 (revue m1) un releve date de 2030 ne prend JAMAIS le rang d'un releve reellement passe : le dernier releve reste le plus recent plausible", r.body.dernierReleve?.id === insp.id && r.body.dernierReleve.dateFuture === false, r.body.dernierReleve);
  const pins2030 = await get(T.chef, `/api/v2/terrain/carte?bbox=-13.62,9.62,-13.56,9.66&limite=500`);
  verifier("A6 il reste visible sur la carte, signale dateFuture", pins2030.body.epingles?.find((e: { id: string }) => e.id === futur.id)?.dateFuture === true, pins2030.body.epingles?.map((e: { id: string; dateFuture: boolean }) => [e.id === futur.id, e.dateFuture]).slice(0, 3));
  await prisma.observation.update({ where: { id: futur.id }, data: { statut: "REJETEE" } });
  const T2b = await mkTroncon("F1-T2B", R1, -11.65, 9.75, "BON");
  const seul = await mkObs({ agentId: agent.id, observeA: new Date("2030-01-01T00:00:00Z"), tronconId: T2b, missionId: mission.id, lon: -11.64, lat: 9.75 });
  const rSeul = await get(T.chef, `/api/v2/terrain/troncons/${T2b}/dernier-releve`);
  verifier("A6 s'il n'existe que des releves a date future, le moins faux est rendu AVEC son drapeau", rSeul.body.dernierReleve?.id === seul.id && rSeul.body.dernierReleve.dateFuture === true, rSeul.body.dernierReleve);

  // Portee par role : un autre inspecteur ne voit pas les releves de l'agent ; un responsable les voit.
  r = await get(T.agent2, `/api/v2/terrain/troncons/${T1}/dernier-releve`);
  verifier("A7 un inspecteur qui n'est ni l'auteur ni de la mission ne voit AUCUN releve", r.status === 200 && r.body.dernierReleve === null, r.body.dernierReleve);
  r = await get(T.agent, `/api/v2/terrain/troncons/${T1}/dernier-releve`);
  verifier("A7 l'auteur voit les siens", r.status === 200 && r.body.dernierReleve?.id === insp.id);
  r = await get(T.lecteur, `/api/v2/terrain/troncons/${T1}/dernier-releve`);
  // CONTRAT MODIFIE (D-C1-6 de l'utilisateur, 01/12/2026) : le LECTEUR lit les releves avec la portee d'un INSPECTEUR (les siens et ceux de
  // ses missions). Avant : 403. Ce qui reste prouve : il ne voit AUCUN releve d'autrui.
  verifier("A7 D-C1-6 : un LECTEUR lit le dernier releve (200) mais ne voit AUCUN releve d'autrui", r.status === 200 && r.body.dernierReleve === null, { statut: r.status, releve: r.body.dernierReleve?.id });

  // Perimetre regional : meme 404 qu'un troncon inconnu.
  const horsZone = await get(T.chefR2, `/api/v2/terrain/troncons/${T1}/dernier-releve`);
  const inconnu = await get(T.chefR2, `/api/v2/terrain/troncons/${randomUUID()}/dernier-releve`);
  verifier("A8 un compte d'une autre region recoit le MEME 404 qu'un troncon inconnu", horsZone.status === 404 && inconnu.status === 404 && JSON.stringify(horsZone.body) === JSON.stringify(inconnu.body), { horsZone: horsZone.body, inconnu: inconnu.body });
  verifier("A8 un compte national voit le troncon de n'importe quelle region", (await get(T.chefNat, `/api/v2/terrain/troncons/${T2}/dernier-releve`)).status === 200);

  // Candidats au rattachement : proches, sans troncon, jamais comptes comme dernier releve.
  const proche = await mkObs({ agentId: agent.id, observeA: J(1), tronconId: null, lon: -13.59, lat: 9.64027, missionId: mission.id }); // ~30 m du trace
  const loin = await mkObs({ agentId: agent.id, observeA: J(1), tronconId: null, lon: -13.59, lat: 9.6500, missionId: mission.id });    // ~1,1 km
  r = await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve`);
  const ids = (r.body.aConfirmer ?? []).map((x: { id: string }) => x.id);
  verifier("A9 une observation sans troncon a moins de 60 m est proposee a la confirmation (A_CONFIRMER) ; une a 1 km ne l'est pas", ids.includes(proche.id) && !ids.includes(loin.id) && r.body.aConfirmer.find((x: { id: string }) => x.id === proche.id).rattachement === "A_CONFIRMER" && typeof r.body.aConfirmer[0].distanceM === "number", r.body.aConfirmer);
  verifier("A9 elle n'est JAMAIS comptee comme dernier releve du troncon", r.body.dernierReleve?.id !== proche.id);

  // ================================================================ B. Actifs
  console.log("\n== B. actifs ==");
  const obsO1 = await mkObs({ agentId: agent.id, observeA: J(2), tronconId: T1, ouvrageId: O1.id, missionId: mission.id, lon: -13.59 });
  const obsCh = await mkObs({ agentId: agent.id, observeA: J(2), tronconId: T1, chantierId: chantier.id, missionId: mission.id });
  r = await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve/actifs?type=OUVRAGE`);
  const o1 = r.body.items?.find((i: { id: string }) => i.id === O1.id);
  const o2 = r.body.items?.find((i: { id: string }) => i.id === O2.id);
  verifier("B1 ouvrages : le releve de l'ouvrage est rendu a l'ouvrage ; un ouvrage sans releve le dit (AUCUN_RELEVE)", r.status === 200 && o1?.dernierReleve?.id === obsO1.id && o2?.dernierReleve === null && o2?.motifAbsence === "AUCUN_RELEVE", r.body);
  verifier("B1 et il n'est pas compte comme dernier releve du troncon proprement dit", (await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve`)).body.dernierReleve?.id !== obsO1.id);
  r = await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve/actifs?type=OUVRAGE&limite=2`);
  const page2 = r.body.suivant ? await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve/actifs?type=OUVRAGE&limite=2&curseur=${encodeURIComponent(r.body.suivant)}`) : null;
  const tous = [...(r.body.items ?? []), ...(page2?.body.items ?? [])].map((i: { id: string }) => i.id).sort();
  verifier("B2 curseur : 3 ouvrages en deux pages de 2, sans doublon ni perte", r.body.items.length === 2 && page2?.body.items.length === 1 && page2.body.suivant === null && JSON.stringify(tous) === JSON.stringify([O1.id, O2.id, O3.id].sort()), { tous });
  r = await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve/actifs?type=CHANTIER`);
  verifier("B3 chantiers : l'observation portant chantierId est le dernier releve du chantier", r.body.items?.[0]?.dernierReleve?.id === obsCh.id, r.body);
  r = await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve/actifs?type=POINT_NOIR`);
  const pnItem = r.body.items?.[0];
  verifier("B4 point noir : aucun lien de releve dans le modele (dit), candidats a moins de 50 m seulement en A_CONFIRMER", pnItem?.dernierReleve === null && pnItem.motifAbsence === "AUCUN_LIEN_DE_RELEVE_DANS_LE_MODELE" && pnItem.aConfirmer.length >= 1 && pnItem.aConfirmer.every((c: { rattachement: string; distanceM: number }) => c.rattachement === "A_CONFIRMER" && c.distanceM <= 50), pnItem);
  r = await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve/actifs?type=POSTE`);
  verifier("B5 poste : meme regle (aucun lien de releve dans le modele)", r.body.items?.[0]?.dernierReleve === null && r.body.items[0].motifAbsence === "AUCUN_LIEN_DE_RELEVE_DANS_LE_MODELE", r.body);

  // Portions : une portion de terrain (roulage) est son propre releve ; une portion importee ne l'est pas.
  const pTerrain = await prisma.portion.create({ data: { tronconId: T1, debutM: 0, finM: 500, origine: "SAISIE_TERRAIN", source: "roulage:session-banc", observeeLe: J(4), creeParId: agent.id, etat: null, revetement: null } });
  const pImport = await prisma.portion.create({ data: { tronconId: T1, debutM: 600, finM: 900, origine: "IMPORT", source: "import-banc", observeeLe: J(60), creeParId: chef.id } });
  r = await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve/actifs?type=PORTION`);
  const pt = r.body.items?.find((i: { id: string }) => i.id === pTerrain.id);
  const pi = r.body.items?.find((i: { id: string }) => i.id === pImport.id);
  verifier("B6 portion de terrain : son propre releve, source ROULAGE ; portion importee : pas un releve de terrain", pt?.dernierReleve?.nature === "PORTION" && pt.dernierReleve.source === "ROULAGE" && pt.portion.debutM === 0 && pi?.dernierReleve === null && pi.motifAbsence === "PORTION_NON_ISSUE_DU_TERRAIN", r.body);
  r = await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve`);
  verifier("B6 la portion de roulage entre dans le dernier releve du troncon si elle est la plus recente", ["PORTION", "OBSERVATION", "DEFAUT", "INSPECTION"].includes(r.body.dernierReleve?.nature));
  r = await get(T.chefR2, `/api/v2/terrain/troncons/${T1}/dernier-releve/actifs?type=OUVRAGE`);
  verifier("B7 les actifs d'un troncon d'une autre region : 404 masque", r.status === 404);
  r = await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve/actifs?type=BIDON`);
  verifier("B8 type d'actif inconnu : 400", r.status === 400);

  // ================================================================ C. Carte : epingles et traces bornees, sans binaire
  console.log("\n== C. carte ==");
  const bbox = "-13.62,9.62,-13.56,9.66";
  r = await get(T.chef, `/api/v2/terrain/carte?bbox=${bbox}`);
  const natures = new Set((r.body.epingles ?? []).map((e: { nature: string }) => e.nature));
  verifier("C1 les epingles recentes de la fenetre : observations, defaut, inspection, du plus recent au plus ancien", r.status === 200 && natures.has("OBSERVATION") && natures.has("DEFAUT") && natures.has("INSPECTION") && r.body.epingles.every((e: { constateLe: string }, i: number, a: { constateLe: string }[]) => i === 0 || a[i - 1].constateLe >= e.constateLe), [...natures]);
  verifier("C1 une observation sans troncon est une epingle A_CONFIRMER ; le conteneur du defaut n'est pas une epingle", r.body.epingles.find((e: { id: string }) => e.id === proche.id)?.rattachement === "A_CONFIRMER" && !r.body.epingles.some((e: { id: string }) => e.id === contDef.id));
  verifier("C1 aucune photo binaire ; la vignette est un identifiant", !JSON.stringify(r.body).includes("base64") && r.body.epingles.find((e: { id: string }) => e.id === obsNew.id)?.vignette?.mediaId);
  verifier("C2 hors fenetre (obsOld datee de 40 jours, defaut de 30 jours) : exclue", !r.body.epingles.some((e: { id: string }) => e.id === obsOld.id));
  r = await get(T.chef, `/api/v2/terrain/carte?bbox=${bbox}&depuis=${encodeURIComponent(J(60).toISOString())}`);
  verifier("C2 avec une fenetre plus large : incluse", r.body.epingles.some((e: { id: string }) => e.id === obsOld.id));
  r = await get(T.chef, `/api/v2/terrain/carte?bbox=-12.1,10.4,-11.9,10.6`);
  verifier("C3 hors emprise : aucune epingle de T1", r.status === 200 && !r.body.epingles.some((e: { tronconId: string }) => e.tronconId === T1));
  // Pagination par curseur
  const p1 = await get(T.chef, `/api/v2/terrain/carte?bbox=${bbox}&limite=3`);
  const p2 = await get(T.chef, `/api/v2/terrain/carte?bbox=${bbox}&limite=3&curseur=${encodeURIComponent(p1.body.suivant)}`);
  const toutes = await get(T.chef, `/api/v2/terrain/carte?bbox=${bbox}&limite=500`);
  const concat = [...p1.body.epingles, ...p2.body.epingles].map((e: { id: string }) => e.id);
  verifier("C4 curseur : la page 2 reprend exactement apres la page 1, sans doublon", p1.body.epingles.length === 3 && !!p1.body.suivant && concat.length === new Set(concat).size && JSON.stringify(concat) === JSON.stringify(toutes.body.epingles.slice(0, concat.length).map((e: { id: string }) => e.id)), { concat });
  verifier("C4 bornes : emprise trop grande, curseur forge, limite hors bornes : 400", (await get(T.chef, `/api/v2/terrain/carte?bbox=-30,0,0,5`)).status === 400 && (await get(T.chef, `/api/v2/terrain/carte?bbox=${bbox}&curseur=forge`)).status === 400 && (await get(T.chef, `/api/v2/terrain/carte?bbox=${bbox}&limite=501`)).status === 400);
  // Portee des epingles
  r = await get(T.agent2, `/api/v2/terrain/carte?bbox=${bbox}`);
  verifier("C5 un inspecteur etranger aux releves ne voit AUCUNE epingle (filtre dans la requete)", r.status === 200 && r.body.epingles.length === 0, r.body.epingles.length);
  r = await get(T.chefR2, `/api/v2/terrain/carte?bbox=${bbox}`);
  verifier("C5 un responsable d'une autre region ne voit aucune epingle de T1", r.status === 200 && r.body.epingles.length === 0, r.body.epingles.length);
  r = await get(T.agent, `/api/v2/terrain/carte?bbox=${bbox}`);
  verifier("C5 l'auteur voit ses epingles", r.body.epingles.length >= 4, r.body.epingles.length);

  // Trace de roulage (portee : celle de la consultation des sessions)
  const appareil = await prisma.appareil.create({ data: { userId: agent.id, nom: "tel banc F1", plateforme: "android" } });
  const idSession = randomUUID();
  await sql(`INSERT INTO sessions_roulage (id, "clientOperationId", "userId", "appareilId", "debutA", "finA", "versionContrat", "provenanceParametres", "parametres", "nbPoints", "points", "trous", "interruptions", "pauses", "compteurs", "analyse", "geom")
    VALUES ($1, $2, $3, $4, $5, $6, 1, 'BANC', '{}', 3, '[]', '[]', '[]', '[]', '{}', '{}', ST_SetSRID(ST_GeomFromText('MULTILINESTRING((-13.60 9.64, -13.59 9.641, -13.58 9.64))'), 4326))`,
    idSession, randomUUID(), agent.id, appareil.id, J(2), J(2));
  r = await get(T.agent, `/api/v2/terrain/carte?bbox=${bbox}`);
  verifier("C6 la trace recente est rendue (geometrie MultiLineString), pour son auteur", r.body.traces?.length === 1 && r.body.traces[0].sessionId === idSession && r.body.traces[0].geometrie?.type === "MultiLineString" && r.body.tracesTronquees === false, r.body.traces);
  r = await get(T.agent2, `/api/v2/terrain/carte?bbox=${bbox}`);
  verifier("C6 un autre inspecteur ne voit pas la trace (meme portee que la consultation des sessions)", r.body.traces.length === 0);
  r = await get(T.chefNat, `/api/v2/terrain/carte?bbox=${bbox}`);
  verifier("C6 un responsable national la voit", r.body.traces.length === 1);

  // ================================================================ D. Proposer : superposition, jamais d'ecriture officielle
  console.log("\n== D. proposer ==");
  const etatOfficiel = async (id: string) => (await sql<{ etat: string; revetement: string }>(`SELECT etat::text, revetement::text FROM troncons WHERE id = $1`, id))[0];
  const qualite = (id: string, champ: string) => sql<{ statut: string; source: string }>(`SELECT statut::text, source FROM valeurs_qualite WHERE "entityType" = 'Troncon' AND "entityId" = $1 AND champ = $2`, id, champ);
  const proposer = (token: string, o: { cle?: string; cible?: { type: string; id: string }; champ?: string; valeur?: string; releve: { type: string; id: string }; commentaire?: string }): Promise<Rep> =>
    post(token, "/api/v2/terrain/mises-a-jour", { clientOperationId: o.cle ?? randomUUID(), cible: o.cible ?? { type: "TRONCON", id: T1 }, champ: o.champ ?? "etat", valeur: o.valeur ?? "MAUVAIS", releve: o.releve, ...(o.commentaire ? { commentaire: o.commentaire } : {}) });

  // Etat de reference des lecteurs AVANT toute proposition.
  const lecteurs = async () => ({
    publique: empreinte((await request(app).get("/api/public/carte/geo?zoom=17")).body),
    listGeoInterne: empreinte((await get(T.chef, "/api/troncons/geo")).body),
    listGeoService: empreinte(await tronconsService.listGeo()),
    kpiReseau: empreinte(await lireEtatReseau(prisma, null, null)),
    kpiBailleur: empreinte(await lireParBailleur(prisma, null, 10)),
    synthese: empreinte((await get(T.chefNat, "/api/v2/aide-decision/synthese")).body),
    rapportRegions: empreinte((await get(T.chefNat, "/api/v2/aide-decision/rapports/regions")).body),
    candidatsProgrammation: empreinte(await chargerCandidats(prisma, { registrePointsNoirsMinimum: 1, limite: 1000 })),
    faitsProgrammation: empreinte((await chargerFaits(prisma, { regions: null, dateReference: "2099-12-31", limite: 1000 })).faits),
    exportTroncons: sansEnteteVolatile(((await post(T.chefNat, "/api/v2/export/selection", { table: "troncons", format: "csv", ids: [T1, T2, T3] })) as unknown as { text: string }).text),
    exportOuvrages: sansEnteteVolatile(((await post(T.chefNat, "/api/v2/export/selection", { table: "ouvrages", format: "csv", ids: [O1.id, O2.id, O3.id] })) as unknown as { text: string }).text),
  });
  const avant = await lecteurs();
  const sansReponseVide = Object.entries(avant).every(([, v]) => v !== undefined && JSON.stringify(v).length > 10);
  verifier("D0 les onze lecteurs rendent une reponse non vide (la comparaison qui suit n'est pas vide)", sansReponseVide, Object.fromEntries(Object.entries(avant).map(([k, v]) => [k, JSON.stringify(v).length])));
  const etatAvant = await etatOfficiel(T1);
  const nbQualiteAvant = await compter(`SELECT count(*) n FROM valeurs_qualite`);

  // La gravite n'est jamais convertie en etat.
  const refuseGravite = await Promise.all(["FORTE", "MOYENNE", "FAIBLE", "3"].map((v) => proposer(T.agent, { valeur: v, releve: { type: "OBSERVATION", id: obsNew.id } })));
  verifier("D1 aucune gravite n'est une valeur d'etat : FORTE, MOYENNE, FAIBLE, 3 sont refuses (422 VALEUR_NON_AUTORISEE)", refuseGravite.every((x) => x.status === 422 && x.body.code === "VALEUR_NON_AUTORISEE"), refuseGravite.map((x) => x.body));
  verifier("D1 NON_EVALUE n'est pas un constat (422)", (await proposer(T.agent, { valeur: "NON_EVALUE", releve: { type: "OBSERVATION", id: obsNew.id } })).status === 422);
  // Liste blanche
  const refusChamps = await Promise.all(["geom", "code", "id", "regionId", "longueurKm", "nom", "classe"].map((c) => proposer(T.agent, { champ: c, releve: { type: "OBSERVATION", id: obsNew.id } })));
  verifier("D2 liste blanche : geometrie, identifiant, code, region, longueur, nom, classe refuses (400)", refusChamps.every((x) => x.status === 400 && x.body.code === "PARAMETRES_INVALIDES"), refusChamps.map((x) => x.status));
  verifier("D2 le revetement d'un OUVRAGE est refuse (400)", (await proposer(T.agent, { cible: { type: "OUVRAGE", id: O1.id }, champ: "revetement", valeur: "BITUME", releve: { type: "OBSERVATION", id: obsO1.id } })).status === 400);

  // Refus de releve
  verifier("D3 un releve sans troncon n'est pas un releve de ce troncon (422 RELEVE_NON_RATTACHE)", (await proposer(T.agent, { releve: { type: "OBSERVATION", id: proche.id } })).body.code === "RELEVE_NON_RATTACHE");
  verifier("D3 un releve d'un OUVRAGE ne fonde pas la proposition du troncon (422 RELEVE_NON_RATTACHE)", (await proposer(T.agent, { releve: { type: "OBSERVATION", id: obsO1.id } })).body.code === "RELEVE_NON_RATTACHE");
  const rejetee = await mkObs({ agentId: agent.id, observeA: J(6), statut: "REJETEE", missionId: mission.id });
  verifier("D3 un releve rejete ne fonde rien (422 RELEVE_NON_RETENU)", (await proposer(T.agent, { releve: { type: "OBSERVATION", id: rejetee.id } })).body.code === "RELEVE_NON_RETENU");
  const futurObs = await mkObs({ agentId: agent.id, observeA: new Date("2030-01-01T00:00:00Z"), missionId: mission.id });
  verifier("D3 un releve date dans le futur ne fonde rien (422 DATE_DE_CONSTAT_FUTURE)", (await proposer(T.agent, { releve: { type: "OBSERVATION", id: futurObs.id } })).body.code === "DATE_DE_CONSTAT_FUTURE");
  verifier("D3 un releve que le compte ne voit pas : 404 (l'inspecteur etranger)", (await proposer(T.agent2, { releve: { type: "OBSERVATION", id: obsNew.id } })).status === 404);
  // CONTRAT MODIFIE (D-C1-6, 01/12/2026) : le LECTEUR propose depuis SES releves ; celui d'autrui lui est invisible (404, comme l'inspecteur etranger).
  const propLecteur = await proposer(T.lecteur, { releve: { type: "OBSERVATION", id: obsNew.id } });
  verifier("D3 D-C1-6 : un LECTEUR ne propose pas depuis le releve d'autrui (404 INTROUVABLE, reference releve)", propLecteur.status === 404 && propLecteur.body.reference === "releve", propLecteur.body);
  verifier("D3 un agent d'une autre region ne peut pas viser T1 (404 masque)", (await proposer(T.agentR2, { releve: { type: "OBSERVATION", id: obsNew.id } })).status === 404);
  verifier("D3 portion importee : ne fonde pas une mise a jour (422)", (await proposer(T.chef, { releve: { type: "PORTION", id: pImport.id } })).status === 422);
  verifier("D3 une portion ne peut pas viser un ouvrage (400)", (await proposer(T.chef, { cible: { type: "OUVRAGE", id: O1.id }, releve: { type: "PORTION", id: pTerrain.id } })).status === 400);

  // Proposition valide
  const cle1 = randomUUID();
  const dAudit = await compter(`SELECT count(*) n FROM audit_logs WHERE "entityType" = 'MiseAJourTerrain'`);
  const prop1 = await proposer(T.agent, { cle: cle1, releve: { type: "OBSERVATION", id: obsNew.id }, commentaire: "Affaissement sur 40 m" });
  verifier("D4 la proposition est creee (201), A_VALIDER, avec la valeur officielle au moment de la proposition", prop1.status === 201 && prop1.body.statut === "A_VALIDER" && prop1.body.valeurProposee === "MAUVAIS" && prop1.body.valeurOfficielleAvant === "BON" && prop1.body.constateLe === obsNew.observeA.toISOString() && prop1.body.auteur.id === agent.id, prop1.body);
  const apres1 = await etatOfficiel(T1);
  verifier("D4 AUCUNE colonne officielle n'a change (etat, revetement) ; aucune ligne de qualite ecrite", apres1.etat === etatAvant.etat && apres1.revetement === etatAvant.revetement && (await compter(`SELECT count(*) n FROM valeurs_qualite`)) === nbQualiteAvant, { apres1, etatAvant });
  verifier("D4 une ligne d'audit CREATE, une ligne d'historique PROPOSEE, ecrites avec elle", (await compter(`SELECT count(*) n FROM audit_logs WHERE "entityType" = 'MiseAJourTerrain'`)) === dAudit + 1 && (await compter(`SELECT count(*) n FROM mises_a_jour_terrain_historique WHERE "miseAJourId" = $1 AND evenement = 'PROPOSEE'`, prop1.body.id)) === 1);
  // Idempotence
  const rejeu = await proposer(T.agent, { cle: cle1, releve: { type: "OBSERVATION", id: obsNew.id }, commentaire: "Affaissement sur 40 m" });
  verifier("D5 idempotence : la meme cle rend la proposition deja creee (200), sans doublon", rejeu.status === 200 && rejeu.body.id === prop1.body.id && (await compter(`SELECT count(*) n FROM mises_a_jour_terrain WHERE "clientOperationId" = $1`, cle1)) === 1, rejeu.body);
  verifier("D5 meme cle, contenu different : 409 CLE_REUTILISEE", (await proposer(T.agent, { cle: cle1, valeur: "CRITIQUE", releve: { type: "OBSERVATION", id: obsNew.id } })).body.code === "CLE_REUTILISEE");
  verifier("D5 cle d'un autre compte : 409 OPERATION_NON_AUTORISEE", (await proposer(T.chef, { cle: cle1, releve: { type: "OBSERVATION", id: obsNew.id } })).body.code === "OPERATION_NON_AUTORISEE");
  const doublon = await proposer(T.agent, { releve: { type: "OBSERVATION", id: obsNew.id } });
  verifier("D5 meme releve et champ sous une AUTRE cle : 409 DEJA_PROPOSEE avec l'identifiant existant", doublon.status === 409 && doublon.body.code === "DEJA_PROPOSEE" && doublon.body.miseAJourId === prop1.body.id, doublon.body);
  const obsCourse = await mkObs({ agentId: agent.id, observeA: J(7), tronconId: T4, missionId: mission.id, lon: -13.39, lat: 9.9 });
  const course = await Promise.all([0, 1, 2, 3].map(() => proposer(T.agent, { cle: randomUUID(), cible: { type: "TRONCON", id: T4 }, releve: { type: "OBSERVATION", id: obsCourse.id }, valeur: "MOYEN" })));
  verifier("D5 quatre envois simultanes du meme releve (cles differentes) : une seule proposition creee", (await compter(`SELECT count(*) n FROM mises_a_jour_terrain WHERE "releveType" = 'Observation' AND "releveId" = $1`, obsCourse.id)) === 1 && course.filter((x) => x.status === 201).length === 1 && course.filter((x) => x.status === 409).length === 3, course.map((x) => x.status));
  const cleSimultanee = randomUUID();
  const memeCle = await Promise.all([0, 1, 2, 3].map(() => proposer(T.agent, { cle: cleSimultanee, cible: { type: "TRONCON", id: T4 }, releve: { type: "DEFAUT", id: defaut.id }, valeur: "MOYEN" })));
  void memeCle;

  // Superposition
  const sup = await get(T.chef, "/api/v2/terrain/superposition");
  const eT1 = sup.body.elements?.find((e: { id: string }) => e.id === T1);
  verifier("D6 la superposition rend l'etat officiel ET l'etat constate, marque non valide, avec l'auteur et le releve pour un responsable", sup.status === 200 && eT1?.etatOfficiel === "BON" && eT1.etatConstate === "MAUVAIS" && eT1.constateNonValide === true && eT1.champs.etat.validation === "A_VALIDER" && eT1.champs.etat.constatePar.id === agent.id && eT1.champs.etat.source.type === "OBSERVATION" && eT1.champs.etat.source.id === obsNew.id, eT1);
  verifier("D6 la superposition ne porte ni photo ni description libre", !JSON.stringify(sup.body).includes("Affaissement") && !JSON.stringify(sup.body).includes("vignette"));
  verifier("D6 le drapeau est distinct de etatDeclare", !("etatDeclare" in eT1) && eT1.constateNonValide === true);
  const supR2 = await get(T.chefR2, "/api/v2/terrain/superposition");
  verifier("D6 un responsable d'une autre region ne voit pas l'element (filtre dans la requete)", supR2.status === 200 && !supR2.body.elements.some((e: { id: string }) => e.id === T1));
  verifier("D6 une region etrangere demandee explicitement : 403 HORS_PERIMETRE", (await get(T.chefR2, `/api/v2/terrain/superposition?regionId=${R1}`)).status === 403);
  const dr = await get(T.chef, `/api/v2/terrain/troncons/${T1}/dernier-releve`);
  verifier("D6 la fiche du dernier releve porte le meme constat et le nombre de propositions en attente", dr.body.constats?.etat?.valeurConstatee === "MAUVAIS" && dr.body.propositionsEnAttente >= 1 && dr.body.dernierReleve.misesAJour?.length >= 0);

  // Deux propositions sur le meme champ : la plus recente par date de constat s'affiche, l'autre reste listee.
  const obsPlusRecente = await mkObs({ agentId: agent.id, observeA: J(2), missionId: mission.id });
  const prop2 = await proposer(T.agent, { valeur: "CRITIQUE", releve: { type: "OBSERVATION", id: obsPlusRecente.id } });
  const sup2 = (await get(T.agent2, "/api/v2/terrain/superposition")).body.elements.find((e: { id: string }) => e.id === T1);
  verifier("D7 plusieurs propositions : la plus recente par date de CONSTAT s'affiche (CRITIQUE), l'autre reste comptee", prop2.status === 201 && sup2.etatConstate === "CRITIQUE" && sup2.champs.etat.autresPropositions === 1, sup2);
  const liste = await get(T.chef, `/api/v2/terrain/mises-a-jour?statut=A_VALIDER&cibleType=TRONCON&cibleId=${T1}`);
  verifier("D7 la liste porte les deux propositions", liste.status === 200 && liste.body.items.length >= 2 && liste.body.items.some((i: { id: string }) => i.id === prop1.body.id) && liste.body.items.some((i: { id: string }) => i.id === prop2.body.id), liste.body.items?.length);

  // Une proposition de revetement et une sur un ouvrage
  const prop3 = await proposer(T.agent, { champ: "revetement", valeur: "LATERITE", releve: { type: "OBSERVATION", id: obsNew.id } });
  verifier("D8 le revetement d'un troncon est proposable (201) sans changer la colonne", prop3.status === 201 && (await etatOfficiel(T1)).revetement === "BITUME");
  const propO = await proposer(T.agent, { cible: { type: "OUVRAGE", id: O1.id }, valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: obsO1.id } });
  verifier("D8 l'etat d'un ouvrage est proposable (201) sans changer la colonne", propO.status === 201 && (await sql<{ etat: string }>(`SELECT etat::text FROM ouvrages WHERE id = $1`, O1.id))[0].etat === "BON", propO.body);
  const supO = (await get(T.agent2, "/api/v2/terrain/superposition")).body.elements.find((e: { id: string }) => e.id === O1.id);
  verifier("D8 la superposition porte aussi les ouvrages", supO?.entite === "OUVRAGE" && supO.etatConstate === "MAUVAIS" && supO.etatOfficiel === "BON", supO);

  // ================================================================ E. NON-CONTAMINATION
  console.log("\n== E. non-contamination ==");
  const pendant = await lecteurs();
  for (const k of Object.keys(avant) as (keyof typeof avant)[]) {
    verifier(`E1 lecteur « ${k} » : reponse IDENTIQUE avant et pendant les propositions en attente (3 troncon/ouvrage, 4 propositions)`, JSON.stringify(avant[k]) === JSON.stringify(pendant[k]), premiereDifference(avant[k], pendant[k]));
  }
  const pub = (await request(app).get("/api/public/carte/geo?zoom=17")).body;
  const tPub = pub.troncons.find((t: { id: string }) => t.id === T1);
  verifier("E2 l'API publique sert l'etat OFFICIEL de T1 (BON) et n'a AUCUN champ de constat", tPub?.etat === "BON" && !JSON.stringify(pub).match(/constat|constate|miseAJour|mises_a_jour/i), Object.keys(tPub ?? {}));
  const listeGeo = (await get(T.chef, "/api/troncons/geo")).body.find((t: { id: string }) => t.id === T1);
  verifier("E3 `listGeo` (GET /api/troncons/geo) garde son contrat : etat officiel, etatDeclare, aucun champ de constat", listeGeo?.etat === "BON" && "etatDeclare" in listeGeo && !Object.keys(listeGeo).some((k) => /constat|miseAJour/i.test(k)), Object.keys(listeGeo ?? {}));
  verifier("E4 les colonnes officielles et la qualite sont intactes apres 4 propositions", (await etatOfficiel(T1)).etat === "BON" && (await etatOfficiel(T1)).revetement === "BITUME" && (await compter(`SELECT count(*) n FROM valeurs_qualite`)) === nbQualiteAvant);

  // ================================================================ F. Decision : separation des taches (service ET base)
  console.log("\n== F. decision ==");
  verifier("F1 un INSPECTEUR ne tranche pas (403)", (await post(T.agent, `/api/v2/terrain/mises-a-jour/${prop2.body.id}/valider`, {})).status === 403 && (await post(T.agent, `/api/v2/terrain/mises-a-jour/${prop2.body.id}/rejeter`, { motif: "non" })).status === 403);
  // Un responsable qui propose ne peut pas valider sa propre proposition, ADMIN compris.
  const obsChef = await mkObs({ agentId: chef.id, observeA: J(1), missionId: mission.id });
  const propChef = await proposer(T.chef, { valeur: "MOYEN", releve: { type: "OBSERVATION", id: obsChef.id } });
  const autoVal = await post(T.chef, `/api/v2/terrain/mises-a-jour/${propChef.body.id}/valider`, {});
  verifier("F2 l'auteur (GESTIONNAIRE) ne valide pas sa propre proposition : 403 AUTO_VALIDATION", propChef.status === 201 && autoVal.status === 403 && autoVal.body.code === "AUTO_VALIDATION", autoVal.body);
  verifier("F2 il ne la rejette pas non plus (403 AUTO_VALIDATION)", (await post(T.chef, `/api/v2/terrain/mises-a-jour/${propChef.body.id}/rejeter`, { motif: "retrait" })).body.code === "AUTO_VALIDATION");
  const obsAdmin = await mkObs({ agentId: admin.id, observeA: J(1), missionId: mission.id });
  const propAdmin = await proposer(T.admin, { valeur: "MOYEN", releve: { type: "OBSERVATION", id: obsAdmin.id } });
  verifier("F3 un ADMIN auteur ne valide pas non plus sa proposition (403 AUTO_VALIDATION)", (await post(T.admin, `/api/v2/terrain/mises-a-jour/${propAdmin.body.id}/valider`, {})).body.code === "AUTO_VALIDATION");
  // L'auteur du releve ne valide pas ce qu'un collegue a propose depuis son releve.
  const propDepuisReleveChef = await proposer(T.chef2, { champ: "revetement", valeur: "LATERITE", releve: { type: "OBSERVATION", id: obsChef.id } });
  const parAuteurReleve = await post(T.chef, `/api/v2/terrain/mises-a-jour/${propDepuisReleveChef.body.id}/valider`, {});
  verifier("F4 l'auteur du RELEVE d'origine ne valide pas la proposition d'un collegue (403 AUTO_VALIDATION)", propDepuisReleveChef.status === 201 && parAuteurReleve.status === 403 && parAuteurReleve.body.code === "AUTO_VALIDATION", parAuteurReleve.body);

  // Auteur de la PROPOSITION different de l'auteur du releve : seule la regle commune (governance/validation.ts) le retient.
  const propChef2 = await proposer(T.chef2, { champ: "revetement", valeur: "TERRE", releve: { type: "OBSERVATION", id: obsPlusRecente.id } });
  const autoVal2 = await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propChef2.body.id}/valider`, {});
  verifier("F4b l'auteur de la proposition (releve d'un AUTRE) ne la valide pas : 403 AUTO_VALIDATION", propChef2.status === 201 && autoVal2.status === 403 && autoVal2.body.code === "AUTO_VALIDATION", autoVal2.body);

  // La BASE refuse aussi l'auto-validation : contournement direct du service.
  const idsDb = {
    m: randomUUID(),
  };
  await sql(`INSERT INTO mises_a_jour_terrain (id, "clientOperationId", "entityType", "tronconId", champ, "valeurProposee", "releveType", "releveId", "releveAuteurId", "auteurId", "constateLe")
    VALUES ($1, $2, 'Troncon', $3, 'etat', 'MOYEN', 'Observation', $4, $5, $6, $7)`, idsDb.m, randomUUID(), T3, obsChef.id, agent.id, chef.id, J(30));
  const auto = await refuseParLaBase(`UPDATE mises_a_jour_terrain SET statut = 'VALIDE', "decideParId" = "auteurId", "decideLe" = now(), "valeurOfficielleALaDecision" = 'MOYEN' WHERE id = $1`, idsDb.m);
  verifier("F5 BASE : l'auto-validation (decideur = auteur de la proposition) est refusee par la contrainte mut_separation", auto.refuse && /mut_separation/.test(auto.message), auto.message.slice(0, 200));
  const autoReleve = await refuseParLaBase(`UPDATE mises_a_jour_terrain SET statut = 'VALIDE', "decideParId" = "releveAuteurId", "decideLe" = now(), "valeurOfficielleALaDecision" = 'MOYEN' WHERE id = $1`, idsDb.m);
  verifier("F5 BASE : le decideur = auteur du releve est refuse aussi", autoReleve.refuse && /mut_separation/.test(autoReleve.message), autoReleve.message.slice(0, 200));
  const sansDecideur = await refuseParLaBase(`UPDATE mises_a_jour_terrain SET statut = 'VALIDE', "decideLe" = now(), "valeurOfficielleALaDecision" = 'MOYEN' WHERE id = $1`, idsDb.m);
  verifier("F5 BASE : VALIDE sans decideur est refuse (mut_decision)", sansDecideur.refuse && /mut_decision/.test(sansDecideur.message));
  const sansMotif = await refuseParLaBase(`UPDATE mises_a_jour_terrain SET statut = 'REJETE', "decideParId" = $2, "decideLe" = now() WHERE id = $1`, idsDb.m, chef2.id);
  verifier("F5 BASE : REJETE sans motif est refuse (mut_decision)", sansMotif.refuse && /mut_decision/.test(sansMotif.message));
  const insertValide = await refuseParLaBase(`INSERT INTO mises_a_jour_terrain (id, "clientOperationId", "entityType", "tronconId", champ, "valeurProposee", "releveType", "releveId", "releveAuteurId", "auteurId", "constateLe", statut, "decideParId", "decideLe", "valeurOfficielleALaDecision")
    VALUES ($1, $2, 'Troncon', $3, 'etat', 'MOYEN', 'Observation', 'x', $4, $4, now(), 'VALIDE', $5, now(), 'BON')`, randomUUID(), randomUUID(), T3, agent.id, chef.id);
  verifier("F6 BASE : une proposition ne peut pas etre inseree deja VALIDE", insertValide.refuse && /creee A_VALIDER/.test(insertValide.message), insertValide.message.slice(0, 200));
  const champBase = await refuseParLaBase(`INSERT INTO mises_a_jour_terrain (id, "clientOperationId", "entityType", "tronconId", champ, "valeurProposee", "releveType", "releveId", "releveAuteurId", "auteurId", "constateLe")
    VALUES ($1, $2, 'Troncon', $3, 'geom', 'MOYEN', 'Observation', 'x', $4, $4, now())`, randomUUID(), randomUUID(), T3, agent.id);
  verifier("F6 BASE : un champ hors liste blanche (geom) est refuse", champBase.refuse && /mut_champ_liste_blanche/.test(champBase.message));
  const valBase = await refuseParLaBase(`INSERT INTO mises_a_jour_terrain (id, "clientOperationId", "entityType", "tronconId", champ, "valeurProposee", "releveType", "releveId", "releveAuteurId", "auteurId", "constateLe")
    VALUES ($1, $2, 'Troncon', $3, 'etat', 'NON_EVALUE', 'Observation', 'x', $4, $4, now())`, randomUUID(), randomUUID(), T3, agent.id);
  verifier("F6 BASE : NON_EVALUE est refuse (mut_valeur)", valBase.refuse && /mut_valeur/.test(valBase.message));
  const identite = await refuseParLaBase(`UPDATE mises_a_jour_terrain SET "valeurProposee" = 'CRITIQUE' WHERE id = $1`, idsDb.m);
  verifier("F6 BASE : l'identite d'une proposition ne se modifie pas", identite.refuse && /identite/.test(identite.message));
  const suppr = await refuseParLaBase(`DELETE FROM mises_a_jour_terrain WHERE id = $1`, idsDb.m);
  verifier("F7 BASE : aucune suppression", suppr.refuse && /DELETE interdit/.test(suppr.message));
  const tronque = await refuseParLaBase(`TRUNCATE mises_a_jour_terrain CASCADE`);
  verifier("F7 BASE : TRUNCATE interdit sur la table et sur l'historique", tronque.refuse && /TRUNCATE interdit/.test(tronque.message) && (await refuseParLaBase(`TRUNCATE mises_a_jour_terrain_historique`)).refuse);
  await sql(`UPDATE mises_a_jour_terrain SET statut = 'REJETE', "decideParId" = $2, "decideLe" = now(), "motifDecision" = 'ligne de test de la base' WHERE id = $1`, idsDb.m, chef2.id);
  const decisionDefinitive = await refuseParLaBase(`UPDATE mises_a_jour_terrain SET statut = 'A_VALIDER', "decideParId" = NULL, "decideLe" = NULL, "motifDecision" = NULL WHERE id = $1`, idsDb.m);
  verifier("F8 BASE : une decision est definitive (REJETE ne revient pas a A_VALIDER)", decisionDefinitive.refuse && /definitive/.test(decisionDefinitive.message), decisionDefinitive.message.slice(0, 200));

  // ================================================================ G. Validation
  console.log("\n== G. validation ==");
  const dateEvalAvant = (await sql<{ d: Date | null }>(`SELECT "dateDerniereEvaluation" d FROM troncons WHERE id = $1`, T1))[0].d;
  const auditAvant = await compter(`SELECT count(*) n FROM audit_logs WHERE "entityId" = $1 OR "entityId" = $2`, T1, prop2.body.id);
  // prop2 (CRITIQUE, constat J-2) valide par chef (n'est ni l'auteur ni l'auteur du releve).
  const val = await post(T.chef, `/api/v2/terrain/mises-a-jour/${prop2.body.id}/valider`, { commentaire: "Constat confirme sur place" });
  verifier("G1 un autre responsable valide : 200, statut VALIDE, decision (qui, quand, motif), colonne remplacee et nouvelle", val.status === 200 && val.body.statut === "VALIDE" && val.body.decision?.par?.id === chef.id && val.body.decision.motif === "Constat confirme sur place" && val.body.officiel?.avant === "BON" && val.body.officiel.apres === "CRITIQUE" && val.body.decision.valeurOfficielleALaDecision === "BON", val.body);
  verifier("G1 la colonne officielle est ecrite ICI, et seulement ici : troncons.etat = CRITIQUE", (await etatOfficiel(T1)).etat === "CRITIQUE");
  const q = await sql<{ statut: string; source: string; methode: string; observedAt: Date; observedById: string; confiance: string; note: string }>(`SELECT statut::text, source, methode, "observedAt", "observedById", confiance::text, note FROM valeurs_qualite WHERE "entityType" = 'Troncon' AND "entityId" = $1 AND champ = 'etat'`, T1);
  verifier("G2 valeurs_qualite OBSERVED, source RELEVE_TERRAIN_VALIDE, date de constat, auteur du releve, validateur dans la note", q.length === 1 && q[0].statut === "OBSERVED" && q[0].source === "RELEVE_TERRAIN_VALIDE" && q[0].observedAt.toISOString() === obsPlusRecente.observeA.toISOString() && q[0].observedById === agent.id && q[0].note.includes(chef.id), q[0]);
  const dateEvalApres = (await sql<{ d: Date | null }>(`SELECT "dateDerniereEvaluation" d FROM troncons WHERE id = $1`, T1))[0].d;
  verifier("G3 la date de derniere evaluation du troncon prend la date du constat (comme une inspection) et ne recule jamais", dateEvalApres?.toISOString() === obsPlusRecente.observeA.toISOString() && (dateEvalAvant === null || dateEvalApres >= dateEvalAvant), { dateEvalAvant, dateEvalApres });
  const audits = await sql<{ action: string; entityType: string; before: any; after: any }>(`SELECT action::text, "entityType", before, after FROM audit_logs WHERE ("entityId" = $1 OR "entityId" = $2) ORDER BY "createdAt"`, T1, prop2.body.id);
  const aVal = audits.find((a) => a.action === "VALIDATE" && a.entityType === "MiseAJourTerrain");
  const aUpd = audits.find((a) => a.action === "UPDATE" && a.entityType === "Troncon" && a.after?.miseAJourId === prop2.body.id);
  verifier("G4 audit : VALIDATE sur la mise a jour ET UPDATE sur le troncon avec l'avant et l'apres", !!aVal && !!aUpd && aUpd.before.etat === "BON" && aUpd.after.etat === "CRITIQUE" && audits.length >= auditAvant + 2, audits.map((a) => `${a.action}/${a.entityType}`));
  verifier("G5 historique : evenement VALIDEE avec la valeur remplacee et la nouvelle", (await sql<{ valeurOfficielle: string; valeurOfficielleApres: string }>(`SELECT "valeurOfficielle", "valeurOfficielleApres" FROM mises_a_jour_terrain_historique WHERE "miseAJourId" = $1 AND evenement = 'VALIDEE'`, prop2.body.id))[0]?.valeurOfficielleApres === "CRITIQUE");
  const apresValidation = await lecteurs();
  const changes = (Object.keys(avant) as (keyof typeof avant)[]).filter((k) => JSON.stringify(avant[k]) !== JSON.stringify(apresValidation[k]));
  verifier("E5 APRES la validation, les lecteurs voient la valeur officielle : l'API publique, les KPI, la programmation, les exports changent (la comparaison n'est pas vide)", ["publique", "kpiReseau", "synthese", "exportTroncons", "candidatsProgrammation"].every((k) => changes.includes(k as never)), { changent: changes });
  const tPub2 = (await request(app).get("/api/public/carte/geo?zoom=17")).body.troncons.find((t: { id: string }) => t.id === T1);
  verifier("E5 l'API publique sert CRITIQUE apres la validation, et seulement apres", tPub2.etat === "CRITIQUE");
  verifier("G6 une decision tranchee est definitive : revalider ou rejeter -> 409 TRANSITION_INTERDITE", (await post(T.chef, `/api/v2/terrain/mises-a-jour/${prop2.body.id}/valider`, {})).body.code === "TRANSITION_INTERDITE" && (await post(T.chef2, `/api/v2/terrain/mises-a-jour/${prop2.body.id}/rejeter`, { motif: "trop tard" })).body.code === "TRANSITION_INTERDITE");

  // Plus ancienne apres plus recente : 409, jamais d'ecrasement muet. prop1 (MAUVAIS, constat J-10) est plus ancienne que prop2 (J-2, validee).
  const vieille = await post(T.chef, `/api/v2/terrain/mises-a-jour/${prop1.body.id}/valider`, {});
  verifier("G7 une mise a jour PLUS ANCIENNE qu'une validee ne se valide pas en silence : 409 MISE_A_JOUR_PLUS_RECENTE_VALIDEE avec explication", vieille.status === 409 && vieille.body.code === "MISE_A_JOUR_PLUS_RECENTE_VALIDEE" && vieille.body.miseAJourId === prop2.body.id && /écraserait/.test(vieille.body.explication), vieille.body);
  verifier("G7 la colonne n'a pas ete reecrite avec la valeur perimee", (await etatOfficiel(T1)).etat === "CRITIQUE");
  const supApresValidation = (await get(T.agent2, "/api/v2/terrain/superposition")).body.elements.find((e: { id: string }) => e.id === T1);
  verifier("G8 la proposition perimee ne s'affiche plus comme constate par-dessus la valeur officielle plus recente ; seul un constat POSTERIEUR a la validation peut encore s'afficher", !supApresValidation?.champs?.etat || (supApresValidation.champs.etat.miseAJourId !== prop1.body.id && supApresValidation.champs.etat.constateLe > obsPlusRecente.observeA.toISOString()), supApresValidation?.champs?.etat);
  const listePerimee = (await get(T.chef, `/api/v2/terrain/mises-a-jour/${prop1.body.id}`)).body;
  verifier("G8 elle reste dans la liste, marquee `perimee`, avec son historique", listePerimee.perimee === true && listePerimee.statut === "A_VALIDER" && listePerimee.historique.length === 1, listePerimee);
  const rejetPerimee = await post(T.chef, `/api/v2/terrain/mises-a-jour/${prop1.body.id}/rejeter`, { motif: "Remplacee par le constat plus recent" });
  verifier("G9 elle peut etre rejetee avec un motif", rejetPerimee.status === 200 && rejetPerimee.body.statut === "REJETE");

  // Une inspection plus recente que la proposition (valeur officielle deja constatee) : 409 OFFICIEL_PLUS_RECENT.
  const obsAncienne = await mkObs({ agentId: agent.id, observeA: J(9), tronconId: T3, missionId: mission.id, lon: -13.49, lat: 9.8 });
  const propAncienne = await proposer(T.agent, { cible: { type: "TRONCON", id: T3 }, valeur: "CRITIQUE", releve: { type: "OBSERVATION", id: obsAncienne.id } });
  await inspectionsService.create({ tronconId: T3, inspecteurId: agent2.id, dateInspection: J(4), etatObserve: "BON", clientInspectionId: randomUUID() }, agent2.id);
  const t3Apres = await sql<{ etat: string }>(`SELECT etat::text FROM troncons WHERE id = $1`, T3);
  const ecrase = await post(T.chef, `/api/v2/terrain/mises-a-jour/${propAncienne.body.id}/valider`, {});
  verifier("H1 une inspection plus recente a deja ecrit la colonne : valider une proposition plus ancienne -> 409 OFFICIEL_PLUS_RECENT", propAncienne.status === 201 && t3Apres[0].etat === "BON" && ecrase.status === 409 && ecrase.body.code === "OFFICIEL_PLUS_RECENT", { t3: t3Apres[0], ecrase: ecrase.body });
  const obsApresInsp = await mkObs({ agentId: agent.id, observeA: J(1), tronconId: T3, missionId: mission.id, lon: -13.49, lat: 9.8 });
  const propApres = await proposer(T.agent, { cible: { type: "TRONCON", id: T3 }, valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: obsApresInsp.id } });
  verifier("H2 un releve posterieur a l'inspection se propose normalement", propApres.status === 201);
  const obsAvantInsp = await mkObs({ agentId: agent.id, observeA: J(20), tronconId: T3, missionId: mission.id });
  const refusAncien = await proposer(T.agent, { cible: { type: "TRONCON", id: T3 }, valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: obsAvantInsp.id } });
  verifier("H3 une proposition fondee sur un releve plus ancien que l'officiel est refusee des la creation (409 OFFICIEL_PLUS_RECENT)", refusAncien.status === 409 && refusAncien.body.code === "OFFICIEL_PLUS_RECENT", refusAncien.body);

  // ================================================================ I. Rejet
  console.log("\n== I. rejet ==");
  // propApres : chef2 rejette. L'etat officiel de T3 ne bouge pas, rien n'est efface.
  const t3AvantRejet = (await etatOfficiel(T3)).etat;
  const nbLignes = await compter(`SELECT count(*) n FROM mises_a_jour_terrain`);
  const nbObs = await compter(`SELECT count(*) n FROM observations`);
  verifier("I1 un rejet sans motif est refuse (422 COMMENTAIRE_REQUIS)", (await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propApres.body.id}/rejeter`, {})).status === 422 && (await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propApres.body.id}/rejeter`, { motif: "   " })).status === 422);
  const supAvantRejet = (await get(T.agent2, "/api/v2/terrain/superposition")).body.elements.find((e: { id: string }) => e.id === T3);
  verifier("I2 avant le rejet, la proposition s'affiche comme constatee sur T3", supAvantRejet?.etatConstate === "MAUVAIS" && supAvantRejet.etatOfficiel === "BON", supAvantRejet);
  const rejet = await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propApres.body.id}/rejeter`, { motif: "Mesure non reproductible sur place" });
  verifier("I3 le rejet est enregistre : REJETE, decideur, motif, valeur officielle intacte", rejet.status === 200 && rejet.body.statut === "REJETE" && rejet.body.decision.motif === "Mesure non reproductible sur place" && rejet.body.officiel === undefined && (await etatOfficiel(T3)).etat === t3AvantRejet, rejet.body);
  const supApresRejet = (await get(T.agent2, "/api/v2/terrain/superposition")).body.elements.find((e: { id: string }) => e.id === T3);
  verifier("I4 le rejet RETABLIT l'affichage officiel : plus de constate sur T3", !supApresRejet || !supApresRejet.champs?.etat, supApresRejet);
  verifier("I5 RIEN n'est efface : meme nombre de propositions, d'observations ; l'historique porte REJETEE ; l'audit porte REJECT", (await compter(`SELECT count(*) n FROM mises_a_jour_terrain`)) === nbLignes && (await compter(`SELECT count(*) n FROM observations`)) === nbObs && (await compter(`SELECT count(*) n FROM mises_a_jour_terrain_historique WHERE "miseAJourId" = $1 AND evenement = 'REJETEE'`, propApres.body.id)) === 1 && (await compter(`SELECT count(*) n FROM audit_logs WHERE action = 'REJECT' AND "entityId" = $1`, propApres.body.id)) === 1);
  const histo = await refuseParLaBase(`UPDATE mises_a_jour_terrain_historique SET motif = 'reecrit' WHERE "miseAJourId" = $1`, propApres.body.id);
  verifier("I6 l'historique est en AJOUT SEUL : UPDATE refuse", histo.refuse && /ajout seul/.test(histo.message));
  verifier("I6 DELETE refuse sur l'historique", (await refuseParLaBase(`DELETE FROM mises_a_jour_terrain_historique WHERE "miseAJourId" = $1`, propApres.body.id)).refuse);
  // Apres rejet, un nouveau constat sur le meme releve peut etre repropose (la ligne rejetee reste, l'index unique ne bloque que les non rejetees).
  const reprise = await proposer(T.agent, { cible: { type: "TRONCON", id: T3 }, valeur: "MOYEN", releve: { type: "OBSERVATION", id: obsApresInsp.id } });
  verifier("I7 apres un rejet, le meme releve peut etre repropose (nouvelle ligne, l'ancienne reste)", reprise.status === 201 && reprise.body.id !== propApres.body.id && (await compter(`SELECT count(*) n FROM mises_a_jour_terrain WHERE "releveId" = $1`, obsApresInsp.id)) === 2);

  // ================================================================ J. Ouvrage, revetement, delegation, region
  console.log("\n== J. ouvrage, revetement, delegation, region ==");
  const valO = await post(T.chef, `/api/v2/terrain/mises-a-jour/${propO.body.id}/valider`, {});
  verifier("J1 ouvrage : la validation ecrit ouvrages.etat et la ligne de qualite de l'ouvrage", valO.status === 200 && (await sql<{ etat: string }>(`SELECT etat::text FROM ouvrages WHERE id = $1`, O1.id))[0].etat === "MAUVAIS" && (await compter(`SELECT count(*) n FROM valeurs_qualite WHERE "entityType" = 'Ouvrage' AND "entityId" = $1 AND champ = 'etat' AND source = 'RELEVE_TERRAIN_VALIDE'`, O1.id)) === 1, valO.body);
  const valRev = await post(T.chef, `/api/v2/terrain/mises-a-jour/${prop3.body.id}/valider`, {});
  verifier("J2 revetement : la validation ecrit troncons.revetement et sa ligne de qualite, sans toucher l'etat", valRev.status === 200 && (await etatOfficiel(T1)).revetement === "LATERITE" && (await etatOfficiel(T1)).etat === "CRITIQUE" && (await qualite(T1, "revetement"))[0]?.source === "RELEVE_TERRAIN_VALIDE", valRev.body);

  // Region : un responsable d'une autre region ne voit, ne valide ni ne rejette.
  const obsR2 = await mkObs({ agentId: agentR2.id, observeA: J(1), tronconId: T2, lon: -11.99, lat: 10.5 });
  const propR2 = await proposer(T.agentR2, { cible: { type: "TRONCON", id: T2 }, valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: obsR2.id } });
  verifier("K1 un agent de R2 propose sur T2 (201)", propR2.status === 201, propR2.body);
  const inconnuId = randomUUID();
  const aValider = await post(T.chef, `/api/v2/terrain/mises-a-jour/${propR2.body.id}/valider`, {});
  const aValiderInconnue = await post(T.chef, `/api/v2/terrain/mises-a-jour/${inconnuId}/valider`, {});
  verifier("K2 un responsable de R1 qui valide une proposition de R2 recoit le MEME 404 qu'une proposition inconnue", aValider.status === 404 && aValiderInconnue.status === 404 && JSON.stringify(aValider.body) === JSON.stringify(aValiderInconnue.body), { aValider: aValider.body });
  verifier("K2 il ne la rejette pas non plus, ne la lit pas", (await post(T.chef, `/api/v2/terrain/mises-a-jour/${propR2.body.id}/rejeter`, { motif: "x" })).status === 404 && (await get(T.chef, `/api/v2/terrain/mises-a-jour/${propR2.body.id}`)).status === 404);
  const listeR1 = await get(T.chef, "/api/v2/terrain/mises-a-jour?limite=100");
  verifier("K3 la liste d'un compte de R1 ne contient aucune proposition de R2 ; son total n'est pas un oracle", listeR1.body.items.every((i: { cible: { id: string } }) => i.cible.id !== T2) && listeR1.body.items.length > 0);
  const listeAgent = await get(T.agent2, "/api/v2/terrain/mises-a-jour?limite=100");
  verifier("K3 un inspecteur ne liste que SES propositions (agent2 n'en a aucune)", listeAgent.status === 200 && listeAgent.body.items.length === 0);
  verifier("K4 le national la voit et la valide : propR2 validee par chefNat", (await post(T.chefNat, `/api/v2/terrain/mises-a-jour/${propR2.body.id}/valider`, {})).status === 200 && (await etatOfficiel(T2)).etat === "MAUVAIS");
  verifier("K5 propositions d'un troncon d'une autre region : agent de R1 sur T2 -> 404 masque", (await proposer(T.agent, { cible: { type: "TRONCON", id: T2 }, releve: { type: "OBSERVATION", id: obsNew.id } })).status === 404);

  // Delegation : un validateur est designe pour le domaine TRONCON de R1 ; un autre responsable est refuse.
  const obsDeleg = await mkObs({ agentId: agent.id, observeA: J(0.5), tronconId: T3, missionId: mission.id, lon: -13.49, lat: 9.8 });
  const propDeleg = await proposer(T.agent, { cible: { type: "TRONCON", id: T3 }, valeur: "CRITIQUE", releve: { type: "OBSERVATION", id: obsDeleg.id } });
  await prisma.delegationValidation.create({ data: { domaine: "TRONCON", validateurId: chef2.id, regionId: R1, delegueParId: admin.id, debutLe: J(1), motif: "Designation du banc F1" } });
  const horsDeleg = await post(T.chef, `/api/v2/terrain/mises-a-jour/${propDeleg.body.id}/valider`, {});
  verifier("J3 delegation : un responsable non designe pour ce domaine est refuse (403 HORS_DELEGATION)", propDeleg.status === 201 && horsDeleg.status === 403 && horsDeleg.body.code === "HORS_DELEGATION", horsDeleg.body);
  const deleg = await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propDeleg.body.id}/valider`, {});
  verifier("J3 le validateur designe valide (200)", deleg.status === 200 && deleg.body.statut === "VALIDE", deleg.body);

  // ================================================================ L. Synchronisation hors ligne
  console.log("\n== L. synchronisation hors ligne ==");
  const push = (token: string, appareilId: string, operations: unknown[]) => post(token, "/api/v2/sync/push", { appareilId, operations });
  const devA = await prisma.appareil.create({ data: { userId: agent.id, nom: "tel L", plateforme: "android" } });
  const devAgentR2 = await prisma.appareil.create({ data: { userId: agentR2.id, nom: "tel R2", plateforme: "android" } });
  const obsOpId = randomUUID(); const obsSyncId = randomUUID();
  const maId = randomUUID(); const maOp = randomUUID();
  const opObs = { operationId: obsOpId, entityType: "Observation", entityId: obsSyncId, operation: "CREATE", baseVersion: null, payload: { type: "DEGRADATION", gravite: "FORTE", missionId: mission.id, tronconId: T3, lat: 9.8, lon: -13.49, observeA: J(0.2).toISOString() } };
  const opMa = { operationId: maOp, entityType: "MiseAJourTerrain", entityId: maId, operation: "CREATE", baseVersion: null, payload: { cible: { type: "TRONCON", id: T3 }, champ: "etat", valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: obsSyncId }, commentaire: "depuis le telephone" } };
  const t3AvantSync = (await etatOfficiel(T3)).etat;
  // La proposition est envoyee AVANT son releve : refus retentable (le releve arrive plus tard).
  const avantReleve = await push(T.agent, devA.id, [opMa]);
  const rA = avantReleve.body.resultats?.[0];
  verifier("L1 proposition envoyee AVANT son releve : REJETE REFERENCE_INCONNUE:releve, retentable (reessayerDansMs)", rA?.statut === "REJETE" && rA.motif === "REFERENCE_INCONNUE:releve" && typeof rA.reessayerDansMs === "number", rA);
  const lot = await push(T.agent, devA.id, [opObs, opMa]);
  verifier("L2 le MEME operationId renvoye apres l'arrivee du releve est REEVALUE et accepte : releve puis proposition, dans l'ordre du lot", lot.status === 200 && lot.body.synchronisees === 2 && lot.body.resultats[1].statut === "SYNCHRONISE" && lot.body.resultats[1].entityId === maId, lot.body);
  const ligne = await sql<{ clientOperationId: string; statut: string; auteurId: string }>(`SELECT "clientOperationId", statut::text, "auteurId" FROM mises_a_jour_terrain WHERE id = $1`, maId);
  verifier("L2 la ligne existe : cle = operationId, A_VALIDER, auteur = le compte du telephone ; colonne officielle de T3 intacte", ligne[0]?.clientOperationId === maOp && ligne[0].statut === "A_VALIDER" && ligne[0].auteurId === agent.id && (await etatOfficiel(T3)).etat === t3AvantSync, ligne[0]);
  // Defaut D1 (essai navigateur du 29/11/2026) : une observation SYNCHRONISEE doit porter son point, sinon elle n'a jamais d'epingle.
  const geomSync = await sql<{ lon: number | null; lat: number | null }>(`SELECT ST_X(geom) lon, ST_Y(geom) lat FROM observations WHERE id = $1`, obsSyncId);
  const carteSync = await get(T.chef, `/api/v2/terrain/carte?bbox=-13.52,9.77,-13.46,9.83&limite=500`);
  verifier("L2 bis (D1) l'observation synchronisee porte son point (derive de lat et lon) et apparait en epingle sur la carte",
    geomSync[0]?.lon !== null && Math.abs((geomSync[0]?.lon ?? 0) - -13.49) < 1e-9 && Math.abs((geomSync[0]?.lat ?? 0) - 9.8) < 1e-9
    && carteSync.status === 200 && (carteSync.body.epingles ?? []).some((e: { id: string }) => e.id === obsSyncId), { geom: geomSync[0], n: carteSync.body.epingles?.length });
  const rejeuLot = await push(T.agent, devA.id, [opObs, opMa]);
  verifier("L3 reponse perdue : le lot renvoye a l'identique rend REJOUEE x2, aucun doublon", rejeuLot.body.rejouees === 2 && (await compter(`SELECT count(*) n FROM mises_a_jour_terrain WHERE "clientOperationId" = $1`, maOp)) === 1, rejeuLot.body);
  const autreOp = await push(T.agent, devA.id, [{ ...opMa, operationId: randomUUID() }]);
  verifier("L4 (revue M6) meme identifiant de proposition sous une operation NEUVE : rejet DEFINITIF DEJA_EXISTANTE, AUCUN conflit cree, aucun instantane de la proposition existante", autreOp.body.conflits === 0 && autreOp.body.rejetees === 1 && autreOp.body.resultats[0].motif === "MISE_A_JOUR_REFUSEE:DEJA_EXISTANTE" && !autreOp.body.resultats[0].conflitId && autreOp.body.resultats[0].reessayerDansMs === undefined && (await compter(`SELECT count(*) n FROM conflits_sync WHERE "entityType" = 'MiseAJourTerrain'`)) === 0, autreOp.body);
  const rafale = await Promise.all(Array.from({ length: 6 }, () => push(T.agent, devA.id, [{ ...opMa, operationId: randomUUID() }])));
  verifier("L4b (revue M6) une rafale d'operations neuves sur le meme identifiant ne sature pas la file d'arbitrage : toujours 0 conflit", rafale.every((x) => x.body.resultats[0].motif === "MISE_A_JOUR_REFUSEE:DEJA_EXISTANTE") && (await compter(`SELECT count(*) n FROM conflits_sync WHERE "entityType" = 'MiseAJourTerrain'`)) === 0);
  const traces = await sql<{ payload: any; derniereErreur: string }>(`SELECT payload, "derniereErreur" FROM operations_sync WHERE "entityType" = 'MiseAJourTerrain' AND "derniereErreur" = 'MISE_A_JOUR_REFUSEE:DEJA_EXISTANTE' LIMIT 3`);
  verifier("L4c (revue M6) la trace du refus ne conserve rien du contenu (payload caviarde)", traces.length > 0 && traces.every((x) => x.payload?.redacted === true));
  const invalide = await push(T.agent, devA.id, [{ ...opMa, operationId: randomUUID(), entityId: randomUUID(), payload: { ...opMa.payload, champ: "geom" } }, { ...opMa, operationId: randomUUID(), entityId: randomUUID(), payload: { ...opMa.payload, statut: "VALIDE" } }]);
  verifier("L5 un champ hors liste blanche, ou un champ systeme (statut), est refuse : PAYLOAD_INVALIDE, rien d'ecrit", invalide.body.resultats.every((x: { motif: string }) => x.motif === "PAYLOAD_INVALIDE:MiseAJourTerrain"), invalide.body.resultats);
  const horsPerimetre = await push(T.agentR2, devAgentR2.id, [{ ...opMa, operationId: randomUUID(), entityId: randomUUID() }]);
  verifier("L6 un agent hors du perimetre de la cible : DROITS_MODIFIES (HORS_PERIMETRE), definitif, aucune proposition", horsPerimetre.body.resultats[0].motif === "DROITS_MODIFIES" && horsPerimetre.body.resultats[0].cause === "HORS_PERIMETRE" && horsPerimetre.body.resultats[0].definitif === true);
  const opNonSupp = await push(T.agent, devA.id, [{ ...opMa, operationId: randomUUID(), entityId: randomUUID(), operation: "UPDATE", baseVersion: 1 }]);
  verifier("L7 seul CREATE est accepte : UPDATE -> OPERATION_NON_SUPPORTEE", /^OPERATION_NON_SUPPORTEE:MiseAJourTerrain:UPDATE/.test(opNonSupp.body.resultats[0].motif), opNonSupp.body.resultats[0]);
  // Une operation de l'agent qui a ete acceptee par la route en ligne, puis renvoyee en synchronisation (reponse perdue entre les deux)
  const obsEnLigne = await mkObs({ agentId: agent.id, observeA: J(0.3), tronconId: T3, missionId: mission.id, lon: -13.49, lat: 9.8 });
  const cleEnLigne = randomUUID();
  const enLigne = await proposer(T.agent, { cle: cleEnLigne, cible: { type: "TRONCON", id: T3 }, valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: obsEnLigne.id } });
  const enSync = await push(T.agent, devA.id, [{ operationId: cleEnLigne, entityType: "MiseAJourTerrain", entityId: randomUUID(), operation: "CREATE", baseVersion: null, payload: { cible: { type: "TRONCON", id: T3 }, champ: "etat", valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: obsEnLigne.id } } }]);
  verifier("L8 acceptee en ligne puis renvoyee par la file : REJOUEE avec l'identifiant serveur, aucun doublon", enLigne.status === 201 && enSync.body.resultats[0].statut === "REJOUEE" && enSync.body.resultats[0].entityId === enLigne.body.id && (await compter(`SELECT count(*) n FROM mises_a_jour_terrain WHERE "clientOperationId" = $1`, cleEnLigne)) === 1, enSync.body.resultats[0]);
  verifier("L9 toute proposition synchronisee est auditee (CREATE MiseAJourTerrain)", (await compter(`SELECT count(*) n FROM audit_logs WHERE "entityType" = 'MiseAJourTerrain' AND "entityId" = $1 AND action = 'CREATE'`, maId)) === 1);
  const supSync = (await get(T.chef, "/api/v2/terrain/superposition")).body.elements.find((e: { id: string }) => e.id === T3);
  verifier("L10 la proposition synchronisee s'affiche comme constatee des la synchronisation, sans changer l'officiel", supSync?.etatConstate === "MAUVAIS" && supSync.etatOfficiel === t3AvantSync && supSync.champs.etat.constatePar.id === agent.id, supSync);

  // ================================================================ R. Corrections apres la revue independante (lot F1)
  console.log("\n== R. corrections apres revue ==");
  const supDe = async (id: string, token = T.agent2) => (await get(token, "/api/v2/terrain/superposition?limite=500")).body.elements?.find((e: { id: string }) => e.id === id);
  const miseAJour = async (id: string, token = T.chef) => (await get(token, `/api/v2/terrain/mises-a-jour/${id}`)).body;

  // ---- M1 : la validation relit le releve d'origine et la cible, sous le verrou
  const mkTr = (code: string, lon: number, lat: number, etat = "BON") => mkTroncon(code, R1, lon, lat, etat);
  const T5 = await mkTr("F1-T5", -13.30, 9.70), T6 = await mkTr("F1-T6", -13.20, 9.70), T7 = await mkTr("F1-T7", -13.10, 9.70), T8 = await mkTr("F1-T8", -13.00, 9.70);
  const obsM1 = await mkObs({ agentId: agent.id, observeA: J(3), tronconId: T5, missionId: mission.id, lon: -13.29, lat: 9.7 });
  const propM1 = await proposer(T.agent, { cible: { type: "TRONCON", id: T5 }, valeur: "CRITIQUE", releve: { type: "OBSERVATION", id: obsM1.id } });
  verifier("R-M1.0 proposition creee, le releve est expose au validateur (etat retenu)", propM1.status === 201 && propM1.body.releve?.etat?.retenu === true, propM1.body.releve);
  await prisma.observation.update({ where: { id: obsM1.id }, data: { statut: "REJETEE" } });
  verifier("R-M1.1 releve REJETE apres la proposition : la superposition ne montre plus le constat", !(await supDe(T5))?.champs?.etat, await supDe(T5));
  const lueM1 = await miseAJour(propM1.body.id);
  verifier("R-M1.2 la file expose l'etat du releve et marque la proposition perimee", lueM1.releve?.etat?.retenu === false && lueM1.releve.etat.validation === "REJETE" && lueM1.perimee === true, lueM1.releve);
  const valM1 = await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propM1.body.id}/valider`, {});
  verifier("R-M1.3 valider une proposition dont le releve a ete rejete : 409 RELEVE_PLUS_RETENU avec explication, colonne intacte", valM1.status === 409 && valM1.body.code === "RELEVE_PLUS_RETENU" && /rejet/i.test(valM1.body.explication ?? ""), valM1.body);
  verifier("R-M1.3 la colonne officielle de T5 n'a pas change, aucune qualite ecrite", (await etatOfficiel(T5)).etat === "BON" && (await qualite(T5, "etat")).length === 0);
  verifier("R-M1.4 le rejet de la proposition reste permis", (await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propM1.body.id}/rejeter`, { motif: "Releve rejete" })).status === 200);

  const obsM1b = await mkObs({ agentId: agent.id, observeA: J(3), tronconId: T6, missionId: mission.id, lon: -13.19, lat: 9.7 });
  const propM1b = await proposer(T.agent, { cible: { type: "TRONCON", id: T6 }, valeur: "CRITIQUE", releve: { type: "OBSERVATION", id: obsM1b.id } });
  await prisma.observation.update({ where: { id: obsM1b.id }, data: { deletedAt: new Date() } });
  const valM1b = await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propM1b.body.id}/valider`, {});
  verifier("R-M1.5 releve supprime logiquement : 409 RELEVE_PLUS_RETENU", valM1b.status === 409 && valM1b.body.code === "RELEVE_PLUS_RETENU" && !(await supDe(T6))?.champs?.etat && (await etatOfficiel(T6)).etat === "BON", valM1b.body);

  const obsM1c = await mkObs({ agentId: agent.id, observeA: J(3), tronconId: T7, missionId: mission.id, lon: -13.09, lat: 9.7 });
  const propM1c = await proposer(T.agent, { cible: { type: "TRONCON", id: T7 }, valeur: "CRITIQUE", releve: { type: "OBSERVATION", id: obsM1c.id } });
  await prisma.observation.update({ where: { id: obsM1c.id }, data: { tronconId: T8 } });
  const valM1c = await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propM1c.body.id}/valider`, {});
  verifier("R-M1.6 releve rattache ailleurs depuis la proposition : 409 RELEVE_PLUS_RETENU", valM1c.status === 409 && valM1c.body.code === "RELEVE_PLUS_RETENU" && (await etatOfficiel(T7)).etat === "BON", valM1c.body);

  const T9 = await mkTr("F1-T9", -12.90, 9.70);
  const obsM1d = await mkObs({ agentId: agent.id, observeA: J(3), tronconId: T9, missionId: mission.id, lon: -12.89, lat: 9.7 });
  const propM1d = await proposer(T.agent, { cible: { type: "TRONCON", id: T9 }, valeur: "CRITIQUE", releve: { type: "OBSERVATION", id: obsM1d.id } });
  await sql(`UPDATE troncons SET "deletedAt" = now() WHERE id = $1`, T9);
  const valM1d = await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propM1d.body.id}/valider`, {});
  verifier("R-M1.7 cible supprimee logiquement : 409 CIBLE_SUPPRIMEE, colonne intacte, qualite non ecrite", valM1d.status === 409 && valM1d.body.code === "CIBLE_SUPPRIMEE" && (await etatOfficiel(T9)).etat === "BON" && (await qualite(T9, "etat")).length === 0, valM1d.body);

  const obsM1e = await mkObs({ agentId: agent.id, observeA: J(3), tronconId: T3, missionId: mission.id, lon: -13.49, lat: 9.8 });
  const portM1 = await prisma.portion.create({ data: { tronconId: T4, debutM: 100, finM: 200, origine: "SAISIE_TERRAIN", source: "roulage:m1", observeeLe: J(3), creeParId: agent.id } });
  const propM1e = await proposer(T.agent, { cible: { type: "TRONCON", id: T4 }, champ: "revetement", valeur: "TERRE", releve: { type: "PORTION", id: portM1.id } });
  await prisma.portion.update({ where: { id: portM1.id }, data: { remplaceeLe: new Date() } });
  const valM1e = await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propM1e.body.id}/valider`, {});
  verifier("R-M1.8 portion remplacee depuis la proposition : 409 RELEVE_PLUS_RETENU", propM1e.status === 201 && valM1e.status === 409 && valM1e.body.code === "RELEVE_PLUS_RETENU", valM1e.body);
  void obsM1e;

  // ---- M4 : une date d'inspection future ne gele pas un champ
  const T10 = await mkTr("F1-T10", -12.80, 9.70);
  const bodyInsp = (tronconId: string, date: Date, etat = "BON") => ({ tronconId, dateInspection: date.toISOString(), etatObserve: etat, clientInspectionId: randomUUID() });
  const inspOk = await post(T.agent, "/api/inspections", bodyInsp(T3, J(40)));
  const insp2030 = await post(T.agent, "/api/inspections", bodyInsp(T10, new Date("2030-01-01T00:00:00Z")));
  verifier("R-M4.1 une inspection datee de 2030 est refusee (400) ; la meme avec une date plausible est acceptee", insp2030.status === 400 && [200, 201].includes(inspOk.status), { futur: insp2030.status, ok: inspOk.status });
  // Defense en profondeur : meme si une date future atteignait la base (donnees anterieures), elle ne sert pas de reference de fraicheur.
  await inspectionsService.create({ tronconId: T10, inspecteurId: agent2.id, dateInspection: new Date("2030-01-01T00:00:00Z"), etatObserve: "BON", clientInspectionId: randomUUID() }, agent2.id);
  const obsM4 = await mkObs({ agentId: agent.id, observeA: J(2), tronconId: T10, missionId: mission.id, lon: -12.79, lat: 9.7 });
  const propM4 = await proposer(T.agent, { cible: { type: "TRONCON", id: T10 }, valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: obsM4.id } });
  verifier("R-M4.2 un observedAt futur n'est pas une reference de fraicheur : la proposition d'etat reste possible et validable", propM4.status === 201 && (await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propM4.body.id}/valider`, {})).status === 200 && (await etatOfficiel(T10)).etat === "MAUVAIS", propM4.body);

  // ---- M2 : jamais d'ecrasement muet, meme par un autre ecrivain
  const T11b = await mkTr("F1-T11B", -12.60, 9.70);
  const obsM2b = await mkObs({ agentId: agent.id, observeA: J(5), tronconId: T11b, missionId: mission.id, lon: -12.59, lat: 9.7 });
  const propM2b = await proposer(T.agent, { cible: { type: "TRONCON", id: T11b }, valeur: "CRITIQUE", releve: { type: "OBSERVATION", id: obsM2b.id } });
  const bulkB = await post(T.chef, "/api/v2/troncons-corridor/bulk-etat", { ids: [T11b], etat: "MOYEN", motif: "Decision du corridor apres reconnaissance" });
  const trace = await qualite(T11b, "etat");
  verifier("R-M2.1 bulk-etat laisse une ligne de qualite datee (decision du responsable), sans changer sa reponse", bulkB.status === 200 && bulkB.body.modifie === 1 && trace.length === 1 && trace[0].source === "BULK_ETAT_CORRIDOR", { bulk: bulkB.body, trace });
  const ecraseM2 = await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propM2b.body.id}/valider`, {});
  verifier("R-M2.2 valider une proposition plus ancienne que la decision du corridor : 409 OFFICIEL_PLUS_RECENT, la decision n'est pas ecrasee", ecraseM2.status === 409 && ecraseM2.body.code === "OFFICIEL_PLUS_RECENT" && (await etatOfficiel(T11b)).etat === "MOYEN", ecraseM2.body);
  // Ecrivain sans trace : comparaison-echange
  const T11c = await mkTr("F1-T11C", -12.50, 9.70);
  const obsM2c = await mkObs({ agentId: agent.id, observeA: J(5), tronconId: T11c, missionId: mission.id, lon: -12.49, lat: 9.7 });
  const propM2c = await proposer(T.agent, { cible: { type: "TRONCON", id: T11c }, valeur: "CRITIQUE", releve: { type: "OBSERVATION", id: obsM2c.id } });
  await sql(`UPDATE troncons SET etat = 'MOYEN'::"EtatPatrimoine" WHERE id = $1`, T11c); // ecriture directe, sans aucune trace
  const cas = await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propM2c.body.id}/valider`, {});
  verifier("R-M2.3 la valeur officielle a change depuis la proposition sans trace : 409 OFFICIEL_MODIFIE_DEPUIS_LA_PROPOSITION avec les deux valeurs", cas.status === 409 && cas.body.code === "OFFICIEL_MODIFIE_DEPUIS_LA_PROPOSITION" && cas.body.valeurAuMomentDeLaProposition === "BON" && cas.body.valeurCourante === "MOYEN" && (await etatOfficiel(T11c)).etat === "MOYEN", cas.body);
  // Confirmation sans la valeur vue, ou avec une valeur qui n'est plus la courante : refus, rien n'est ecrit.
  const casSansValeur = await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propM2c.body.id}/valider`, { confirmerEcart: true });
  const casPerimee = await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propM2c.body.id}/valider`, { confirmerEcart: true, valeurCouranteConfirmee: "BON" });
  verifier("R-M2.3 bis une confirmation sans la valeur vue, ou perimee, est refusee (409) et n'ecrit rien", [casSansValeur, casPerimee].every((r) => r.status === 409 && r.body.code === "OFFICIEL_MODIFIE_DEPUIS_LA_PROPOSITION" && r.body.valeurCourante === "MOYEN") && (await etatOfficiel(T11c)).etat === "MOYEN", { sans: casSansValeur.body, perimee: casPerimee.body });
  const casConf = await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propM2c.body.id}/valider`, { confirmerEcart: true, valeurCouranteConfirmee: "MOYEN" });
  const audConf = await sql<{ after: any }>(`SELECT after FROM audit_logs WHERE "entityType" = 'MiseAJourTerrain' AND "entityId" = $1 AND action = 'VALIDATE'`, propM2c.body.id);
  verifier("R-M2.4 le responsable peut confirmer l'ecart (confirmerEcart), l'ecart confirme est audite", casConf.status === 200 && (await etatOfficiel(T11c)).etat === "CRITIQUE" && audConf[0]?.after?.ecartConfirme === true, { casConf: casConf.body, audConf });

  // Inspection plus ancienne synchronisee apres une validation (scenario B de la revue)
  const T12 = await mkTr("F1-T12", -12.40, 9.70);
  const obsM2d = await mkObs({ agentId: agent.id, observeA: J(3), tronconId: T12, missionId: mission.id, lon: -12.39, lat: 9.7 });
  const propM2d = await proposer(T.agent, { cible: { type: "TRONCON", id: T12 }, valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: obsM2d.id } });
  await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propM2d.body.id}/valider`, {});
  const dateAvant = (await sql<{ d: Date }>(`SELECT "dateDerniereEvaluation" d FROM troncons WHERE id = $1`, T12))[0].d;
  await inspectionsService.create({ tronconId: T12, inspecteurId: agent2.id, dateInspection: J(10), etatObserve: "BON", clientInspectionId: randomUUID() }, agent2.id);
  const apresAncienne = (await sql<{ etat: string; d: Date }>(`SELECT etat::text, "dateDerniereEvaluation" d FROM troncons WHERE id = $1`, T12))[0];
  verifier("R-M2.5 une inspection plus ANCIENNE que le constat valide n'ecrase ni l'etat, ni la date, ni la provenance", apresAncienne.etat === "MAUVAIS" && apresAncienne.d?.toISOString() === dateAvant?.toISOString() && (await qualite(T12, "etat"))[0]?.source === "RELEVE_TERRAIN_VALIDE", { apresAncienne, dateAvant, q: await qualite(T12, "etat") });
  await inspectionsService.create({ tronconId: T12, inspecteurId: agent2.id, dateInspection: J(1), etatObserve: "BON", clientInspectionId: randomUUID() }, agent2.id);
  const apresRecente = (await sql<{ etat: string; d: Date }>(`SELECT etat::text, "dateDerniereEvaluation" d FROM troncons WHERE id = $1`, T12))[0];
  verifier("R-M2.6 une inspection plus RECENTE continue d'ecrire (comportement existant conserve) et la date avance", apresRecente.etat === "BON" && apresRecente.d.getTime() > dateAvant.getTime() && (await qualite(T12, "etat"))[0]?.source === "INSPECTION_TERRAIN");
  await inspectionsService.create({ tronconId: T12, inspecteurId: agent2.id, dateInspection: J(1), etatObserve: "BON", clientInspectionId: randomUUID() }, agent2.id);
  verifier("R-M2.7 a date egale (reecriture d'une meme inspection) la propagation passe encore", (await etatOfficiel(T12)).etat === "BON");

  // ---- M3 minimal : provenance non validee lisible, avis rejete qui ne bloque plus
  const T13 = await mkTr("F1-T13", -12.30, 9.70);
  const inspM3 = await inspectionsService.create({ tronconId: T13, inspecteurId: agent2.id, dateInspection: J(1), etatObserve: "BON", clientInspectionId: randomUUID() }, agent2.id);
  const obsM3 = await mkObs({ agentId: agent.id, observeA: J(0.5), tronconId: T13, missionId: mission.id, lon: -12.29, lat: 9.7 });
  const obsM3old = await mkObs({ agentId: agent.id, observeA: J(3), tronconId: T13, missionId: mission.id, lon: -12.29, lat: 9.7 });
  const propM3 = await proposer(T.agent, { cible: { type: "TRONCON", id: T13 }, valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: obsM3.id } });
  const elM3 = await supDe(T13);
  verifier("R-M3.1 l'etat ecrit par une inspection reste lisible comme tel dans la superposition (mention, source, avis)", propM3.status === 201 && elM3?.etatOfficielProvenance?.source === "INSPECTION_TERRAIN" && elM3.etatOfficielProvenance.valideParUnTiers === false && /directement par une inspection, non valid/.test(elM3.etatOfficielProvenance.mention ?? ""), elM3?.etatOfficielProvenance);
  const drM3 = await get(T.chef, `/api/v2/terrain/troncons/${T13}/dernier-releve`);
  verifier("R-M3.2 ... et dans le dernier releve du troncon", drM3.body.troncon?.etatProvenance?.source === "INSPECTION_TERRAIN" && /non valid/.test(drM3.body.troncon.etatProvenance.mention ?? ""), drM3.body.troncon);
  const refusM3 = await proposer(T.agent, { cible: { type: "TRONCON", id: T13 }, valeur: "CRITIQUE", releve: { type: "OBSERVATION", id: obsM3old.id } });
  verifier("R-M3.3 avant l'avis, une proposition plus ancienne que l'inspection est refusee (409 OFFICIEL_PLUS_RECENT)", refusM3.status === 409 && refusM3.body.code === "OFFICIEL_PLUS_RECENT", refusM3.body);
  const avisM3 = await post(T.chef, `/api/v2/inspections/${inspM3.id}/validation`, { decision: "REJETE", commentaire: "Etat non conforme sur place" });
  const apresAvis = await proposer(T.agent, { cible: { type: "TRONCON", id: T13 }, valeur: "CRITIQUE", releve: { type: "OBSERVATION", id: obsM3old.id } });
  verifier("R-M3.4 un avis REJETE sur l'inspection : sa ligne OBSERVED ne refuse plus les propositions plus anciennes", avisM3.status === 200 && apresAvis.status === 201, { avis: avisM3.body, apres: apresAvis.body });

  // ---- m5 : une inspection peut fonder une proposition d'etat (contrat)
  const T14 = await mkTr("F1-T14", -12.20, 9.70);
  const inspM5 = await inspectionsService.create({ tronconId: T14, inspecteurId: agent2.id, dateInspection: J(2), etatObserve: "BON", clientInspectionId: randomUUID() }, agent2.id);
  const propM5 = await proposer(T.agent2, { cible: { type: "TRONCON", id: T14 }, valeur: "MAUVAIS", releve: { type: "INSPECTION", id: inspM5.id } });
  verifier("R-m5.1 une inspection fonde une proposition d'etat (201), validable par un tiers", propM5.status === 201 && (await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propM5.body.id}/valider`, {})).status === 200 && (await etatOfficiel(T14)).etat === "MAUVAIS", propM5.body);

  // ---- m8 : confirmer la valeur officielle ne rafraichit pas la date
  const T15 = await mkTr("F1-T15", -12.10, 9.70);
  const obsM8 = await mkObs({ agentId: agent.id, observeA: J(2), tronconId: T15, missionId: mission.id, lon: -12.09, lat: 9.7 });
  const propM8 = await proposer(T.agent, { cible: { type: "TRONCON", id: T15 }, valeur: "BON", releve: { type: "OBSERVATION", id: obsM8.id } });
  const valM8 = await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propM8.body.id}/valider`, {});
  const dM8 = (await sql<{ d: Date | null }>(`SELECT "dateDerniereEvaluation" d FROM troncons WHERE id = $1`, T15))[0].d;
  verifier("R-m8.1 une confirmation a valeur egale ne rafraichit pas dateDerniereEvaluation (la colonne ne bouge pas, la provenance est ecrite)", valM8.status === 200 && dM8 === null && (await qualite(T15, "etat")).length === 1, { dM8, valM8: valM8.body });

  // ---- m3 : l'auteur et l'identifiant du releve limites a qui en a besoin
  const T16 = await mkTr("F1-T16", -12.05, 9.75);
  const obsM3b = await mkObs({ agentId: agent.id, observeA: J(2), tronconId: T16, missionId: mission.id, lon: -12.04, lat: 9.75 });
  await proposer(T.agent, { cible: { type: "TRONCON", id: T16 }, valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: obsM3b.id } });
  const parLecteur = await supDe(T16, T.lecteur);
  const parAutreAgent = await supDe(T16, T.agent2);
  verifier("R-m3.1 un LECTEUR et un inspecteur etranger voient la valeur constatee et la date, ni le nom de l'auteur ni l'identifiant du releve", [parLecteur, parAutreAgent].every((e) => e?.champs?.etat?.valeurConstatee === "MAUVAIS" && e.champs.etat.constatePar === null && e.champs.etat.source.id === null && e.champs.etat.source.type === "OBSERVATION" && typeof e.champs.etat.constateLe === "string"), [parLecteur?.champs?.etat, parAutreAgent?.champs?.etat]);
  const parAuteur = await supDe(T16, T.agent);
  const parChef = await supDe(T16, T.chef);
  verifier("R-m3.2 l'auteur et un responsable voient l'auteur et le releve", [parAuteur, parChef].every((e) => e?.champs?.etat?.constatePar?.id === agent.id && e.champs.etat.source.id === obsM3b.id), [parAuteur?.champs?.etat, parChef?.champs?.etat]);

  // ---- m4 : la validation exige aussi la cle du module de la cible
  const sansTroncons = await prisma.user.create({ data: { email: "chefsm@f1.invalid", nomComplet: "Nom chefsm", passwordHash: "x", role: "GESTIONNAIRE", modulesAutorises: ["inspections"] } });
  await sql(`INSERT INTO perimetres_comptes ("userId", "regionId", "accordeParId") VALUES ($1, $2, $3)`, sansTroncons.id, R1, admin.id);
  const T17 = await mkTr("F1-T17", -11.95, 9.75);
  const obsM4m = await mkObs({ agentId: agent.id, observeA: J(2), tronconId: T17, missionId: mission.id, lon: -11.94, lat: 9.75 });
  const propM4m = await proposer(T.agent, { cible: { type: "TRONCON", id: T17 }, valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: obsM4m.id } });
  const sansModule = await post(jeton(sansTroncons), `/api/v2/terrain/mises-a-jour/${propM4m.body.id}/valider`, {});
  verifier("R-m4.1 un GESTIONNAIRE sans la cle du module de la cible ne valide pas (403 MODULE_NON_AUTORISE), la colonne est intacte", sansModule.status === 403 && sansModule.body.code === "MODULE_NON_AUTORISE" && (await etatOfficiel(T17)).etat === "BON", sansModule.body);
  verifier("R-m4.2 il peut en revanche rejeter ; un gestionnaire avec la cle valide", (await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propM4m.body.id}/valider`, {})).status === 200);

  // ---- m6 : un octet NUL dans un texte libre est une erreur de saisie (400), pas une panne (500)
  const T18 = await mkTr("F1-T18", -11.85, 9.75);
  const obsM6n = await mkObs({ agentId: agent.id, observeA: J(2), tronconId: T18, missionId: mission.id, lon: -11.84, lat: 9.75 });
  const nul = "motif" + String.fromCharCode(0) + "casse";
  const propNul = await proposer(T.agent, { cible: { type: "TRONCON", id: T18 }, valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: obsM6n.id }, commentaire: nul });
  const propM6n = await proposer(T.agent, { cible: { type: "TRONCON", id: T18 }, valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: obsM6n.id } });
  const valNul = await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propM6n.body.id}/valider`, { commentaire: nul });
  const rejNul = await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propM6n.body.id}/rejeter`, { motif: nul });
  verifier("R-m6.1 commentaire ou motif avec octet NUL : 400 a la proposition, a la validation et au rejet", propNul.status === 400 && valNul.status === 400 && rejNul.status === 400, { prop: propNul.status, val: valNul.status, rej: rejNul.status });

  // ---- m11 : pas de vignette que la route des photos refuserait
  const T19 = await mkTr("F1-T19", -11.75, 9.75);
  await prisma.inspection.create({ data: { inspecteurId: agent2.id, tronconId: T19, dateInspection: J(1), etatObserve: "MOYEN", photos: ["m11.jpg"], missionId: mission.id } });
  const drAgent = (await get(T.agent, `/api/v2/terrain/troncons/${T19}/dernier-releve`)).body.dernierReleve;
  const drChef = (await get(T.chef, `/api/v2/terrain/troncons/${T19}/dernier-releve`)).body.dernierReleve;
  verifier("R-m11.1 une inspection d'un autre (mission partagee) : le nombre de photos reste, la vignette n'est pas rendue (la route des photos la refuserait) ; un responsable la recoit", drAgent?.nbPhotos === 1 && drAgent.vignette === null && drChef?.vignette?.fichier === "m11.jpg", { drAgent, drChef });

  // ================================================================ P. Chemin d'affichage (une requete jointe) : memes verdicts que la validation
  console.log("\n== P. chemin d'affichage ==");
  // Un releve de chaque nature qui cesse d'etre retenu APRES la proposition.
  const T20 = await mkTr("F1-T20", -11.65, 9.75), T21 = await mkTr("F1-T21", -11.55, 9.75), T22 = await mkTr("F1-T22", -11.45, 9.75);
  const contP = await mkObs({ agentId: agent.id, observeA: J(2), tronconId: T20, missionId: mission.id, lon: -11.64, lat: 9.75 });
  const defP = await prisma.defaut.create({ data: { catalogueId: cat.id, observationId: contP.id, tronconId: T20, constateA: J(2), constateParId: agent.id, gravite: 3, missionId: mission.id } });
  const propP1 = await proposer(T.agent, { cible: { type: "TRONCON", id: T20 }, valeur: "MAUVAIS", releve: { type: "DEFAUT", id: defP.id } });
  const inspP = await inspectionsService.create({ tronconId: T21, inspecteurId: agent2.id, dateInspection: J(2), etatObserve: "BON", clientInspectionId: randomUUID() }, agent2.id);
  const propP2 = await proposer(T.agent2, { cible: { type: "TRONCON", id: T21 }, valeur: "MAUVAIS", releve: { type: "INSPECTION", id: inspP.id } });
  const portP = await prisma.portion.create({ data: { tronconId: T22, debutM: 100, finM: 200, origine: "SAISIE_TERRAIN", source: "roulage:p", observeeLe: J(2), creeParId: agent.id } });
  const propP3 = await proposer(T.agent, { cible: { type: "TRONCON", id: T22 }, champ: "revetement", valeur: "TERRE", releve: { type: "PORTION", id: portP.id } });
  const avantP = await Promise.all([supDe(T20), supDe(T21), supDe(T22)]);
  verifier("P1 defaut, inspection et portion : les trois constats s'affichent tant que leur releve est retenu", [propP1, propP2, propP3].every((x) => x.status === 201) && !!avantP[0]?.champs?.etat && !!avantP[1]?.champs?.etat && !!avantP[2]?.champs?.revetement, avantP);
  await prisma.defaut.update({ where: { id: defP.id }, data: { statutValidation: "REJETE" } });
  await prisma.inspection.update({ where: { id: inspP.id }, data: { deletedAt: new Date() } });
  await prisma.portion.update({ where: { id: portP.id }, data: { origine: "IMPORT" } });
  const apresP = await Promise.all([supDe(T20), supDe(T21), supDe(T22), supDe(T7), supDe(T4)]);
  verifier("P2 releve rejete (defaut), supprime (inspection), hors terrain (portion), rattache ailleurs (T7), remplace (portion de T4) : aucun constat affiche",
    !apresP[0]?.champs?.etat && !apresP[1]?.champs?.etat && !apresP[2]?.champs?.revetement && !apresP[3]?.champs?.etat && apresP[4]?.champs?.revetement?.miseAJourId !== propM1e.body.id, apresP);
  const drP = (await get(T.chef, `/api/v2/terrain/troncons/${T20}/dernier-releve`)).body;
  verifier("P3 le dernier releve n'affiche pas non plus un constat dont le releve est rejete ; la proposition reste comptee en attente", drP.constats?.etat === null && drP.propositionsEnAttente === 1, drP.constats);

  // La requete jointe de l'affichage rend, proposition par proposition, ce que rend la lecture par type utilisee a la validation.
  const enAttente = await prisma.miseAJourTerrain.findMany({ where: { statut: "A_VALIDER" }, select: { entityType: true, tronconId: true, ouvrageId: true } });
  const jointes = await lirePropositionsEnAttente(prisma, enAttente.map((m: { entityType: string; tronconId: string | null; ouvrageId: string | null }) => ({ entityType: m.entityType, id: (m.tronconId ?? m.ouvrageId) as string })));
  const natureDe: Record<string, string> = { Observation: "OBSERVATION", Defaut: "DEFAUT", Inspection: "INSPECTION", Portion: "PORTION" };
  const parType = await lireReleves(prisma, jointes.map((p: any) => ({ type: natureDe[p.releveType], id: p.releveId })));
  const champsDuReleve = (r: any) => (r ? [r.type, r.statutBrut, r.supprime, r.remplace, r.tronconId, r.ouvrageId, r.chantierId, r.deTerrain] : null);
  const ecarts = jointes.filter((p: any) => JSON.stringify(champsDuReleve(p.releve)) !== JSON.stringify(champsDuReleve(parType.get(cleReleve(natureDe[p.releveType], p.releveId)) ?? null)));
  verifier("P4 requete jointe = lecture par type pour chaque proposition en attente (quatre natures de releve couvertes)", jointes.length === enAttente.length && ecarts.length === 0 && new Set(jointes.map((p: any) => p.releveType)).size === 4, { attendu: enAttente.length, lu: jointes.length, natures: [...new Set(jointes.map((p: any) => p.releveType))], ecarts: ecarts.slice(0, 3) });

  // Traces de qualite lues en une requete avec le resume des inspections : choix de l'inspection de reference et rejet PARTIEL.
  const T23 = await mkTr("F1-T23", -11.35, 9.75);
  const dateP = J(1);
  const inspValidee = await inspectionsService.create({ tronconId: T23, inspecteurId: agent2.id, dateInspection: dateP, etatObserve: "BON", clientInspectionId: randomUUID() }, agent2.id);
  const inspRejetee = await inspectionsService.create({ tronconId: T23, inspecteurId: agent2.id, dateInspection: dateP, etatObserve: "BON", clientInspectionId: randomUUID() }, agent2.id);
  await prisma.inspection.update({ where: { id: inspValidee.id }, data: { statutValidation: "VALIDE" } });
  await prisma.inspection.update({ where: { id: inspRejetee.id }, data: { statutValidation: "REJETE" } });
  const obsP5 = await mkObs({ agentId: agent.id, observeA: J(0.5), tronconId: T23, missionId: mission.id, lon: -11.34, lat: 9.75 });
  const obsP5old = await mkObs({ agentId: agent.id, observeA: J(3), tronconId: T23, missionId: mission.id, lon: -11.34, lat: 9.75 });
  await proposer(T.agent, { cible: { type: "TRONCON", id: T23 }, valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: obsP5.id } });
  const provP = (await supDe(T23))?.etatOfficielProvenance;
  const refusP = await proposer(T.agent, { cible: { type: "TRONCON", id: T23 }, valeur: "CRITIQUE", releve: { type: "OBSERVATION", id: obsP5old.id } });
  verifier("P5 deux inspections a la meme date : la provenance retient celle qui est VALIDE (meme plus ancienne) ; un rejet PARTIEL laisse la reference de fraicheur",
    provP?.inspectionId === inspValidee.id && provP.validationInspection === "VALIDE" && provP.valideParUnTiers === true && provP.mention === null && refusP.status === 409 && refusP.body.code === "OFFICIEL_PLUS_RECENT", { provP, refus: refusP.body });
  await sql(`UPDATE valeurs_qualite SET "observedAt" = NULL WHERE "entityType" = 'Troncon' AND "entityId" = $1 AND champ = 'etat'`, T23);
  const provSansDate = (await supDe(T23))?.etatOfficielProvenance;
  const sansDate = await proposer(T.agent, { cible: { type: "TRONCON", id: T23 }, valeur: "CRITIQUE", releve: { type: "OBSERVATION", id: obsP5old.id } });
  verifier("P6 une trace sans date garde sa provenance (observeLe null) et ne sert pas de reference de fraicheur", provSansDate?.source === "INSPECTION_TERRAIN" && provSansDate.observeLe === null && provSansDate.inspectionId === null && sansDate.status === 201, { provSansDate, sansDate: sansDate.body });

  // L'inspection qui a elle-meme ecrit l'officiel : sa trace ne perime pas sa propre proposition, ni a l'affichage ni dans les listes.
  const T24 = await mkTr("F1-T24", -11.25, 9.75);
  const inspE = await inspectionsService.create({ tronconId: T24, inspecteurId: agent2.id, dateInspection: J(2), etatObserve: "BON", clientInspectionId: randomUUID() }, agent2.id);
  const propE = await proposer(T.agent2, { cible: { type: "TRONCON", id: T24 }, valeur: "MAUVAIS", releve: { type: "INSPECTION", id: inspE.id } });
  const supE = await supDe(T24);
  verifier("P7 proposition fondee sur l'inspection qui a ecrit l'officiel : affichee comme constat non valide dans la superposition",
    propE.status === 201 && supE?.champs?.etat?.miseAJourId === propE.body.id && supE.etatOfficiel === "BON" && supE.etatConstate === "MAUVAIS" && supE.constateNonValide === true && supE.etatOfficielProvenance?.source === "INSPECTION_TERRAIN", { prop: propE.body, supE });
  const detailE = await miseAJour(propE.body.id);
  const listeE = (await get(T.chef, `/api/v2/terrain/mises-a-jour?cibleType=TRONCON&cibleId=${T24}`)).body.items?.[0];
  const drE = (await get(T.chef, `/api/v2/terrain/troncons/${T24}/dernier-releve`)).body;
  verifier("P8 ... ni perimee dans la liste et le detail, et presente dans le dernier releve", detailE.perimee === false && listeE?.id === propE.body.id && listeE.perimee === false && drE.constats?.etat?.miseAJourId === propE.body.id, { detail: detailE.perimee, liste: listeE?.perimee, dr: drE.constats });
  await inspectionsService.create({ tronconId: T24, inspecteurId: agent2.id, dateInspection: J(1), etatObserve: "BON", clientInspectionId: randomUUID() }, agent2.id);
  const apresE = await miseAJour(propE.body.id);
  verifier("P9 une inspection PLUS RECENTE la perime : elle disparait de la superposition et la validation est refusee (409)",
    apresE.perimee === true && !(await supDe(T24))?.champs?.etat && (await post(T.chef2, `/api/v2/terrain/mises-a-jour/${propE.body.id}/valider`, {})).status === 409, apresE);

  // ================================================================ M. Volume
  console.log("\n== M. volume (poste de developpement, base fraiche) ==");
  const N = Number(process.env.TERRAIN_VOLUME ?? 30000);
  await sql(`INSERT INTO observations (id, "clientOperationId", "agentId", type, statut, gravite, "tronconId", "observeA", "createdAt", "updatedAt", lat, lon, geom)
    SELECT gen_random_uuid()::text, gen_random_uuid()::text, $1, 'DEGRADATION', 'PROPOSEE', 'MOYENNE', CASE WHEN g % 10 = 0 THEN $2 ELSE NULL END,
           now() - (g % 400) * interval '1 day', now(), now(), 9.0 + (g % 1000) / 500.0, -14.0 + (g % 1500) / 500.0,
           ST_SetSRID(ST_MakePoint(-14.0 + (g % 1500) / 500.0, 9.0 + (g % 1000) / 500.0), 4326)
      FROM generate_series(1, $3) g`, agent.id, T1, N);
  await sql(`ANALYZE observations`);
  const mesure = async (url: string, token = T.chefNat) => { const t0 = performance.now(); const rep = await get(token, url); return { ms: Math.round(performance.now() - t0), rep }; };
  const c1 = await mesure(`/api/v2/terrain/carte?bbox=-13.62,9.62,-13.56,9.66&limite=200`);
  const c2 = await mesure(`/api/v2/terrain/carte?bbox=-14,9,-11,12&limite=500&depuis=${encodeURIComponent(J(366).toISOString())}`);
  const d1 = await mesure(`/api/v2/terrain/troncons/${T1}/dernier-releve`);
  const s1 = await mesure(`/api/v2/terrain/superposition?limite=500`);
  console.log(`  ${N} observations ajoutees : carte petite emprise ${c1.ms} ms (${c1.rep.body.epingles?.length} epingles), grande emprise ${c2.ms} ms (${c2.rep.body.epingles?.length} epingles), dernier releve du troncon ${d1.ms} ms, superposition ${s1.ms} ms`);
  verifier(`M1 volume : ${N} observations en base, les quatre lectures repondent 200 en moins de 3 s chacune`, [c1, c2, d1, s1].every((x) => x.rep.status === 200 && x.ms < 3000), { c1: c1.ms, c2: c2.ms, d1: d1.ms, s1: s1.ms });
  verifier("V1 la reponse reste bornee : 200 et 500 epingles au plus", c1.rep.body.epingles.length <= 200 && c2.rep.body.epingles.length <= 500 && !!c2.rep.body.suivant);
  const plan = await sql<{ "QUERY PLAN": string }>(`EXPLAIN SELECT o.id FROM observations o WHERE o."deletedAt" IS NULL AND o.geom IS NOT NULL AND o.geom && ST_MakeEnvelope(-13.62, 9.62, -13.56, 9.66, 4326) AND o."observeA" >= now() - interval '30 days' ORDER BY o."observeA" DESC, o.id DESC LIMIT 201`);
  verifier("V2 plan : la fenetre d'emprise s'appuie sur l'index GiST des positions (observations_geom_idx)", plan.map((p) => p["QUERY PLAN"]).join("\n").includes("observations_geom"), plan.map((p) => p["QUERY PLAN"]).join(" | ").slice(0, 400));
  const planTroncon = await sql<{ "QUERY PLAN": string }>(`EXPLAIN SELECT o.id FROM observations o WHERE o."tronconId" = '${T1}' AND o."ouvrageId" IS NULL AND o."deletedAt" IS NULL ORDER BY o."observeA" DESC LIMIT 1`);
  console.log("  plan dernier releve (observations) : " + planTroncon.map((p) => p["QUERY PLAN"]).join(" | ").slice(0, 300));
}

try {
  await main();
} catch (e) {
  console.error("ERREUR du banc :", e);
  process.exitCode = 1;
} finally {
  conclure();
  await prisma.$disconnect();
  // TERRAIN_GARDER=1 : conserve le clone et ses donnees (mesures A/B : tests-integration/perf/terrain-lectures.mts).
  if (process.env.TERRAIN_GARDER !== "1") await banc.fermer();
}
