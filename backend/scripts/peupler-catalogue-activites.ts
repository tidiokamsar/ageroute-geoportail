/**
 * Peuple le catalogue des activites de travaux avec les douze du cahier des charges
 * RoadProgress v1.1 (section 3.3). Idempotent : rejouable sans doublon ni ecrasement.
 *
 * LE MEME CONTRAT QUE peupler-catalogue-defauts
 *
 * Le catalogue est une DONNEE METIER ADMINISTRABLE. Ce script ne corrige JAMAIS une
 * ligne existante au-dela du libelle et de la description : si l'administration a
 * desactive la SIGNALISATION ou reordonne le REVETEMENT, rejouer ce script doit laisser
 * ses decisions en place. L'ordre pose ici est un PREMIER REMPLISSAGE, pas une norme.
 *
 * POURQUOI UN ORDRE ET POURQUOI IL N'EST PAS UNE SEQUENCE
 *
 * L'ordre suit la lecture usuelle d'un chantier (du debroussaillage a l'equipement)
 * pour que les listes non triees racontent quelque chose. La base ne l'impose pas :
 * un chantier peut revenir en arriere, et une activite documentee sans date ne dit
 * rien d'une succession.
 *
 * RETOUR ARRIERE
 *
 *     delete from catalogue_activites_travaux
 *      where id not in (select "catalogueId" from activites_chantier);
 *
 * La garde sur les activites existantes est necessaire : la cle etrangere la refuserait,
 * et un type sans ligne de catalogue ne dit plus ni libelle ni ordre.
 */
import { prisma } from "../src/lib/prisma";

interface ActiviteCatalogue {
  code: string;
  libelle: string;
  description: string;
  ordre: number;
}

const SOURCE = "cahier_roadprogress_v1_1_3_3";

const ACTIVITES: ActiviteCatalogue[] = [
  { code: "DEBROUSSAILLAGE", libelle: "Débroussaillage", ordre: 1, description: "Nettoyage de l'emprise et dégagement du tracé avant travaux." },
  { code: "DECAPAGE", libelle: "Décapage", ordre: 2, description: "Reprise de la couche superficielle sur la largeur de travail." },
  { code: "TERRASSEMENT", libelle: "Terrassement", ordre: 3, description: "Mouvement de terres : déblais et remblais de la plate-forme." },
  { code: "REMBLAI", libelle: "Remblai", ordre: 4, description: "Mise en place et compactage des apports." },
  { code: "COUCHE_FORME", libelle: "Couche de forme", ordre: 5, description: "Partie supérieure des terrassements supportant la structure." },
  { code: "FONDATION", libelle: "Fondation", ordre: 6, description: "Couche de fondation de la chaussée." },
  { code: "COUCHE_BASE", libelle: "Couche de base", ordre: 7, description: "Couche de base de la chaussée." },
  { code: "IMPREGNATION", libelle: "Imprégnation", ordre: 8, description: "Traitement d'imprégnation ou de liaison." },
  { code: "REVETEMENT", libelle: "Revêtement", ordre: 9, description: "Pose de l'assise et de la couche de roulement." },
  { code: "ASSAINISSEMENT", libelle: "Assainissement", ordre: 10, description: "Fossés, caniveaux, buses et exutoires du chantier." },
  { code: "SIGNALISATION", libelle: "Signalisation", ordre: 11, description: "Signalisation verticale, horizontale et de chantier." },
  { code: "EQUIPEMENTS", libelle: "Équipements", ordre: 12, description: "Glissières, bornes, dispositifs retenus et finitions." },
];

async function main() {
  let crees = 0;
  let rafraichis = 0;

  for (const a of ACTIVITES) {
    const existante = await prisma.catalogueActiviteTravaux.findUnique({ where: { code: a.code } });
    if (!existante) {
      await prisma.catalogueActiviteTravaux.create({ data: { ...a, version: 1 } });
      crees++;
      continue;
    }
    // Une ligne existante n'est jamais corrigee structurellement : ordre, actif et
    // description d'administration... seule la description du cahier peut rafraichir
    // un libelle orthographique. L'ORDRE reste celui que l'administration a voulu.
    await prisma.catalogueActiviteTravaux.update({
      where: { code: a.code },
      data: { libelle: a.libelle },
    });
    rafraichis++;
  }

  const total = await prisma.catalogueActiviteTravaux.count();
  console.log(`Catalogue des activités : ${crees} créées, ${rafraichis} rafraîchies, ${total} lignes au total.`);
  if (rafraichis > 0) {
    console.log(
      "Les lignes existantes n'ont reçu que le libellé : ordre, état actif et description " +
        "restent réglés par l'administration."
    );
  }
  console.log(`Source du premier remplissage : ${SOURCE}`);
}

main()
  .catch((e) => { console.error("ECHEC :", e instanceof Error ? e.message : e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
