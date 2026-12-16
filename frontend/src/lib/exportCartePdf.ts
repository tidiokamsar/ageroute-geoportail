import { jsPDF } from "jspdf";
import { SITUATIONS, STYLE_SITUATION, type FiltresReseau, type SectionReseau, type Situation } from "./reseauNational";

/**
 * Carte PDF du reseau routier national (mandat du 14/12/2026, lot 6) : une mise en page cartographique VECTORIELLE, pas une
 * capture d'ecran.
 *
 * Deux temps :
 *   1. `composerPage` calcule un PLAN de page (primitives en millimetres : traits, rectangles, polygones, textes, image), en fonctions
 *      pures et testables : projection, emprise, echelle graphique, legende, pied de page ;
 *   2. deux rendus minces de ce plan : jsPDF pour le fichier (`rendrePdf`), Canvas2D pour l'apercu (`rendreApercu`). L'apercu est donc
 *      l'image de la page generee, trait pour trait, sans pdf.js.
 *
 * Pas de tuiles de fond : le fond est le reseau classe du referentiel BDRI (`/troncons/geo`), dessine en gris. Rien n'est soumis a la
 * licence d'un fournisseur de fond de carte ; le pied de page le dit.
 */

// --------------------------------------------------------------------------------------------------------------------------------
// Emprises et projection
// --------------------------------------------------------------------------------------------------------------------------------

/** Emprise geographique en degres WGS 84. */
export interface Emprise { ouest: number; sud: number; est: number; nord: number }

/** Guinee entiere, avec une petite marge (frontieres : environ 15,08 W a 7,64 W, 7,19 N a 12,67 N). */
export const EMPRISE_GUINEE: Emprise = { ouest: -15.25, sud: 7.05, est: -7.5, nord: 12.8 };

/** Kilometres par degre de latitude (sphere moyenne). */
export const KM_PAR_DEGRE = 111.32;

/** Plus petite emprise acceptee (en degres) : un point seul ou une ligne droite gardent un cadre lisible (environ 2 km). */
const COTE_MIN_DEG = 0.02;

/** Emprise englobant des lignes [lon, lat], ou null s'il n'y a aucun point valide. */
export function empriseDesLignes(lignes: readonly (readonly (readonly number[])[])[]): Emprise | null {
  let ouest = Infinity, sud = Infinity, est = -Infinity, nord = -Infinity;
  for (const ligne of lignes) {
    for (const p of ligne) {
      const [lon, lat] = p;
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      if (lon < ouest) ouest = lon;
      if (lon > est) est = lon;
      if (lat < sud) sud = lat;
      if (lat > nord) nord = lat;
    }
  }
  return Number.isFinite(ouest) ? { ouest, sud, est, nord } : null;
}

/** Emprise elargie de `ratio` de chaque cote, et portee au cote minimal si elle est degeneree (un point, une ligne meridienne). */
export function elargirEmprise(e: Emprise, ratio = 0.06): Emprise {
  const dLon = Math.max(e.est - e.ouest, COTE_MIN_DEG);
  const dLat = Math.max(e.nord - e.sud, COTE_MIN_DEG);
  const cLon = (e.ouest + e.est) / 2, cLat = (e.sud + e.nord) / 2;
  return {
    ouest: cLon - (dLon / 2) * (1 + 2 * ratio), est: cLon + (dLon / 2) * (1 + 2 * ratio),
    sud: cLat - (dLat / 2) * (1 + 2 * ratio), nord: cLat + (dLat / 2) * (1 + 2 * ratio),
  };
}

/**
 * Emprise affichee par une carte Leaflet (Web Mercator, tuiles de 256 px) d'apres son centre, son zoom et sa taille en pixels. Sert
 * au mode « carte actuelle » : la barre d'outils est hors de `MapContainer` et n'a pas acces a `map.getBounds()`.
 */
export function empriseDepuisVue(centre: readonly [number, number], zoom: number, largeurPx: number, hauteurPx: number): Emprise {
  const monde = 256 * 2 ** zoom;
  const versX = (lon: number) => ((lon + 180) / 360) * monde;
  const versY = (lat: number) => {
    const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
    return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * monde;
  };
  const versLon = (x: number) => (x / monde) * 360 - 180;
  const versLat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / monde))) * 180) / Math.PI;
  const [lat, lon] = centre;
  const cx = versX(lon), cy = versY(lat);
  return {
    ouest: versLon(cx - largeurPx / 2), est: versLon(cx + largeurPx / 2),
    nord: versLat(cy - hauteurPx / 2), sud: versLat(cy + hauteurPx / 2),
  };
}

export interface Cadre { x: number; y: number; largeur: number; hauteur: number }

export interface Projection {
  /** [lon, lat] vers [x, y] en millimetres sur la page (y vers le bas). */
  projeter: (p: readonly number[]) => [number, number];
  /** Millimetres de page par kilometre au sol (au parallele moyen). */
  mmParKm: number;
  /** Emprise reellement couverte par le cadre (plus large que la demande dans un sens, l'emprise etant inscrite sans deformation). */
  visible: Emprise;
}

/**
 * Projection equirectangulaire corrigee du cosinus de la latitude moyenne : x = lon * cos(phi0), y = lat. A l'echelle de la Guinee
 * (7 a 13 degres N), l'ecart d'echelle entre le nord et le sud du pays reste sous 2 % : suffisant pour une carte de situation. L'emprise
 * est inscrite dans le cadre (meme echelle en x et en y) et centree.
 */
export function creerProjection(e: Emprise, cadre: Cadre): Projection {
  const emprise = elargirEmprise(e, 0);
  const latC = (emprise.sud + emprise.nord) / 2, lonC = (emprise.ouest + emprise.est) / 2;
  const k = Math.cos((latC * Math.PI) / 180);
  const s = Math.min(cadre.largeur / ((emprise.est - emprise.ouest) * k), cadre.hauteur / (emprise.nord - emprise.sud));
  const cx = cadre.x + cadre.largeur / 2, cy = cadre.y + cadre.hauteur / 2;
  const demiLon = cadre.largeur / 2 / (s * k), demiLat = cadre.hauteur / 2 / s;
  return {
    projeter: ([lon, lat]) => [cx + (lon - lonC) * k * s, cy - (lat - latC) * s],
    mmParKm: s / KM_PAR_DEGRE,
    visible: { ouest: lonC - demiLon, est: lonC + demiLon, sud: latC - demiLat, nord: latC + demiLat },
  };
}

/** Points espaces d'au moins `toleranceMm` (le premier et le dernier sont toujours gardes). */
export function decimer(points: readonly [number, number][], toleranceMm: number): [number, number][] {
  if (points.length <= 2 || toleranceMm <= 0) return points.slice();
  const sortie: [number, number][] = [points[0]];
  let [px, py] = points[0];
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    if (Math.hypot(x - px, y - py) >= toleranceMm) { sortie.push(points[i]); px = x; py = y; }
  }
  sortie.push(points[points.length - 1]);
  return sortie;
}

// --------------------------------------------------------------------------------------------------------------------------------
// Echelle graphique, legende, textes
// --------------------------------------------------------------------------------------------------------------------------------

export interface EchelleGraphique {
  /** Longueur totale representee, en km (1, 2 ou 5 fois une puissance de 10). */
  km: number;
  longueurMm: number;
  /** Graduations en km, de 0 a `km`. */
  graduations: number[];
}

/** La plus longue echelle « ronde » (1, 2, 5 x 10^n km) qui tient dans `largeurMaxMm`. */
export function echelleGraphique(mmParKm: number, largeurMaxMm: number): EchelleGraphique {
  const kmMax = largeurMaxMm / mmParKm;
  const puissance = 10 ** Math.floor(Math.log10(kmMax));
  const tete = [5, 2, 1].find((t) => t * puissance <= kmMax * (1 + 1e-9)) ?? 1;
  const km = tete * puissance;
  const parts = tete === 5 ? 5 : 4;
  const graduations = Array.from({ length: parts + 1 }, (_, i) => Number(((km * i) / parts).toPrecision(12)));
  return { km, longueurMm: km * mmParKm, graduations };
}

export interface EntreeLegende { situation: Situation; libelle: string; couleur: string; tirets?: number[]; sections: number }

/** Conversion des tirets de la carte (pixels, « 6 4 ») en millimetres de page. */
export function tiretsMm(tirets: string | undefined): number[] | undefined {
  if (!tirets) return undefined;
  const v = tirets.split(/\s+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
  return v.length ? v.map((n) => Math.round(n * 0.3 * 100) / 100) : undefined;
}

/** Legende dynamique : seulement les situations PRESENTES parmi les sections dessinees, dans l'ordre de la charte. */
export function legendeSituations(sections: readonly Pick<SectionReseau, "situation">[]): EntreeLegende[] {
  const n = new Map<Situation, number>();
  for (const s of sections) n.set(s.situation, (n.get(s.situation) ?? 0) + 1);
  return SITUATIONS.filter((s) => n.has(s)).map((s) => ({
    situation: s, libelle: STYLE_SITUATION[s].libelle, couleur: STYLE_SITUATION[s].couleur,
    tirets: tiretsMm(STYLE_SITUATION[s].tirets), sections: n.get(s) ?? 0,
  }));
}

/**
 * Texte compatible avec les polices standard de jsPDF (codage WinAnsi). `toLocaleString("fr-FR")` emet des espaces fines insecables
 * (U+202F) qui sortiraient en caracteres parasites ; les guillemets et apostrophes typographiques, les points de suspension et les
 * tirets longs sont ramenes a leur forme simple ; tout caractere hors Latin-1 devient « ? ».
 */
export function nettoyerTexte(s: string): string {
  return s
    .replace(/[    ]/g, " ")
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/[–—]/g, "-")
    .replace(/œ/g, "oe").replace(/Œ/g, "OE")
    .replace(/[^\x20-\x7e -ÿ]/g, "?");
}

/** Nombre a la francaise sans espace insecable : 7536.5 -> « 7 536,5 ». */
export function formaterNombre(n: number, decimales = 0): string {
  const [ent, dec] = Math.abs(n).toFixed(decimales).split(".");
  const groupes = ent.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${n < 0 ? "-" : ""}${groupes}${dec ? `,${dec}` : ""}`;
}

const deux = (n: number) => String(n).padStart(2, "0");
export const formaterDate = (d: Date) => `${deux(d.getDate())}/${deux(d.getMonth() + 1)}/${d.getFullYear()}`;
export const formaterDateHeure = (d: Date) => `${formaterDate(d)} à ${deux(d.getHours())} h ${deux(d.getMinutes())}`;

/** « 2026-12-14 » ou un ISO complet -> « 14/12/2026 » ; une valeur illisible est rendue telle quelle. */
export function formaterDateReference(iso: string | null | undefined): string {
  if (!iso) return "non renseignée";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

/** Coupe un texte en lignes d'au plus `maxCar` caracteres (coupure aux espaces ; un mot trop long est coupe net). */
export function couperTexte(texte: string, maxCar: number): string[] {
  const lignes: string[] = [];
  let courante = "";
  for (const mot of texte.split(/\s+/).filter(Boolean)) {
    let m = mot;
    while (m.length > maxCar) {
      if (courante) { lignes.push(courante); courante = ""; }
      lignes.push(m.slice(0, maxCar));
      m = m.slice(maxCar);
    }
    if (!courante) courante = m;
    else if (courante.length + 1 + m.length <= maxCar) courante += ` ${m}`;
    else { lignes.push(courante); courante = m; }
  }
  if (courante) lignes.push(courante);
  return lignes;
}

/** Largeur moyenne d'un caractere Helvetica, en millimetres, pour une taille en points (environ 0,5 em). */
const largeurCar = (taillePt: number) => taillePt * 0.3528 * 0.5;

// --------------------------------------------------------------------------------------------------------------------------------
// Modeles, modes, formats
// --------------------------------------------------------------------------------------------------------------------------------

export type FormatPage = "A4_PORTRAIT" | "A4_PAYSAGE" | "A3_PAYSAGE";
export const FORMATS: Record<FormatPage, { libelle: string; largeurMm: number; hauteurMm: number; papier: "a4" | "a3"; orientation: "portrait" | "landscape" }> = {
  A4_PORTRAIT: { libelle: "A4 portrait", largeurMm: 210, hauteurMm: 297, papier: "a4", orientation: "portrait" },
  A4_PAYSAGE: { libelle: "A4 paysage", largeurMm: 297, hauteurMm: 210, papier: "a4", orientation: "landscape" },
  A3_PAYSAGE: { libelle: "A3 paysage", largeurMm: 420, hauteurMm: 297, papier: "a3", orientation: "landscape" },
};

/**
 * Sur une page vectorielle, la « resolution » ne regle pas des pixels de carte : elle regle la finesse du trace (les sommets plus
 * proches que la tolerance sont omis), la definition du logo et celle de l'apercu.
 */
export type Resolution = "NORMALE" | "HAUTE";
export const RESOLUTIONS: Record<Resolution, { libelle: string; toleranceMm: number; pxParMm: number }> = {
  NORMALE: { libelle: "Normale (fichier léger)", toleranceMm: 0.25, pxParMm: 4 },
  HAUTE: { libelle: "Haute (tracé détaillé)", toleranceMm: 0.05, pxParMm: 8 },
};

export type ModeCarte = "ACTUELLE" | "NATIONALE" | "PERSONNALISEE";
export type Coloration = "situation" | "route";
export type CleModele = "GENERALE" | "TRAVAUX" | "ROUTES_NATIONALES" | "CONSTRUCTION" | "RECONSTRUCTION" | "MARCHES" | "PROJETS" | "REGION";

export interface Modele {
  cle: CleModele;
  libelle: string;
  titre: string;
  sousTitre: string;
  situations?: Situation[];
  coloration: Coloration;
  /** `national` : toute la Guinee ; `sections` : cadre sur les sections retenues. */
  cadrage: "national" | "sections";
}

export const MODELES: Modele[] = [
  { cle: "GENERALE", libelle: "Carte routière générale", titre: "Carte routière générale de la Guinée", sousTitre: "Réseau routier national et situation des travaux", coloration: "situation", cadrage: "national" },
  { cle: "TRAVAUX", libelle: "Travaux en cours et prévus", titre: "Travaux sur le réseau routier national", sousTitre: "Construction, reconstruction, marchés attribués et projets", situations: ["CONSTRUCTION_EN_COURS", "RECONSTRUCTION_EN_COURS", "MARCHE_ATTRIBUE", "EN_PROJET"], coloration: "situation", cadrage: "national" },
  { cle: "ROUTES_NATIONALES", libelle: "Routes nationales", titre: "Routes nationales de la Guinée", sousTitre: "Sections du réseau routier national par route", coloration: "route", cadrage: "national" },
  { cle: "CONSTRUCTION", libelle: "Sections en construction", titre: "Sections en construction", sousTitre: "Réseau routier national : travaux de construction en cours", situations: ["CONSTRUCTION_EN_COURS"], coloration: "situation", cadrage: "national" },
  { cle: "RECONSTRUCTION", libelle: "Sections en reconstruction", titre: "Sections en reconstruction", sousTitre: "Réseau routier national : travaux de reconstruction en cours", situations: ["RECONSTRUCTION_EN_COURS"], coloration: "situation", cadrage: "national" },
  { cle: "MARCHES", libelle: "Marchés attribués", titre: "Marchés attribués, travaux non démarrés", sousTitre: "Réseau routier national", situations: ["MARCHE_ATTRIBUE"], coloration: "situation", cadrage: "national" },
  { cle: "PROJETS", libelle: "Projets", titre: "Sections en projet", sousTitre: "Réseau routier national", situations: ["EN_PROJET"], coloration: "situation", cadrage: "national" },
  { cle: "REGION", libelle: "Par région", titre: "Réseau routier national", sousTitre: "Situation des travaux", coloration: "situation", cadrage: "sections" },
];

export const modele = (cle: CleModele) => MODELES.find((m) => m.cle === cle) ?? MODELES[0];

export interface RegionRef { id: number; nom: string }

export interface ParametresCarte {
  mode: ModeCarte;
  /** Filtres de la couche affichee (modes « actuelle » et « nationale »). */
  filtresCourants?: FiltresReseau;
  /** Emprise de la vue affichee (mode « actuelle »). */
  empriseVue?: Emprise | null;
  cleModele?: CleModele;
  region?: RegionRef | null;
}

export interface CarteResolue {
  filtres: FiltresReseau;
  cadrage: { type: "emprise"; emprise: Emprise } | { type: "sections" };
  coloration: Coloration;
  titre: string;
  sousTitre: string;
  /** Ce que montre la carte, en clair (pour le cartouche « Perimetre »). */
  perimetre: string;
}

/** Les filtres de la couche, dits en clair. */
export function decrireFiltres(f: FiltresReseau, regions: readonly RegionRef[] = []): string[] {
  const d: string[] = [];
  if (f.situation?.length) d.push(`situations : ${f.situation.map((s) => STYLE_SITUATION[s].libelle.toLowerCase()).join(", ")}`);
  if (f.correspondance?.length) d.push(`correspondance : ${f.correspondance.map((c) => c.toLowerCase().replace(/_/g, " ")).join(", ")}`);
  if (f.route) d.push(`route ${f.route}`);
  if (f.region) d.push(`région ${regions.find((r) => r.id === f.region)?.nom ?? `n° ${f.region}`}`);
  if (f.revetement) d.push(f.revetement === "RB" ? "revêtement : bitumé (RB)" : "revêtement : en terre (RT)");
  if (f.recherche && f.recherche.trim().length >= 2) d.push(`recherche « ${f.recherche.trim()} »`);
  return d;
}

/** Ce qu'il faut charger et comment cadrer, d'apres le mode et le modele choisis. Fonction pure. */
export function resoudreCarte(p: ParametresCarte, regions: readonly RegionRef[] = []): CarteResolue {
  if (p.mode === "ACTUELLE" || p.mode === "NATIONALE") {
    const filtres = { ...(p.filtresCourants ?? {}) };
    const desc = decrireFiltres(filtres, regions);
    const emprise = p.mode === "ACTUELLE" && p.empriseVue ? p.empriseVue : EMPRISE_GUINEE;
    const zone = p.mode === "ACTUELLE" && p.empriseVue ? "emprise affichée à l'écran" : "Guinée entière";
    return {
      filtres, cadrage: { type: "emprise", emprise }, coloration: "situation",
      titre: p.mode === "ACTUELLE" ? "Réseau routier national : vue courante" : "Réseau routier national de la Guinée",
      sousTitre: "Situation des routes et des travaux",
      perimetre: `Cadrage : ${zone}. Sections : ${desc.length ? desc.join(" ; ") : "toutes (aucun filtre)"}.`,
    };
  }
  const m = modele(p.cleModele ?? "GENERALE");
  const filtres: FiltresReseau = {};
  if (m.situations) filtres.situation = [...m.situations];
  // Une region peut cadrer n'importe quel modele (travaux d'une region, reseau d'une region...).
  if (p.region) {
    filtres.region = p.region.id;
    const descR = decrireFiltres({ situation: filtres.situation }, regions);
    return {
      filtres, cadrage: { type: "sections" }, coloration: m.coloration,
      titre: m.cle === "REGION" ? `Réseau routier national : région de ${p.region.nom}` : `${m.titre} : région de ${p.region.nom}`,
      sousTitre: m.sousTitre,
      perimetre: `Cadrage : sections de la région de ${p.region.nom}. Sections : ${descR.length ? descR.join(" ; ") : "toutes celles qui traversent la région"}.`,
    };
  }
  const desc = decrireFiltres(filtres, regions);
  return {
    filtres, cadrage: m.cadrage === "sections" ? { type: "sections" } : { type: "emprise", emprise: EMPRISE_GUINEE }, coloration: m.coloration,
    titre: m.titre, sousTitre: m.sousTitre,
    perimetre: `Cadrage : Guinée entière. Sections : ${desc.length ? desc.join(" ; ") : "toutes"}.`,
  };
}

// --------------------------------------------------------------------------------------------------------------------------------
// Plan de page
// --------------------------------------------------------------------------------------------------------------------------------

export type Primitive =
  | { t: "rect"; x: number; y: number; l: number; h: number; trait?: string; epaisseur?: number; remplissage?: string }
  | { t: "ligne"; points: [number, number][]; couleur: string; epaisseur: number; tirets?: number[] }
  | { t: "polygone"; points: [number, number][]; remplissage?: string; trait?: string; epaisseur?: number }
  | { t: "texte"; x: number; y: number; texte: string; taillePt: number; gras?: boolean; couleur?: string; align?: "left" | "center" | "right" }
  | { t: "image"; dataUrl: string; x: number; y: number; l: number; h: number }
  | { t: "cercle"; x: number; y: number; r: number; remplissage: string; trait?: string; epaisseur?: number }
  | { t: "clipDebut"; x: number; y: number; l: number; h: number }
  | { t: "clipFin" };

/** Un troncon du fond (reseau classe) : sa classe et ses lignes [lon, lat]. */
export interface TronconFond { classe: string; lignes: number[][][] }

export interface Logo { dataUrl: string; /** largeur / hauteur */ ratio: number }

export interface EntreePage {
  format: FormatPage;
  resolution: Resolution;
  titre: string;
  sousTitre: string;
  perimetre: string;
  dateReference: string | null;
  genereLe: Date;
  coloration: Coloration;
  cadrage: CarteResolue["cadrage"];
  sections: readonly SectionReseau[];
  troncons: readonly TronconFond[];
  logo?: Logo | null;
  /** Mode « carte actuelle » : la carte telle qu'affichee a l'ecran (image), a la place du dessin vectoriel des sections. */
  vueEcran?: VueEcran | null;
}

/** Entree de legende de la vue capturee : ce que montrent les couches cochees a l'ecran. */
export interface EntreeLegendeVue { libelle: string; couleur: string; forme: "ligne" | "point"; tirets?: number[] }

/** Capture de la carte affichee (sans le volet ni les boutons), avec ce qu'il faut pour l'echelle et la legende. */
export interface VueEcran {
  dataUrl: string;
  /** Taille de la carte a l'ecran, en pixels CSS (pas ceux de l'image, qui peut etre agrandie). */
  largeurPx: number;
  hauteurPx: number;
  zoom: number;
  latCentre: number;
  legende: EntreeLegendeVue[];
  /** Attribution du fond de tuiles, obligatoire des que le fond figure sur le document. */
  attribution: string;
}

/** Metres par pixel CSS d'une carte Leaflet (Web Mercator, tuiles de 256 px) a ce zoom et cette latitude. */
export function metresParPixel(zoom: number, lat: number): number {
  return (40_075_016.686 * Math.cos((lat * Math.PI) / 180)) / (256 * 2 ** zoom);
}

export interface PlanPage {
  largeurMm: number;
  hauteurMm: number;
  primitives: Primitive[];
  legende: EntreeLegende[];
  echelle: EchelleGraphique;
  emprise: Emprise;
  sectionsDessinees: number;
  sectionsSansGeometrie: number;
  pied: { sources: string; fond: string; pagination: string };
}

export const COULEUR_FOND = "#b4b9c0";
export const COULEUR_ROUTE = "#8b1e1e";
const NAVY = "#1a2942";
const GRIS_TEXTE = "#4b5563";
const EPAISSEUR_FOND: Record<string, number> = { RN: 0.45, RR: 0.35, RU: 0.3, PISTE: 0.22 };
const EPAISSEUR_SECTION = 0.95;

export const TEXTE_FOND = "Fond vectoriel : tronçons du réseau routier classé d'AGEROUTE Guinée.";
/** Producteur du document, tel que l'agence le signe (demande du 15/12/2026). */
export const PRODUCTEUR = "Service Digital et Moyens Informatiques (SDMI), AGEROUTE Guinée";

export const texteSources = (dateReference: string | null) =>
  `Sources : AGEROUTE Guinée (inventaire du réseau routier national, date de référence ${formaterDateReference(dateReference)}).`;

function lignesSection(s: SectionReseau): number[][][] {
  return s.geometrie?.coordinates ?? [];
}

function horsCadre(pts: readonly [number, number][], c: Cadre): boolean {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < c.x || x0 > c.x + c.largeur || y1 < c.y || y0 > c.y + c.hauteur;
}

/** Emprise de cadrage finale : celle demandee, ou celle des sections (repli : la Guinee). */
export function empriseDeCadrage(cadrage: CarteResolue["cadrage"], sections: readonly SectionReseau[]): Emprise {
  if (cadrage.type === "emprise") return cadrage.emprise;
  const e = empriseDesLignes(sections.flatMap(lignesSection));
  return e ? elargirEmprise(e, 0.08) : EMPRISE_GUINEE;
}

/** Ordre de dessin : les situations les plus importantes en dernier (au-dessus). */
const ORDRE_DESSIN = [...SITUATIONS].reverse();

export function composerPage(e: EntreePage): PlanPage {
  const f = FORMATS[e.format];
  const W = f.largeurMm, H = f.hauteurMm;
  const M = 10;
  const paysage = W > H;
  const tol = RESOLUTIONS[e.resolution].toleranceMm;
  const p: Primitive[] = [];

  // Bandeau de titre
  const hautBandeau = 24;
  const logoH = 17;
  let xTitre = M;
  if (e.logo) {
    const l = logoH * e.logo.ratio;
    p.push({ t: "image", dataUrl: e.logo.dataUrl, x: M, y: M, l, h: logoH });
    xTitre = M + l + 5;
  } else {
    p.push({ t: "texte", x: M, y: M + 10, texte: "AGEROUTE", taillePt: 14, gras: true, couleur: NAVY });
    xTitre = M + 34;
  }
  const largeurDroite = 62;
  const maxTitre = Math.floor((W - xTitre - M - largeurDroite) / largeurCar(17));
  p.push({ t: "texte", x: xTitre, y: M + 7.5, texte: tronquer(e.titre, maxTitre), taillePt: 17, gras: true, couleur: NAVY });
  if (e.sousTitre) p.push({ t: "texte", x: xTitre, y: M + 14, texte: tronquer(e.sousTitre, Math.floor((W - xTitre - M - largeurDroite) / largeurCar(10.5))), taillePt: 10.5, couleur: GRIS_TEXTE });
  p.push({ t: "texte", x: W - M, y: M + 5, texte: "AGEROUTE Guinée", taillePt: 8, gras: true, couleur: NAVY, align: "right" });
  p.push({ t: "texte", x: W - M, y: M + 10, texte: "Agence de Gestion des Routes", taillePt: 8, couleur: GRIS_TEXTE, align: "right" });
  p.push({ t: "rect", x: M, y: M + hautBandeau - 2, l: W - 2 * M, h: 0.6, remplissage: "#f5a623" });

  // Zones : carte, panneau (legende, perimetre), pied
  const hautPied = 17;
  const yCarte = M + hautBandeau + 2;
  const basUtile = H - M - hautPied;
  const largeurPanneau = paysage ? (W >= 400 ? 78 : 64) : W - 2 * M;
  const hautPanneau = paysage ? basUtile - yCarte : 64;
  const carte: Cadre = paysage
    ? { x: M, y: yCarte, largeur: W - 2 * M - largeurPanneau - 4, hauteur: basUtile - yCarte }
    : { x: M, y: yCarte, largeur: W - 2 * M, hauteur: basUtile - yCarte - hautPanneau - 4 };
  const panneau: Cadre = paysage
    ? { x: W - M - largeurPanneau, y: yCarte, largeur: largeurPanneau, hauteur: hautPanneau }
    : { x: M, y: carte.y + carte.hauteur + 4, largeur: W - 2 * M, hauteur: hautPanneau };

  // Carte
  const vue = e.vueEcran ?? null;
  let mmParKm: number;
  let visible: Emprise;
  let dessinees: SectionReseau[] = [];
  let sansGeometrie = 0;
  if (vue) {
    // Image de la carte affichee, sans deformation, qui REMPLIT le cadre (les bords qui depassent sont coupes, centres) : plus de
    // bandes vides de part et d'autre (demande du 16/12/2026).
    const ratio = vue.largeurPx / Math.max(1, vue.hauteurPx);
    let l = carte.largeur, h = l / ratio;
    if (h < carte.hauteur) { h = carte.hauteur; l = h * ratio; }
    const ix = carte.x + (carte.largeur - l) / 2, iy = carte.y + (carte.hauteur - h) / 2;
    p.push({ t: "rect", x: carte.x, y: carte.y, l: carte.largeur, h: carte.hauteur, remplissage: "#f3f4f6" });
    p.push({ t: "clipDebut", x: carte.x, y: carte.y, l: carte.largeur, h: carte.hauteur });
    p.push({ t: "image", dataUrl: vue.dataUrl, x: ix, y: iy, l, h });
    p.push({ t: "clipFin" });
    const mmParPx = l / vue.largeurPx;
    mmParKm = mmParPx / (metresParPixel(vue.zoom, vue.latCentre) / 1000);
    visible = { ouest: 0, sud: 0, est: 0, nord: 0 };
  } else {
    const emprise = empriseDeCadrage(e.cadrage, e.sections);
    const proj = creerProjection(emprise, carte);
    const projeterLigne = (l: number[][]) => decimer(l.filter((q) => Number.isFinite(q[0]) && Number.isFinite(q[1])).map(proj.projeter), tol);

    p.push({ t: "rect", x: carte.x, y: carte.y, l: carte.largeur, h: carte.hauteur, remplissage: "#fbfaf7" });
    p.push({ t: "clipDebut", x: carte.x, y: carte.y, l: carte.largeur, h: carte.hauteur });
    for (const t of e.troncons) {
      const ep = EPAISSEUR_FOND[t.classe] ?? 0.18;
      for (const l of t.lignes) {
        const pts = projeterLigne(l);
        if (pts.length >= 2 && !horsCadre(pts, carte)) p.push({ t: "ligne", points: pts, couleur: COULEUR_FOND, epaisseur: ep });
      }
    }
    dessinees = e.sections.filter((s) => lignesSection(s).length > 0);
    sansGeometrie = e.sections.length - dessinees.length;
    const triees = [...dessinees].sort((a, b) => ORDRE_DESSIN.indexOf(a.situation) - ORDRE_DESSIN.indexOf(b.situation));
    const etiquettes = new Map<string, { x: number; y: number; n: number }>();
    for (const s of triees) {
      const st = STYLE_SITUATION[s.situation];
      const couleur = e.coloration === "route" ? COULEUR_ROUTE : st.couleur;
      const tirets = e.coloration === "route" ? undefined : tiretsMm(st.tirets);
      for (const l of lignesSection(s)) {
        const pts = projeterLigne(l);
        if (pts.length < 2 || horsCadre(pts, carte)) continue;
        // Liseré blanc sous le trait : la section se detache du fond gris.
        p.push({ t: "ligne", points: pts, couleur: "#ffffff", epaisseur: EPAISSEUR_SECTION + 0.5 });
        p.push({ t: "ligne", points: pts, couleur, epaisseur: EPAISSEUR_SECTION, tirets });
        if (e.coloration === "route") {
          // Une etiquette par route, au milieu de sa plus longue ligne visible.
          const milieu = pts[Math.floor(pts.length / 2)];
          const deja = etiquettes.get(s.route);
          if (!deja || pts.length > deja.n) etiquettes.set(s.route, { x: milieu[0], y: milieu[1], n: pts.length });
        }
      }
    }
    for (const [route, pos] of etiquettes) {
      if (pos.x < carte.x + 4 || pos.x > carte.x + carte.largeur - 4 || pos.y < carte.y + 3 || pos.y > carte.y + carte.hauteur - 2) continue;
      const l = route.length * largeurCar(7) + 2.4;
      p.push({ t: "rect", x: pos.x - l / 2, y: pos.y - 2.9, l, h: 3.8, remplissage: "#ffffff", trait: COULEUR_ROUTE, epaisseur: 0.2 });
      p.push({ t: "texte", x: pos.x, y: pos.y, texte: route, taillePt: 7, gras: true, couleur: COULEUR_ROUTE, align: "center" });
    }
    p.push({ t: "clipFin" });
    mmParKm = proj.mmParKm;
    visible = proj.visible;
  }

  // Fleche du Nord (en haut a droite de la carte)
  const nx = carte.x + carte.largeur - 10, ny = carte.y + 6;
  p.push({ t: "rect", x: nx - 5, y: ny - 2, l: 10, h: 16, remplissage: "#ffffff", trait: "#d1d5db", epaisseur: 0.2 });
  p.push({ t: "polygone", points: [[nx, ny], [nx - 3, ny + 9], [nx, ny + 7]], remplissage: NAVY });
  p.push({ t: "polygone", points: [[nx, ny], [nx + 3, ny + 9], [nx, ny + 7]], remplissage: "#ffffff", trait: NAVY, epaisseur: 0.25 });
  p.push({ t: "texte", x: nx, y: ny + 13, texte: "N", taillePt: 8, gras: true, couleur: NAVY, align: "center" });

  // Echelle graphique (en bas a gauche de la carte)
  const ech = echelleGraphique(mmParKm, Math.min(55, carte.largeur * 0.3));
  const ex = carte.x + 5, ey = carte.y + carte.hauteur - 7;
  p.push({ t: "rect", x: ex - 3, y: ey - 6.5, l: Math.max(ech.longueurMm + 14, 58), h: 11, remplissage: "#ffffff", trait: "#d1d5db", epaisseur: 0.2 });
  const parts = ech.graduations.length - 1;
  for (let i = 0; i < parts; i++) {
    const x = ex + (ech.longueurMm * i) / parts;
    p.push({ t: "rect", x, y: ey, l: ech.longueurMm / parts, h: 1.4, remplissage: i % 2 === 0 ? NAVY : "#ffffff", trait: NAVY, epaisseur: 0.2 });
  }
  ech.graduations.forEach((g, i) => {
    const x = ex + (ech.longueurMm * i) / parts;
    if (i === 0 || i === parts || (parts % 2 === 0 && i === parts / 2)) {
      p.push({ t: "texte", x, y: ey - 1.2, texte: i === parts ? `${formaterNombre(g, g % 1 ? 1 : 0)} km` : formaterNombre(g, g % 1 ? 1 : 0), taillePt: 6.5, couleur: NAVY, align: "center" });
    }
  });
  p.push({ t: "texte", x: ex, y: ey + 3.8, texte: vue ? "Échelle approximative (projection Web Mercator, au centre de la carte)" : "Échelle approximative (projection équirectangulaire, WGS 84)", taillePt: 5, couleur: GRIS_TEXTE });

  // Cadre de carte
  p.push({ t: "rect", x: carte.x, y: carte.y, l: carte.largeur, h: carte.hauteur, trait: NAVY, epaisseur: 0.4 });

  // Panneau : legende puis perimetre
  const legende = !vue && e.coloration === "situation" ? legendeSituations(dessinees) : [];
  p.push({ t: "rect", x: panneau.x, y: panneau.y, l: panneau.largeur, h: panneau.hauteur, trait: "#d1d5db", epaisseur: 0.25 });
  const px = panneau.x + 4;
  let py = panneau.y + 6;
  const colonnes = paysage ? 1 : 2;
  const largeurCol = (panneau.largeur - 8) / colonnes;
  p.push({ t: "texte", x: px, y: py, texte: "Légende", taillePt: 10, gras: true, couleur: NAVY });
  py += 5;
  const entrees: { libelle: string; couleur: string; epaisseur: number; tirets?: number[]; lisere?: boolean; point?: boolean }[] = [];
  if (vue) {
    for (const l of vue.legende) entrees.push({ libelle: l.libelle, couleur: l.couleur, epaisseur: l.forme === "point" ? 0 : EPAISSEUR_SECTION, tirets: l.tirets, point: l.forme === "point" });
  } else if (e.coloration === "route") {
    if (dessinees.length) entrees.push({ libelle: `Route nationale (${dessinees.length} sections)`, couleur: COULEUR_ROUTE, epaisseur: EPAISSEUR_SECTION, lisere: true });
  } else {
    for (const l of legende) entrees.push({ libelle: `${l.libelle} (${l.sections})`, couleur: l.couleur, epaisseur: EPAISSEUR_SECTION, tirets: l.tirets, lisere: true });
  }
  if (!entrees.length) entrees.push({ libelle: vue ? "Aucune couche affichée" : "Aucune section dessinée", couleur: "#ffffff", epaisseur: 0 });
  if (!vue) {
    entrees.push({ libelle: "Route nationale du réseau classé (fond)", couleur: COULEUR_FOND, epaisseur: EPAISSEUR_FOND.RN });
    entrees.push({ libelle: "Autre route classée (fond)", couleur: COULEUR_FOND, epaisseur: EPAISSEUR_FOND.RR });
  }
  const maxCarLeg = Math.floor((largeurCol - 14) / largeurCar(7.5));
  const lignesParCol = Math.ceil(entrees.length / colonnes);
  // Un libelle trop long passe sur deux lignes plutot que d'etre tronque (le nombre de sections ne doit jamais disparaitre).
  const libelles = entrees.map((en) => couperTexte(en.libelle, maxCarLeg).slice(0, 2));
  const hauteurRang = libelles.some((l) => l.length > 1) ? 7.6 : 5.2;
  const yLeg = py;
  entrees.forEach((en, i) => {
    const col = Math.floor(i / lignesParCol), rang = i % lignesParCol;
    const x = px + col * largeurCol, y = yLeg + rang * hauteurRang;
    if (en.point) {
      p.push({ t: "cercle", x: x + 5, y: y - 1.1, r: 1.5, remplissage: en.couleur, trait: "#ffffff", epaisseur: 0.3 });
    } else if (en.epaisseur > 0) {
      if (en.lisere) p.push({ t: "ligne", points: [[x, y - 1.1], [x + 10, y - 1.1]], couleur: "#ffffff", epaisseur: en.epaisseur + 0.5 });
      p.push({ t: "ligne", points: [[x, y - 1.1], [x + 10, y - 1.1]], couleur: en.couleur, epaisseur: en.epaisseur, tirets: en.tirets });
    }
    libelles[i].forEach((ligne, k) => p.push({ t: "texte", x: x + 13, y: y + k * 3.1, texte: ligne, taillePt: 7.5, couleur: "#111827" }));
  });
  py = yLeg + lignesParCol * hauteurRang + 3;
  if (sansGeometrie > 0) {
    p.push({ t: "texte", x: px, y: py, texte: `${sansGeometrie} section${sansGeometrie > 1 ? "s" : ""} sans géométrie, non dessinée${sansGeometrie > 1 ? "s" : ""}.`, taillePt: 7, couleur: "#b45309" });
    py += 5;
  }
  p.push({ t: "texte", x: px, y: py, texte: "Périmètre", taillePt: 9, gras: true, couleur: NAVY });
  py += 4.2;
  for (const l of couperTexte(e.perimetre, Math.floor((panneau.largeur - 8) / largeurCar(7)))) {
    if (py > panneau.y + panneau.hauteur - 2) break;
    p.push({ t: "texte", x: px, y: py, texte: l, taillePt: 7, couleur: "#111827" });
    py += 3.4;
  }

  // Pied de page : cartouche en trois colonnes (source, realisation, reference), demande du 15/12/2026.
  const dateRef = formaterDateReference(e.dateReference);
  const sources = vue
    ? "AGEROUTE Guinée : couches du géoportail affichées au moment de l'édition."
    : `AGEROUTE Guinée : inventaire du réseau routier national, situation au ${dateRef}.`;
  const fond = vue ? `Fond de carte : ${vue.attribution}` : "Fond de plan : réseau routier classé d'AGEROUTE Guinée.";
  const pagination = "1/1";
  const yPied = H - M - hautPied + 5;
  p.push({ t: "rect", x: M, y: yPied - 4, l: W - 2 * M, h: 0.3, remplissage: "#d1d5db" });
  const colonnesPied: { titre: string; texte: string }[] = [
    { titre: "Source des données", texte: `${sources} ${fond}` },
    { titre: "Réalisation", texte: `${PRODUCTEUR}. Édition du ${formaterDateHeure(e.genereLe)}.` },
    { titre: "Référence", texte: `Système géodésique WGS 84. © AGEROUTE Guinée, propriété de l'Agence ; reproduction soumise à autorisation.` },
  ];
  // La pagination a sa propre place, a droite du cartouche.
  const largeurPagination = 12;
  p.push({ t: "texte", x: W - M, y: yPied, texte: pagination, taillePt: 8, couleur: NAVY, align: "right" });
  const largeurColPied = (W - 2 * M - largeurPagination) / colonnesPied.length;
  colonnesPied.forEach((c, k) => {
    const x = M + k * largeurColPied;
    p.push({ t: "texte", x, y: yPied, texte: c.titre, taillePt: 7, gras: true, couleur: NAVY });
    couperTexte(c.texte, Math.floor((largeurColPied - 4) / largeurCar(6.5))).slice(0, 3).forEach((ligne, n) => {
      p.push({ t: "texte", x, y: yPied + 3.4 + n * 3, texte: ligne, taillePt: 6.5, couleur: GRIS_TEXTE });
    });
  });

  return {
    largeurMm: W, hauteurMm: H, primitives: p.map(nettoyerPrimitive), legende, echelle: ech, emprise: visible,
    sectionsDessinees: dessinees.length, sectionsSansGeometrie: sansGeometrie,
    pied: { sources: nettoyerTexte(`Source des données : ${sources}`), fond: nettoyerTexte(fond), pagination },
  };
}

function tronquer(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, Math.max(1, max - 3)).trimEnd()}...`;
}

function nettoyerPrimitive(q: Primitive): Primitive {
  return q.t === "texte" ? { ...q, texte: nettoyerTexte(q.texte) } : q;
}

// --------------------------------------------------------------------------------------------------------------------------------
// Rendus
// --------------------------------------------------------------------------------------------------------------------------------

function rgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Le plan de page en document jsPDF (vectoriel). */
export function rendrePdf(plan: PlanPage, meta: { titre: string; format: FormatPage }): jsPDF {
  const f = FORMATS[meta.format];
  const doc = new jsPDF({ orientation: f.orientation, unit: "mm", format: f.papier, compress: true });
  doc.setProperties({ title: nettoyerTexte(meta.titre), subject: "Réseau routier national", author: "AGEROUTE Guinée", creator: PRODUCTEUR });
  doc.setLineCap("round");
  doc.setLineJoin("round");
  for (const q of plan.primitives) {
    switch (q.t) {
      case "rect": {
        if (q.remplissage) doc.setFillColor(...rgb(q.remplissage));
        if (q.trait) { doc.setDrawColor(...rgb(q.trait)); doc.setLineWidth(q.epaisseur ?? 0.2); }
        doc.setLineDashPattern([], 0);
        doc.rect(q.x, q.y, q.l, q.h, q.remplissage && q.trait ? "FD" : q.remplissage ? "F" : "S");
        break;
      }
      case "ligne": {
        doc.setDrawColor(...rgb(q.couleur));
        doc.setLineWidth(q.epaisseur);
        doc.setLineDashPattern(q.tirets ?? [], 0);
        doc.moveTo(q.points[0][0], q.points[0][1]);
        for (let i = 1; i < q.points.length; i++) doc.lineTo(q.points[i][0], q.points[i][1]);
        doc.stroke();
        break;
      }
      case "polygone": {
        doc.setLineDashPattern([], 0);
        if (q.remplissage) doc.setFillColor(...rgb(q.remplissage));
        if (q.trait) { doc.setDrawColor(...rgb(q.trait)); doc.setLineWidth(q.epaisseur ?? 0.2); }
        doc.moveTo(q.points[0][0], q.points[0][1]);
        for (let i = 1; i < q.points.length; i++) doc.lineTo(q.points[i][0], q.points[i][1]);
        doc.close();
        if (q.remplissage && q.trait) doc.fillStroke(); else if (q.remplissage) doc.fill(); else doc.stroke();
        break;
      }
      case "texte": {
        doc.setFont("helvetica", q.gras ? "bold" : "normal");
        doc.setFontSize(q.taillePt);
        doc.setTextColor(...rgb(q.couleur ?? "#000000"));
        doc.text(q.texte, q.x, q.y, { align: q.align ?? "left" });
        break;
      }
      case "image":
        doc.addImage(q.dataUrl, q.dataUrl.startsWith("data:image/jpeg") ? "JPEG" : "PNG", q.x, q.y, q.l, q.h);
        break;
      case "cercle":
        doc.setLineDashPattern([], 0);
        doc.setFillColor(...rgb(q.remplissage));
        if (q.trait) { doc.setDrawColor(...rgb(q.trait)); doc.setLineWidth(q.epaisseur ?? 0.2); }
        doc.circle(q.x, q.y, q.r, q.trait ? "FD" : "F");
        break;
      case "clipDebut":
        doc.saveGraphicsState();
        doc.rect(q.x, q.y, q.l, q.h, null);
        doc.clip();
        doc.discardPath();
        break;
      case "clipFin":
        doc.restoreGraphicsState();
        break;
    }
  }
  return doc;
}

function chargerImage(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, ko) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => ko(new Error("image illisible"));
    img.src = src;
  });
}

/** Le meme plan dessine sur un canvas : l'apercu de la page. Null si le navigateur n'a pas de canvas 2D. */
export async function rendreApercu(plan: PlanPage, pxParMm: number): Promise<string | null> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(plan.largeurMm * pxParMm);
  canvas.height = Math.round(plan.hauteurMm * pxParMm);
  let ctx: CanvasRenderingContext2D | null = null;
  try { ctx = canvas.getContext("2d"); } catch { ctx = null; }
  if (!ctx) return null;
  const images = new Map<string, HTMLImageElement>();
  for (const q of plan.primitives) {
    if (q.t === "image" && !images.has(q.dataUrl)) {
      try { images.set(q.dataUrl, await chargerImage(q.dataUrl)); } catch { /* le logo manque a l'apercu seulement */ }
    }
  }
  ctx.scale(pxParMm, pxParMm);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, plan.largeurMm, plan.hauteurMm);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const q of plan.primitives) {
    switch (q.t) {
      case "rect":
        if (q.remplissage) { ctx.fillStyle = q.remplissage; ctx.fillRect(q.x, q.y, q.l, q.h); }
        if (q.trait) { ctx.setLineDash([]); ctx.strokeStyle = q.trait; ctx.lineWidth = q.epaisseur ?? 0.2; ctx.strokeRect(q.x, q.y, q.l, q.h); }
        break;
      case "ligne":
        ctx.beginPath();
        ctx.setLineDash(q.tirets ?? []);
        ctx.strokeStyle = q.couleur;
        ctx.lineWidth = q.epaisseur;
        ctx.moveTo(q.points[0][0], q.points[0][1]);
        for (let i = 1; i < q.points.length; i++) ctx.lineTo(q.points[i][0], q.points[i][1]);
        ctx.stroke();
        break;
      case "polygone":
        ctx.beginPath();
        ctx.setLineDash([]);
        ctx.moveTo(q.points[0][0], q.points[0][1]);
        for (let i = 1; i < q.points.length; i++) ctx.lineTo(q.points[i][0], q.points[i][1]);
        ctx.closePath();
        if (q.remplissage) { ctx.fillStyle = q.remplissage; ctx.fill(); }
        if (q.trait) { ctx.strokeStyle = q.trait; ctx.lineWidth = q.epaisseur ?? 0.2; ctx.stroke(); }
        break;
      case "texte":
        ctx.font = `${q.gras ? "bold " : ""}${q.taillePt * 0.3528}px Helvetica, Arial, sans-serif`;
        ctx.fillStyle = q.couleur ?? "#000000";
        ctx.textAlign = q.align ?? "left";
        ctx.textBaseline = "alphabetic";
        ctx.fillText(q.texte, q.x, q.y);
        break;
      case "image": {
        const img = images.get(q.dataUrl);
        if (img) ctx.drawImage(img, q.x, q.y, q.l, q.h);
        break;
      }
      case "cercle":
        ctx.beginPath();
        ctx.setLineDash([]);
        ctx.arc(q.x, q.y, q.r, 0, Math.PI * 2);
        ctx.fillStyle = q.remplissage;
        ctx.fill();
        if (q.trait) { ctx.strokeStyle = q.trait; ctx.lineWidth = q.epaisseur ?? 0.2; ctx.stroke(); }
        break;
      case "clipDebut":
        ctx.save();
        ctx.beginPath();
        ctx.rect(q.x, q.y, q.l, q.h);
        ctx.clip();
        break;
      case "clipFin":
        ctx.restore();
        break;
    }
  }
  return canvas.toDataURL("image/png");
}

/**
 * Logo officiel d'AGEROUTE (fichier fourni par l'agence le 15/12/2026, marges blanches seulement retirees), mis a `hauteurPx` sans
 * deformation. Un SVG est aussi accepte (on lui donne une taille avant de le charger). Un echec rend null : la page porte alors le nom
 * en texte.
 */
export async function chargerLogo(hauteurPx = 240, url = "/icons/ageroute-logo.png"): Promise<Logo | null> {
  try {
    let src = url;
    let revoquer: string | null = null;
    if (/\.svg($|\?)/i.test(url)) {
      const svg = await (await fetch(url)).text();
      const vb = /viewBox="\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)\s*"/.exec(svg);
      if (!vb) return null;
      const l = Math.round(hauteurPx * (Number(vb[1]) / Number(vb[2])));
      const dimensionne = /<svg[^>]*\swidth=/.test(svg) ? svg : svg.replace("<svg", `<svg width="${l}" height="${hauteurPx}"`);
      src = revoquer = URL.createObjectURL(new Blob([dimensionne], { type: "image/svg+xml" }));
    }
    try {
      const img = await chargerImage(src);
      const ratio = (img.naturalWidth || img.width) / Math.max(1, img.naturalHeight || img.height);
      const largeurPx = Math.round(hauteurPx * ratio);
      const canvas = document.createElement("canvas");
      canvas.width = largeurPx;
      canvas.height = hauteurPx;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, largeurPx, hauteurPx);
      return { dataUrl: canvas.toDataURL("image/png"), ratio };
    } finally {
      if (revoquer) URL.revokeObjectURL(revoquer);
    }
  } catch {
    return null;
  }
}

/** Lignes [lon, lat] d'une geometrie GeoJSON lineaire (les autres types sont ignores). */
export function lignesDeGeometrie(g: GeoJSON.Geometry | null | undefined): number[][][] {
  if (!g) return [];
  if (g.type === "LineString") return [g.coordinates];
  if (g.type === "MultiLineString") return g.coordinates;
  return [];
}

export const nomFichierCarte = (titre: string, d: Date) =>
  `carte-${titre.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "reseau"}-${d.getFullYear()}${deux(d.getMonth() + 1)}${deux(d.getDate())}.pdf`;
