// Banc d'integration de la carte RoadProgress (Lot 2, docs/roadprogress/CONTRAT-LOT-02.md) : voir tests-integration/README.md.
// Lancer (DATABASE_URL pointe sur `replay`, toutes migrations appliquees) : npx tsx tests-integration/roadprogress-carte.integration.mts
//
// Clone jetable `essai_roadprogress_carte` de `replay`, puis eprouve PAR LE SERVICE REEL (roadprogress/carte.service.ts) la geometrie
// DERIVEE des sections (troncon entier, portion, intervalle, sans trace, trace invalide, fin au-dela du trace, debut au-dela du trace,
// section retiree), l'emprise d'un chantier sans geometrie propre (reunion de ses sections), le compte des non localises, le
// perimetre regional, les filtres d'activites, la regle des ouvrages d'un projet et la provenance « inventaire du reseau national ».
import { evaluerCible } from "./lib/garde.ts";
import { creerClone, supprimerClone, urlClone } from "./lib/clone.ts";
import { verifier, conclure, proche } from "./lib/verdict.ts";
import { pathToFileURL } from "node:url";

const ORIGINE = process.env.DATABASE_URL;
const cible = evaluerCible(ORIGINE);
if (!cible.ok || cible.base !== "replay") {
  console.error("Banc d'integration refuse : DATABASE_URL doit etre une base locale nommee replay (le clone est cree par le banc).");
  process.exit(3);
}
const NOM_CLONE = "essai_roadprogress_carte";
await creerClone(ORIGINE!, NOM_CLONE);
process.env.DATABASE_URL = urlClone(ORIGINE!, NOM_CLONE);
console.log("Cible du banc : clone jetable " + NOM_CLONE);

const R = new URL("../src/", pathToFileURL(process.argv[1]).href).href;
const imp = (p: string) => import(R + p + ".ts");
const { prisma } = await imp("lib/prisma");
const carte = await imp("roadprogress/carte.service");

const sql = (q: string, ...a: unknown[]) => prisma.$executeRawUnsafe(q, ...a);
const lire = <T = Record<string, unknown>>(q: string, ...a: unknown[]) => prisma.$queryRawUnsafe<T[]>(q, ...a);

type Section = { id: string; geometrie: { type: string } | null; longueurM: number | null; sansGeometrie: string | null; bornesAuDelaDuTrace: boolean; repere: { type: string } | null; methode: string; activites: { id: string }[]; etats: Record<string, number> };

async function main() {
  await sql(`INSERT INTO users (id, email, "nomComplet", "passwordHash", role, "updatedAt") VALUES ('u-rp','rp@local.invalid','Agent synthetique','x','ADMIN',now())`);
  await sql(`INSERT INTO regions (nom) VALUES ('Region RP 1'), ('Region RP 2')`);
  const [{ r1 }] = await lire<{ r1: number }>(`SELECT id AS r1 FROM regions WHERE nom = 'Region RP 1'`);
  const [{ r2 }] = await lire<{ r2: number }>(`SELECT id AS r2 FROM regions WHERE nom = 'Region RP 2'`);
  const troncon = (id: string, geom: string | null, region = r1) => sql(`INSERT INTO troncons (id, code, nom, classe, "regionId", "longueurKm", revetement, "pkDebut", "pkFin", geom, "updatedAt")
    VALUES ($1, $1, $1, 'RN', $2, 1.1, 'BITUME', 0, 1.1, ${geom ?? "NULL"}, now())`, id, region);
  await troncon("T-A", `ST_SetSRID(ST_MakeLine(ST_MakePoint(-13.60, 9.64), ST_MakePoint(-13.59, 9.64)), 4326)`); // ~1 097 m
  await troncon("T-B", `ST_SetSRID(ST_MakeLine(ST_MakePoint(-13.59, 9.64), ST_MakePoint(-13.58, 9.64)), 4326)`);
  await troncon("T-SANS", null);
  await troncon("T-INV", `ST_GeomFromText('LINESTRING(-13.57 9.64, -13.57 9.64)', 4326)`);
  const [{ l }] = await lire<{ l: number }>(`SELECT ST_Length(geom::geography) AS l FROM troncons WHERE id = 'T-A'`);
  const LA = Number(l);
  await sql(`INSERT INTO portions (id, "tronconId", "debutM", "finM", origine, "creeParId", geom, "updatedAt")
    SELECT 'P-A', 'T-A', 0, 500, (enum_range(NULL::"OriginePortion"))[1], 'u-rp', ST_LineSubstring(geom, 0, 500 / ST_Length(geom::geography)), now() FROM troncons WHERE id = 'T-A'`);

  const chantier = (id: string, region: number, extra = "", geom: string | null = null) => sql(`INSERT INTO chantiers (id, intitule, entreprise, bailleur, "montantGnf", "numContrat", "regionId", "tronconId", statut, geom, "referenceReseauNational", "deletedAt", "updatedAt")
    VALUES ($1, $1, 'ENTREPRISE SECRETE', 'BAILLEUR SECRET', 999999999, 'CONTRAT-SECRET', $2, 'T-A', 'EN_COURS', ${geom ?? "NULL"}, ${extra || "NULL"}, NULL, now())`, id, region);
  await chantier("C-1", r1, `'RN1#2'`);
  await chantier("C-2", r2, "", `ST_SetSRID(ST_MakeLine(ST_MakePoint(-13.59, 9.64), ST_MakePoint(-13.585, 9.64)), 4326)`);
  await chantier("C-3", r1);
  await chantier("C-DEL", r1);
  await sql(`UPDATE chantiers SET "tronconId" = 'T-SANS' WHERE id = 'C-3'`);
  await sql(`UPDATE chantiers SET "deletedAt" = now() WHERE id = 'C-DEL'`);

  const lien = (id: string, ch: string, t: string, portion: string | null, debut: number | null, fin: number | null) =>
    sql(`INSERT INTO chantier_sections (id, "chantierId", "tronconId", "portionId", "debutM", "finM", "creeParId") VALUES ($1,$2,$3,$4,$5,$6,'u-rp')`, id, ch, t, portion, debut, fin);
  await lien("S-ENTIER", "C-1", "T-A", null, null, null);
  await lien("S-INTER", "C-1", "T-A", null, 200, 800);
  await lien("S-PORTION", "C-1", "T-A", "P-A", null, null);
  await lien("S-SANS", "C-1", "T-SANS", null, null, null);
  await lien("S-INV", "C-1", "T-INV", null, null, null);
  await lien("S-HORS", "C-1", "T-A", null, 100, 5000);
  await lien("S-DEBUT-HORS", "C-1", "T-A", null, 2000, 3000);
  await lien("S-RETIREE", "C-1", "T-B", null, null, null);
  await sql(`UPDATE chantier_sections SET "retireLe" = now(), "retireParId" = 'u-rp', "motifRetrait" = 'banc' WHERE id = 'S-RETIREE'`);
  await lien("S-C3", "C-3", "T-SANS", null, null, null);

  await sql(`INSERT INTO catalogue_activites_travaux (code, libelle, ordre, "updatedAt") VALUES ('TERRASSEMENT_RP', 'Terrassement', 1, now()), ('REVETEMENT_RP', 'Revetement', 2, now())`);
  const act = (id: string, section: string | null, code: string, statut: string, debut: string | null) => sql(`INSERT INTO activites_chantier (id, "chantierId", "sectionId", "catalogueId", "debutLe", source, "constateParId", "statutValidation", "updatedAt")
    SELECT $1, 'C-1', $2, id, $4::timestamp, 'banc', 'u-rp', $3::"StatutValidation", now() FROM catalogue_activites_travaux WHERE code = $5`, id, section, statut, debut, code);
  await act("A-1", "S-INTER", "TERRASSEMENT_RP", "VALIDE", "2026-03-05");
  await act("A-2", "S-INTER", "REVETEMENT_RP", "A_VALIDER", null);
  await act("A-3", null, "TERRASSEMENT_RP", "A_CORRIGER", "2026-04-01");

  const ouvrage = (id: string, t: string, geom: string | null) => sql(`INSERT INTO ouvrages (id, nom, type, "regionId", "tronconId", geom, "updatedAt") VALUES ($1, $1, 'PONT', $2, $3, ${geom ?? "NULL"}, now())`, id, r1, t);
  await ouvrage("O-A", "T-A", `ST_SetSRID(ST_MakePoint(-13.595, 9.64), 4326)`);
  await ouvrage("O-SANS", "T-SANS", null);
  await ouvrage("O-B", "T-B", `ST_SetSRID(ST_MakePoint(-13.585, 9.64), 4326)`);

  await sql(`INSERT INTO reseau_national_imports (id, source, "dateReference", empreinte, "nbSections") VALUES ('I-1', 'RESEAU ROUTIER NATIONAL.xls', '2026-12-01', 'x', 1)`);
  await sql(`INSERT INTO reseau_national_sections (id, "importId", "ligneSource", route, rang, situation, correspondance, mention) VALUES ('RNS-1', 'I-1', 3, 'RN1', 2, 'RECONSTRUCTION_EN_COURS', 'EXACTE', 'Travaux en cours')`);

  // ---- carte des projets ----
  const tous = await carte.carteProjets({ regions: null, filtre: {}, zoom: 14 });
  const par = new Map(tous.projets.map((p: { id: string }) => [p.id, p]));
  verifier("les chantiers archives ne sont pas servis", !par.has("C-DEL") && tous.total === 3, tous.total);
  verifier("chantier sans geometrie propre : emprise = reunion de ses sections en vigueur", par.get("C-1")?.methodeEmprise === "SECTIONS" && par.get("C-1")?.geometrie !== null, par.get("C-1"));
  verifier("chantier avec geometrie propre : emprise = sa geometrie", par.get("C-2")?.methodeEmprise === "GEOMETRIE_CHANTIER");
  verifier("chantier dont aucune section n'est localisable : non place, compte dans nonLocalises", par.get("C-3")?.geometrie === null && par.get("C-3")?.methodeEmprise === null && tous.nonLocalises === 1, tous.nonLocalises);
  verifier("resume par etat et sections en vigueur", JSON.stringify(par.get("C-1")?.etatsActivites) === JSON.stringify({ A_VALIDER: 1, VALIDE: 1, A_CORRIGER: 1, REJETE: 0 }) && par.get("C-1")?.sectionsEnVigueur === 7, par.get("C-1"));
  verifier("aucun champ financier dans la reponse", !/SECRET|999999999/.test(JSON.stringify(tous)));
  const r2seul = await carte.carteProjets({ regions: [r2], filtre: {} });
  verifier("perimetre regional : un compte de la region 2 ne voit que C-2", r2seul.projets.length === 1 && r2seul.projets[0].id === "C-2" && r2seul.total === 1);
  verifier("perimetre vide : rien", (await carte.carteProjets({ regions: [], filtre: {} })).total === 0);
  const filtreType = await carte.carteProjets({ regions: null, filtre: { codes: ["REVETEMENT_RP"] } });
  verifier("filtre par type d'activite (SQL)", filtreType.projets.length === 1 && filtreType.projets[0].id === "C-1");
  const filtrePeriode = await carte.carteProjets({ regions: null, filtre: { du: new Date("2026-05-01"), au: new Date("2026-06-30") } });
  verifier("filtre de periode : aucune activite datee en mai-juin, l'activite non datee n'y entre pas", filtrePeriode.total === 0, filtrePeriode.total);
  const filtreMars = await carte.carteProjets({ regions: null, filtre: { du: new Date("2026-03-01"), au: new Date("2026-03-31"), statuts: ["VALIDE"] } });
  verifier("filtre de periode et de statut combines", filtreMars.total === 1);
  const page1 = await carte.carteProjets({ regions: null, filtre: {}, limite: 1 });
  verifier("borne : limite 1 sur 3 dit la troncature", page1.projets.length === 1 && page1.tronque === true && page1.total === 3);
  const national = await carte.carteProjets({ regions: null, filtre: {}, zoom: 6 });
  verifier("geometrie simplifiee au zoom national reste servie", national.projets.find((p: { id: string }) => p.id === "C-1")?.geometrie !== null);

  // ---- carte d'un projet ----
  const p1 = await carte.carteProjet({ id: "C-1", regions: null, filtre: {}, voitInventaire: true });
  const s = new Map<string, Section>(p1.sections.map((x: Section) => [x.id, x]));
  verifier("section retiree : absente de la carte du projet", !s.has("S-RETIREE") && p1.sections.length === 7, p1.sections.map((x: Section) => x.id));
  verifier("troncon entier : longueur du trace", proche(s.get("S-ENTIER")!.longueurM!, LA, 2), s.get("S-ENTIER")!.longueurM);
  verifier("intervalle 200-800 m : 600 m le long du trace", proche(s.get("S-INTER")!.longueurM!, 600, 2) && s.get("S-INTER")!.methode === "INTERVALLE", s.get("S-INTER")!.longueurM);
  verifier("portion 0-500 m : geometrie de la portion", proche(s.get("S-PORTION")!.longueurM!, 500, 2) && s.get("S-PORTION")!.methode === "PORTION", s.get("S-PORTION")!.longueurM);
  verifier("troncon sans trace : aucune geometrie, motif dit", s.get("S-SANS")!.geometrie === null && /pas de tracé/.test(s.get("S-SANS")!.sansGeometrie ?? ""));
  verifier("trace invalide : aucune geometrie, motif dit", s.get("S-INV")!.geometrie === null && /invalide/.test(s.get("S-INV")!.sansGeometrie ?? ""), s.get("S-INV"));
  verifier("fin au-dela du trace : ramenee a la fin ET signalee", s.get("S-HORS")!.bornesAuDelaDuTrace === true && proche(s.get("S-HORS")!.longueurM!, LA - 100, 2), s.get("S-HORS"));
  verifier("debut au-dela du trace : aucune geometrie (jamais un point invente), motif dit", s.get("S-DEBUT-HORS")!.geometrie === null && /au-delà du tracé/.test(s.get("S-DEBUT-HORS")!.sansGeometrie ?? ""));
  verifier("repere de section : un point sur la geometrie", s.get("S-INTER")!.repere?.type === "Point");
  verifier("activites par section, etats comptes separement", s.get("S-INTER")!.activites.length === 2 && s.get("S-INTER")!.etats.VALIDE === 1 && s.get("S-INTER")!.etats.A_VALIDER === 1);
  verifier("activite sans section : listee hors section, jamais perdue", p1.activitesHorsSection.length === 1 && p1.activitesHorsSection[0].id === "A-3");
  verifier("emprise propre absente : null (la carte dessine les sections)", p1.emprise === null);
  verifier("provenance inventaire du referentiel actif", p1.provenance.inventaire?.situation === "RECONSTRUCTION_EN_COURS" && p1.provenance.inventaire?.mention === "Travaux en cours", p1.provenance);
  verifier("aucun champ financier dans la carte du projet", !/SECRET|999999999/.test(JSON.stringify(p1)));
  const pFiltre = await carte.carteProjet({ id: "C-1", regions: null, filtre: { du: new Date("2026-01-01"), au: new Date("2026-12-31") }, voitInventaire: false });
  verifier("filtre de periode : la non datee ecartee et comptee ; inventaire masque sans le module", pFiltre.comptes.activitesNonDateesEcartees === 1 && pFiltre.provenance.inventaire === null);
  verifier("projet hors perimetre : null (404 a la route)", (await carte.carteProjet({ id: "C-1", regions: [r2], filtre: {}, voitInventaire: true })) === null);
  verifier("projet archive : null", (await carte.carteProjet({ id: "C-DEL", regions: null, filtre: {}, voitInventaire: true })) === null);

  // ---- ouvrages d'un projet ----
  const ov = await carte.ouvragesProjet({ id: "C-1", regions: null });
  const ids = ov.ouvrages.map((o: { id: string }) => o.id).sort();
  verifier("ouvrages : ceux du troncon principal et des troncons des sections en vigueur, pas ceux d'une section retiree", JSON.stringify(ids) === JSON.stringify(["O-A", "O-SANS"]), ids);
  verifier("ouvrage sans geometrie : servi non localise", ov.ouvrages.find((o: { id: string }) => o.id === "O-SANS")?.localise === false);

  // ---- fiche de section ----
  const fr = await carte.ficheSection({ id: "S-RETIREE", regions: null, voitInventaire: false });
  verifier("fiche d'une section retiree : lisible, marquee", fr?.section.retireLe !== null && fr?.section.motifRetrait === "banc");
  const fp = await carte.ficheSection({ id: "S-PORTION", regions: null, voitInventaire: true });
  verifier("fiche de section : portion homogene en contexte, chantier, provenance", fp?.portion?.id === "P-A" && fp?.chantier.id === "C-1" && fp?.inventaire?.reference === "RN1#2");
  verifier("fiche de section hors perimetre : null", (await carte.ficheSection({ id: "S-INTER", regions: [r2], voitInventaire: false })) === null);
  conclure();
}

main().catch((e) => { console.error(e); process.exitCode = 2; }).finally(async () => { await prisma.$disconnect(); await supprimerClone(ORIGINE!, NOM_CLONE); });
