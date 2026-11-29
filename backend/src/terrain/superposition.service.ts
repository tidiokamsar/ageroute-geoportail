/**
 * Superposition d'affichage : le « constate », jamais l'officiel (lot F1).
 *
 * LECTURE SEULE, reservee aux comptes internes (module `inspections`). Ce service ne modifie rien, et AUCUN calcul ne le lit : l'API
 * publique, le RCI, la programmation, les KPI, les exports et les rapports bailleur lisent les colonnes officielles
 * (`securite/non-contamination.test.ts` le verifie par le code source, le banc `mises-a-jour-terrain.integration.mts` par les
 * reponses).
 *
 * `GET /api/troncons/geo` (`listGeo`) n'est PAS modifie : il alimente l'API publique, et son contrat ne change pas. La superposition
 * est une route voisine, que l'interface appelle en plus et dessine par-dessus.
 */

import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { choisirConstatAffiche, diagnosticReleve, TYPE_DE_RELEVE, type Champ, type Emprise } from "./regles";
import { cleCible, fraicheurPour, lirePropositionsEnAttente, lireTraces } from "./mises-a-jour.service";
import { provenancesDepuis, type ProvenanceOfficielle, type TraceEtat } from "./traces.noyau";

export interface ConstatAffiche {
  miseAJourId: string;
  champ: Champ;
  valeurOfficielle: string | null;
  valeurConstatee: string;
  constateLe: string;
  /** `null` pour un compte qui n'a ni la gestion ni la paternite du releve (revue F1, m3) : la valeur et la date restent visibles. */
  constatePar: { id: string; nom: string } | null;
  source: { type: string; id: string | null };
  validation: "A_VALIDER";
  autresPropositions: number;
}

export interface CibleLue {
  entityType: "Troncon" | "Ouvrage";
  id: string;
  /** Valeurs officielles COURANTES des champs proposables. */
  officiel: Partial<Record<Champ, string | null>>;
}

const TYPE_DE_RELEVE_EN_MAJUSCULES = (t: string) => t.toUpperCase();

/**
 * Le constat affiche de chaque champ de chaque cible : les propositions A_VALIDER non perimees, la plus recente par date de constat
 * (regle `choisirConstatAffiche`). Trois requetes EN PARALLELE quel que soit le nombre de cibles (deux si l'appelant fournit `traces`,
 * qu'il lit aussi pour la provenance).
 */
export async function constatsAffiches(
  cibles: readonly CibleLue[],
  voir: { gestion: boolean; userId: string },
  traces?: Promise<TraceEtat[]>,
): Promise<Map<string, Partial<Record<Champ, ConstatAffiche>>>> {
  const sortie = new Map<string, Partial<Record<Champ, ConstatAffiche>>>();
  if (cibles.length === 0) return sortie;

  const [propositions, fraicheur] = await Promise.all([
    lirePropositionsEnAttente(prisma, cibles),
    fraicheurPour(prisma, cibles.flatMap((c) => Object.keys(c.officiel).map((champ) => ({ entityType: c.entityType, id: c.id, champ }))), traces),
  ]);
  // Un constat dont le releve a ete rejete, supprime ou rattache ailleurs ne s'affiche plus : meme regle que la validation (409).
  const retenues = propositions.filter((p) => diagnosticReleve(p.releve, p.entityType === "Ouvrage" ? "OUVRAGE" : "TRONCON", (p.tronconId ?? p.ouvrageId) as string).retenu);
  if (retenues.length === 0) return sortie;

  const parCle = new Map<string, { entityType: string; id: string; champ: string; liste: typeof propositions }>();
  for (const p of retenues) {
    const id = (p.tronconId ?? p.ouvrageId) as string;
    const cle = cleCible(p.entityType, id, p.champ);
    (parCle.get(cle) ?? parCle.set(cle, { entityType: p.entityType, id, champ: p.champ, liste: [] }).get(cle)!).liste.push(p);
  }

  const officiels = new Map(cibles.map((c) => [`${c.entityType}:${c.id}`, c.officiel]));
  for (const [cle, { entityType, id, champ, liste }] of parCle) {
    const choix = choisirConstatAffiche(
      liste.map((p) => ({ id: p.id, valeur: p.valeurProposee, constateLe: p.constateLe, creeLe: p.createdAt, releve: TYPE_DE_RELEVE[p.releveType] ?? "OBSERVATION" })),
      fraicheur.get(cle) ?? { valideeRecente: null, officielObserve: null },
    );
    if (!choix.affiche) continue;
    const p = liste.find((x) => x.id === choix.affiche!.id)!;
    const entree = sortie.get(`${entityType}:${id}`) ?? {};
    entree[champ as Champ] = {
      miseAJourId: p.id,
      champ: champ as Champ,
      valeurOfficielle: officiels.get(`${entityType}:${id}`)?.[champ as Champ] ?? null,
      valeurConstatee: p.valeurProposee,
      constateLe: p.constateLe.toISOString(),
      constatePar: voir.gestion || p.auteurId === voir.userId ? { id: p.auteurId, nom: p.auteurNom } : null,
      source: { type: TYPE_DE_RELEVE_EN_MAJUSCULES(p.releveType), id: voir.gestion || p.auteurId === voir.userId ? p.releveId : null },
      validation: "A_VALIDER",
      autresPropositions: choix.autres,
    };
    sortie.set(`${entityType}:${id}`, entree);
  }
  return sortie;
}

// ------------------------------------------------------------------ la route de superposition

export interface ElementSuperpose {
  entite: "TRONCON" | "OUVRAGE";
  id: string;
  code: string | null;
  nom: string;
  regionId: number;
  etatOfficiel: string;
  etatConstate: string | null;
  constateNonValide: true;
  /** D'ou vient la valeur officielle de l'etat (inspection non validee, mise a jour validee, decision de corridor...). */
  etatOfficielProvenance: ProvenanceOfficielle | null;
  champs: { etat: ConstatAffiche | null; revetement: ConstatAffiche | null };
}

export interface OptionsSuperposition {
  /** `null` : compte national. */
  regions: readonly number[] | null;
  regionId?: number;
  emprise?: Emprise;
  limite: number;
  /** Curseur : derniere cle (`entityType`, `id`) rendue. */
  apres?: { entityType: string; id: string };
  /** Compte qui lit : ce qui identifie l'auteur d'un constat lui est reserve, ou aux responsables. */
  voir: { gestion: boolean; userId: string };
}

const regionsSql = (regions: readonly number[]) => Prisma.sql`ANY(${regions.map(String)}::text[]::int[])`;

/**
 * Les cibles qui portent AU MOINS UNE proposition A_VALIDER, filtrees par region et emprise DANS la requete, triees par cle
 * (type, identifiant) pour un curseur stable. Une cible dont toutes les propositions sont perimees n'apparait pas dans la reponse :
 * une page peut donc compter moins d'elements que `limite` alors que `suivant` est rendu.
 */
export async function superposition(options: OptionsSuperposition): Promise<{ elements: ElementSuperpose[]; suivant: string | null }> {
  const filtreRegion = (alias: string) => Prisma.sql`${options.regions === null ? Prisma.sql`TRUE` : Prisma.sql`${Prisma.raw(alias)}."regionId" = ${regionsSql(options.regions)}`}
    AND ${options.regionId === undefined ? Prisma.sql`TRUE` : Prisma.sql`${Prisma.raw(alias)}."regionId" = ${options.regionId}`}`;
  const e = options.emprise;
  const enveloppe = e ? Prisma.sql`ST_MakeEnvelope(${e.ouest}::float8, ${e.sud}::float8, ${e.est}::float8, ${e.nord}::float8, 4326)` : null;
  const apres = options.apres ? Prisma.sql`WHERE ("entityType", "cibleId") > (${options.apres.entityType}, ${options.apres.id})` : Prisma.empty;

  const cles = await prisma.$queryRaw<Array<{ entityType: string; cibleId: string }>>`
    WITH cibles AS (
      SELECT DISTINCT 'Troncon'::text AS "entityType", m."tronconId" AS "cibleId"
        FROM "mises_a_jour_terrain" m JOIN "troncons" t ON t."id" = m."tronconId"
       WHERE m."statut" = 'A_VALIDER' AND t."deletedAt" IS NULL AND ${filtreRegion("t")}
         AND ${enveloppe ? Prisma.sql`t."geom" IS NOT NULL AND ST_Intersects(t."geom", ${enveloppe})` : Prisma.sql`TRUE`}
      UNION ALL
      SELECT DISTINCT 'Ouvrage'::text, m."ouvrageId"
        FROM "mises_a_jour_terrain" m JOIN "ouvrages" o ON o."id" = m."ouvrageId"
       WHERE m."statut" = 'A_VALIDER' AND o."deletedAt" IS NULL AND ${filtreRegion("o")}
         AND ${enveloppe ? Prisma.sql`o."geom" IS NOT NULL AND ST_Intersects(o."geom", ${enveloppe})` : Prisma.sql`TRUE`}
    )
    SELECT "entityType", "cibleId" FROM cibles ${apres}
     ORDER BY "entityType", "cibleId" LIMIT ${options.limite + 1}`;
  const page = cles.slice(0, options.limite);
  const suivant = cles.length > options.limite ? JSON.stringify({ e: page[page.length - 1].entityType, id: page[page.length - 1].cibleId }) : null;
  if (page.length === 0) return { elements: [], suivant: null };

  const idsT = page.filter((c) => c.entityType === "Troncon").map((c) => c.cibleId);
  const idsO = page.filter((c) => c.entityType === "Ouvrage").map((c) => c.cibleId);
  const [troncons, ouvrages] = await Promise.all([
    idsT.length ? prisma.troncon.findMany({ where: { id: { in: idsT } }, select: { id: true, code: true, nom: true, regionId: true, etat: true, revetement: true } }) : [],
    idsO.length ? prisma.ouvrage.findMany({ where: { id: { in: idsO } }, select: { id: true, code: true, nom: true, regionId: true, etat: true } }) : [],
  ]);
  const lues: CibleLue[] = [
    ...troncons.map((t): CibleLue => ({ entityType: "Troncon", id: t.id, officiel: { etat: t.etat, revetement: t.revetement } })),
    ...ouvrages.map((o): CibleLue => ({ entityType: "Ouvrage", id: o.id, officiel: { etat: o.etat } })),
  ];
  // Une seule lecture des traces, pour la fraicheur des constats ET la provenance de la valeur officielle.
  const traces = lireTraces(prisma, lues);
  const [constats, lignesTraces] = await Promise.all([constatsAffiches(lues, options.voir, traces), traces]);
  const provenances = provenancesDepuis(lignesTraces);

  const elements: ElementSuperpose[] = [];
  for (const c of page) {
    const entree = constats.get(`${c.entityType}:${c.cibleId}`);
    if (!entree || (!entree.etat && !entree.revetement)) continue;
    if (c.entityType === "Troncon") {
      const t = troncons.find((x) => x.id === c.cibleId);
      if (!t) continue;
      elements.push({ entite: "TRONCON", id: t.id, code: t.code, nom: t.nom, regionId: t.regionId, etatOfficiel: t.etat, etatConstate: entree.etat?.valeurConstatee ?? null, constateNonValide: true, etatOfficielProvenance: provenances.get(`Troncon:${t.id}`) ?? null, champs: { etat: entree.etat ?? null, revetement: entree.revetement ?? null } });
    } else {
      const o = ouvrages.find((x) => x.id === c.cibleId);
      if (!o) continue;
      elements.push({ entite: "OUVRAGE", id: o.id, code: o.code, nom: o.nom, regionId: o.regionId, etatOfficiel: o.etat, etatConstate: entree.etat?.valeurConstatee ?? null, constateNonValide: true, etatOfficielProvenance: provenances.get(`Ouvrage:${o.id}`) ?? null, champs: { etat: entree.etat ?? null, revetement: null } });
    }
  }
  return { elements, suivant: suivant ? Buffer.from(suivant, "utf8").toString("base64url") : null };
}

/** Decode le curseur de la superposition ; `null` si forge. */
export function decoderCurseurCible(texte: string): { entityType: string; id: string } | null {
  try {
    if (texte.length > 256) return null;
    const v = JSON.parse(Buffer.from(texte, "base64url").toString("utf8")) as Record<string, unknown>;
    if ((v.e !== "Troncon" && v.e !== "Ouvrage") || typeof v.id !== "string" || v.id.length === 0 || v.id.length > 128) return null;
    return { entityType: v.e, id: v.id };
  } catch {
    return null;
  }
}
