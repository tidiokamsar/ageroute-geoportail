import { Router } from "express";
import { geoV2Router } from "./geo.routes";
import { syncV2Router } from "./sync.routes";
import { devicesV2Router } from "./devices.routes";
import { missionsV2Router } from "./missions.routes";
import { roulageV2Router } from "./roulage.routes";
import { mesSessionsRoulageV2Router } from "./mes-sessions-roulage.routes";
import { referentielV2Router } from "./referentiel.routes";
import { chantierSectionsV2Router } from "./chantier-sections.routes";
import { inspectionsValidationV2Router } from "./inspections-validation.routes";
import { observationsV2Router } from "./observations.routes";
import { defautsV2Router } from "./defauts.routes";
import { fieldV2Router } from "./field.routes";
import { portionsV2Router } from "./portions.routes";
import { referentielsV2Router } from "./referentiels.routes";
import { qualiteV2Router } from "./qualite.routes";
import { detecteursQualiteRouter } from "../qualite/detecteurs.routes";
import { reseauV2Router } from "./reseau.routes";
import { importsV2Router } from "./imports.routes";
import { exploitationV2Router } from "./exploitation.routes";
import { patrouillesV2Router } from "./patrouilles.routes";
import { infoRouteV2Router } from "./info-route.routes";
import { veilleV2Router } from "./veille.routes";
import { teledetectionV2Router } from "./teledetection.routes";
import { aideDecisionSyntheseRouter } from "./aide-decision.synthese.routes";
import { aideDecisionInterventionsRouter } from "./aide-decision.interventions.routes";
import { aideDecisionContractuelRouter } from "./aide-decision.contractuel.routes";
import { scenariosAideDecisionRouter } from "./aide-decision.scenarios.routes";
import { aideDecisionExportsRouter } from "./aide-decision.exports.routes";
import { programmationV2Router } from "./programmation.routes";
import { baremesV2Router } from "./baremes.routes";
import { exportV2Router } from "./export.routes";
import { rechercheV2Router } from "./troncons-recherche.routes";
import { bulkEtatV2Router } from "./troncons-bulk-etat.routes";
import { perimetresV2Router } from "./perimetres.routes";
import { moteurProgrammationV2Router } from "./programmation.moteur.routes";
import { ppeProgrammationV2Router } from "./programmation.ppe.routes";
import { integrationsV2Router } from "./integrations.routes";
import { tableauDeBordV2Router, fiche360V2Router } from "./tableau-de-bord.routes";
import { tachesInternesV2Router } from "./taches-internes.routes";
import { correspondancesV2Router } from "./correspondances.routes";
import { mobileV2Router } from "./mobile.routes";
import { projetsVoirieV2Router } from "./projets-voirie.routes";
import { terrainV2Router } from "./terrain.routes";
import { parametresCollecteV2Router } from "./parametres-collecte.routes";
import { roadprogressV2Router } from "./roadprogress.routes";
import { roadprogressCarteV2Router } from "./roadprogress-carte.routes";
import { requireAuth } from "../middleware/auth.middleware";
import { reseauNationalV2Router } from "./reseau-national.routes";

/**
 * `/api/v2` — la nouvelle surface d'API.
 *
 * POURQUOI UNE SECONDE VERSION PLUTOT QU'UNE EVOLUTION
 *
 * Section 2 du cahier des charges : « Conserver V1 + creer /api/v2 ». La V1 sert
 * aujourd'hui la carte publique, la console interne et la carte embarquee de
 * DigitalRoad, cette derniere depuis un domaine SharePoint qu'on ne redeploie pas au
 * meme rythme. Casser un contrat que trois clients consomment pour gagner en elegance
 * n'aurait aucun sens.
 *
 * La V1 reste donc intacte sous `/api`. Les domaines ci-dessous s'ajoutent, et les
 * pages migrent une par une.
 *
 * CE QUI MANQUE ENCORE
 *
 * La section 16 liste douze domaines : auth, devices, missions, tracks, geo,
 * observations, assets, offline, sync, intelligence, ai, integrations. Parmi eux,
 * geo, sync, devices, missions, observations et integrations sont montes ci-dessous ;
 * les six autres ne le sont pas sous ces noms (constat du 25/10/2026). Le fichier
 * monte aujourd'hui plus de trente routeurs (31 appels `apiV2Router.use`, voir la liste
 * apres ce commentaire), dont beaucoup ne figurent pas dans cette liste de douze :
 * defauts, field, portions, qualite, programmation, teledetection, mobile, etc.
 * Ajouter un domaine sans implementation derriere produirait des routes que personne
 * ne tient, ce qui est pire que leur absence : un client les appellerait.
 *
 * `geo` est venu en premier parce que son moteur existait et qu'il etait mesure.
 * `sync` suit parce qu'il est le plus couteux a rattraper apres coup : une
 * application mobile batie sans idempotence ni detection de conflit produit des
 * doublons et des ecrasements qu'aucune correction ulterieure ne rattrape, les
 * donnees perdues l'etant pour de bon.
 *
 * `devices` et `missions` ont suivi par necessite : `sync/push` exige un appareilId
 * et refuse tout appareil inconnu, si bien que le protocole etait inutilisable sans
 * route pour en enregistrer un. La chaine se tient maintenant de bout en bout —
 * enregistrer un appareil, recevoir une mission, collecter, remonter.
 *
 * `defauts` suit les observations : la validation de celles-ci ne servait a rien tant
 * que la degradation restait du texte libre. Le defaut porte le metre, la gravite et
 * l'etendue — ce dont les moteurs de traitement, quantite et cout auront besoin.
 *
 * `field` vient en dernier parce qu'il ne fait que COMPOSER : il apparie la position,
 * cherche la portion a l'abscisse obtenue et ramene les actifs autour. Il n'a pu etre
 * ecrit qu'une fois les portions modelisees, et il rend en une requete ce qu'un client
 * mobile aurait dû assembler en trois sur un reseau ou chaque aller-retour coute.
 *
 * Les domaines encore absents (voir plus haut) viendront avec leur service, pas avant.
 * Les routeurs apparus depuis ce texte sont documentes dans leur propre fichier.
 */
export const apiV2Router = Router();

apiV2Router.use("/geo", geoV2Router);
apiV2Router.use("/sync", syncV2Router);
apiV2Router.use("/devices", devicesV2Router);
apiV2Router.use("/missions", missionsV2Router);
// Le chemin specifique d'abord : `/roulage/mes-sessions` (relecture de l'agent, DT-9) cohabite avec la consultation `/roulage/sessions`.
apiV2Router.use("/roulage/mes-sessions", mesSessionsRoulageV2Router);
apiV2Router.use("/roulage", roulageV2Router);
apiV2Router.use("/referentiel/troncons", referentielV2Router);
apiV2Router.use("/chantiers", chantierSectionsV2Router);
apiV2Router.use("/inspections", inspectionsValidationV2Router);
apiV2Router.use("/observations", observationsV2Router);
apiV2Router.use("/defauts", defautsV2Router);
apiV2Router.use("/field", fieldV2Router);
apiV2Router.use("/portions", portionsV2Router);
apiV2Router.use("/referentiels", referentielsV2Router);
apiV2Router.use("/qualite/detecteurs", detecteursQualiteRouter);
apiV2Router.use("/qualite", qualiteV2Router);
apiV2Router.use("/reseau", reseauV2Router);
apiV2Router.use("/imports", importsV2Router);
// Le chemin le plus specifique d'abord : `/exploitation` ne connait pas `/patrouilles`.
apiV2Router.use("/exploitation/patrouilles", patrouillesV2Router);
apiV2Router.use("/exploitation/info-route", infoRouteV2Router);
apiV2Router.use("/exploitation/veille", veilleV2Router);
apiV2Router.use("/exploitation", exploitationV2Router);
apiV2Router.use("/teledetection", teledetectionV2Router);
// Module Aide a la decision : cinq routeurs aux chemins disjoints sous un meme prefixe.
apiV2Router.use("/aide-decision", aideDecisionSyntheseRouter);
apiV2Router.use("/aide-decision", aideDecisionInterventionsRouter);
apiV2Router.use("/aide-decision", aideDecisionContractuelRouter);
apiV2Router.use("/aide-decision", scenariosAideDecisionRouter);
apiV2Router.use("/aide-decision", aideDecisionExportsRouter);
// Le plus specifique d'abord : `/moteur` ne connait pas `/ppe`, `/programmation` (saisie manuelle) ne connait pas `/moteur`.
apiV2Router.use("/programmation/moteur/ppe", ppeProgrammationV2Router);
apiV2Router.use("/programmation/moteur", moteurProgrammationV2Router);
apiV2Router.use("/programmation", programmationV2Router);
apiV2Router.use("/baremes", baremesV2Router);
apiV2Router.use("/export", exportV2Router);
apiV2Router.use("/troncons-recherche", rechercheV2Router);
// Le chemin specifique d'abord : bulk-etat vit sous le meme espace que la recherche.
apiV2Router.use("/troncons-corridor", bulkEtatV2Router);
apiV2Router.use("/perimetres", perimetresV2Router);
apiV2Router.use("/reseau-national", reseauNationalV2Router);
apiV2Router.use("/integrations", integrationsV2Router);
apiV2Router.use("/tableau-de-bord", tableauDeBordV2Router);
apiV2Router.use("/fiche-360", fiche360V2Router);
apiV2Router.use("/taches-internes", tachesInternesV2Router);
apiV2Router.use("/correspondances", correspondancesV2Router);
apiV2Router.use("/mobile", mobileV2Router);
// Projets de voirie et reseaux : module `projets-voirie`, donnees sensibles, jamais dans l'API publique.
apiV2Router.use("/projets-voirie", projetsVoirieV2Router);
// Dernier releve de terrain, superposition d'affichage et mises a jour depuis un releve (lot F1) : jamais lu par l'API publique ni par un calcul.
apiV2Router.use("/terrain", terrainV2Router);
// Parametres de collecte administres (D-C1-4 « collecte », 01/12/2026 ; contrat CONTRAT-CAPTURE-TERRAIN.md, 14.2).
apiV2Router.use("/parametres-collecte", parametresCollecteV2Router);
// RoadProgress Visualizer (Lot 1) : agregateur de lecture des modules sources -- aucune cle
// de module propre, chaque objet servi porte le controle d'acces de son module d'origine.
apiV2Router.use("/roadprogress", roadprogressV2Router);
// Lot 2 : carte et fiches, lecture seule (docs/roadprogress/CONTRAT-LOT-02.md).
apiV2Router.use("/roadprogress", roadprogressCarteV2Router);

/**
 * Inventaire de la surface v2, pour qu'un client sache ce qui existe reellement.
 *
 * Plus honnete qu'une documentation qui promet douze domaines : cette liste est
 * construite a partir de ce qui est monte, donc elle ne peut pas mentir.
 *
 * RESERVEE AUX COMPTES CONNECTES (25/10/2026) : c'etait la seule route de /api/v2 sans garde,
 * decouverte par `securite/routes-authentifiees.test.ts`. Elle ne livre aucune donnee, mais
 * cartographier l'API pour un visiteur anonyme n'a pas de raison d'etre (meme principe que
 * /api/docs, reserve a l'ADMIN). Aucun client du depot ne l'appelle.
 */
apiV2Router.get("/", requireAuth, (_req, res) => {
  res.json({
    version: "v2",
    domaines: ["geo", "sync", "devices", "missions", "observations", "defauts", "field", "portions", "referentiels", "qualite", "reseau", "imports", "exploitation", "teledetection", "aide-decision", "programmation", "baremes", "perimetres", "integrations", "tableau-de-bord", "fiche-360", "taches-internes", "correspondances", "roulage", "referentiel", "chantiers", "inspections", "projets-voirie", "terrain", "parametres-collecte", "roadprogress"],
    aVenir: [
      "auth", "tracks",
      "assets", "offline", "intelligence", "ai",
    ],
    v1: "/api — inchangee, toujours servie",
  });
});
