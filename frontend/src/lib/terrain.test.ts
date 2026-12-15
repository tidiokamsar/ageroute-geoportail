import { describe, expect, it } from "vitest";
import {
  ETATS_PROPOSABLES, FENETRES_JOURS, ZOOM_MINIMUM_RELEVES, depuisIso, erreurTerrain, estAuteurDeLaProposition, estDejaProposee, etendueAcceptable,
  MENTION_INSPECTION_NON_VALIDEE, aLeModuleDeLaCible, explicationReleveEcarte, mentionProvenance, moduleDeLaCible, releveEcarte, ciblesProposables, formaterBbox, jour, jourMois, libelleEpingle, libelleGravite, libelleMotifAbsence, messageRefusSynchro, nomElement, normaliserReleveSource,
  peutProposerMiseAJour, peutValiderMiseAJour, peutVoirReleves, peutVoirSuperposition, phraseConstate, phrasesSuperposition,
} from "./terrain";
import { constat, elementSuperposition, epingle, erreurHttp, miseAJour } from "../components/terrain/terrain.testutil";

/**
 * Règles d'affichage du dernier relevé : ce que ces tests défendent.
 *
 *   - la phrase « État officiel : X ; constaté le jj/mm par NOM : Y (non validé) » dit TOUJOURS les deux valeurs ;
 *   - l'état proposé est une énumération sans NON_EVALUE ; aucune fonction ne convertit une gravité en état ;
 *   - les dates sont celles du CONSTAT, au fuseau de la Guinée (GMT) ;
 *   - les droits d'affichage : proposer = ADMIN, GESTIONNAIRE, INSPECTEUR avec le module ; trancher = ADMIN, GESTIONNAIRE ;
 *   - chaque code d'erreur du contrat est expliqué en français.
 */

describe("Phrase du constaté", () => {
  it("dit l'état officiel, la date du constat (jj/mm), l'auteur, l'état constaté et « non validé »", () => {
    expect(phraseConstate(constat())).toBe("État officiel : Bon ; constaté le 03/11 par Agent Exemple : Mauvais (non validé)");
  });
  it("un revêtement est dit en toutes lettres, un auteur inconnu n'est pas inventé", () => {
    const c = constat({ champ: "revetement", valeurOfficielle: "BITUME", valeurConstatee: "LATERITE", constatePar: null });
    expect(phraseConstate(c)).toBe("Revêtement officiel : Bitume ; constaté le 03/11 : Latérite (non validé)");
  });
  it("une valeur officielle absente est dite « non renseigné », jamais vide", () => {
    expect(phraseConstate(constat({ valeurOfficielle: null }))).toContain("État officiel : non renseigné ;");
  });
  it("une phrase par champ de la superposition, état puis revêtement", () => {
    const e = elementSuperposition({ champs: { etat: constat(), revetement: constat({ champ: "revetement", valeurOfficielle: "BITUME", valeurConstatee: "TERRE" }) } });
    expect(phrasesSuperposition(e)).toHaveLength(2);
    expect(phrasesSuperposition(e)[1]).toContain("Terre");
    expect(nomElement(e)).toBe("GN N0001 RN1");
  });
});

describe("Valeurs proposables", () => {
  it("l'état proposé est BON, MOYEN, MAUVAIS ou CRITIQUE : NON_EVALUE n'est pas un constat", () => {
    expect([...ETATS_PROPOSABLES]).toEqual(["BON", "MOYEN", "MAUVAIS", "CRITIQUE"]);
  });
  it("la gravité est dite telle qu'écrite, avec son échelle, jamais convertie", () => {
    expect(libelleGravite({ echelle: "FAIBLE_MOYENNE_FORTE", valeur: "FORTE" })).toBe("gravité forte");
    expect(libelleGravite({ echelle: "UN_A_CINQ", valeur: 4 })).toBe("gravité 4 sur 5");
    expect(libelleGravite(null)).toBeNull();
  });
});

describe("Dates et fenêtres", () => {
  it("un constat du matin garde son jour quel que soit le fuseau du poste (GMT)", () => {
    expect(jour("2026-11-03T23:59:00.000Z")).toBe("03/11/2026");
    expect(jourMois("2026-11-03T00:01:00.000Z")).toBe("03/11");
    expect(jour("pas une date")).toBe("date inconnue");
  });
  it("les fenêtres sont 7, 30 et 90 jours ; `depuis` recule du bon nombre de jours", () => {
    expect([...FENETRES_JOURS]).toEqual([7, 30, 90]);
    expect(depuisIso(7, new Date("2026-11-10T12:00:00.000Z"))).toBe("2026-11-03T12:00:00.000Z");
  });
  it("une emprise de plus de 12 degrés, ou dégénérée, n'est pas demandée", () => {
    expect(etendueAcceptable([-13.8, 9.4, -13.5, 9.8])).toBe(true);
    expect(etendueAcceptable([-20, 5, -5, 12])).toBe(false);
    expect(etendueAcceptable([-13.5, 9.4, -13.5, 9.8])).toBe(false);
    expect(ZOOM_MINIMUM_RELEVES).toBeGreaterThanOrEqual(7);
    expect(formaterBbox([-13.80004, 9.4, -13.5, 9.8])).toBe("-13.8000,9.4000,-13.5000,9.8000");
  });
});

describe("Libellés", () => {
  it("une épingle dit sa nature, sa date, son statut, ses photos et son rattachement en toutes lettres", () => {
    const l = libelleEpingle(epingle({ rattachement: "A_CONFIRMER" }));
    expect(l).toContain("Observation");
    expect(l).toContain("constaté le 03/11/2026");
    expect(l).toContain("à valider");
    expect(l).toContain("2 photos");
    expect(l).toContain("tronçon à confirmer");
  });
  it("les motifs d'absence de relevé sont expliqués", () => {
    expect(libelleMotifAbsence("AUCUN_LIEN_DE_RELEVE_DANS_LE_MODELE")).toContain("modèle de données");
    expect(libelleMotifAbsence("PORTION_NON_ISSUE_DU_TERRAIN")).toContain("ne vient pas du terrain");
    expect(libelleMotifAbsence(null)).toBe("Aucun relevé.");
  });
});

describe("Droits d'affichage (le serveur reste la référence)", () => {
  const avec = (role: string, modulesAutorises: string[] = ["inspections"]) => ({ role, modulesAutorises });
  // CONTRAT MODIFIE (D-C1-6, 01/12/2026) : le LECTEUR lit SES relevés et propose ; il ne tranche pas (assertion suivante, inchangée).
  it.each([["ADMIN", true], ["GESTIONNAIRE", true], ["INSPECTEUR", true], ["LECTEUR", true], ["VISITEUR", false]])("%s : lit les relevés et propose = %s", (role, attendu) => {
    expect(peutVoirReleves(avec(role))).toBe(attendu);
    // Le LECTEUR ne propose que depuis SON releve : l'auteur est passe ; les autres roles ne dependent pas de l'auteur.
    expect(peutProposerMiseAJour({ ...avec(role), id: "moi" }, "moi")).toBe(attendu);
  });
  it("D-C1-6 (contrat 14.7, mineur 4) : un LECTEUR ne propose pas depuis le releve d'un autre, ni sans auteur connu", () => {
    expect(peutProposerMiseAJour({ ...avec("LECTEUR"), id: "moi" }, "collegue")).toBe(false);
    expect(peutProposerMiseAJour({ ...avec("LECTEUR"), id: "moi" }, null)).toBe(false);
    expect(peutProposerMiseAJour({ ...avec("INSPECTEUR"), id: "moi" }, "collegue")).toBe(true);
  });
  it.each([["ADMIN", true], ["GESTIONNAIRE", true], ["INSPECTEUR", false], ["LECTEUR", false]])("%s : tranche = %s", (role, attendu) => {
    expect(peutValiderMiseAJour(avec(role))).toBe(attendu);
  });
  it("sans le module `inspections`, seul l'ADMIN (exempté) y a accès", () => {
    expect(peutVoirReleves(avec("GESTIONNAIRE", []))).toBe(false);
    expect(peutVoirSuperposition(avec("GESTIONNAIRE", []))).toBe(false);
    expect(peutVoirReleves(avec("ADMIN", []))).toBe(true);
    expect(peutVoirReleves(null)).toBe(false);
  });
  it("la superposition est ouverte à tout compte qui a le module, même sans droit de lire les relevés", () => {
    expect(peutVoirSuperposition(avec("LECTEUR"))).toBe(true);
    expect(peutVoirSuperposition(avec("VISITEUR"))).toBe(true);
    expect(peutVoirReleves(avec("VISITEUR"))).toBe(false);
  });
  it("D-C1-6 : un LECTEUR sans le module `inspections` ne lit ni ne propose rien", () => {
    expect(peutVoirReleves(avec("LECTEUR", []))).toBe(false);
    expect(peutProposerMiseAJour(avec("LECTEUR", []))).toBe(false);
  });
  it("l'auteur d'une proposition est reconnu par son identifiant", () => {
    expect(estAuteurDeLaProposition(miseAJour(), "u-agent")).toBe(true);
    expect(estAuteurDeLaProposition(miseAJour(), "u-resp")).toBe(false);
    expect(estAuteurDeLaProposition(miseAJour(), undefined)).toBe(false);
  });
});

describe("Erreurs du contrat, en français", () => {
  const cas: [string, ReturnType<typeof erreurHttp>, RegExp, boolean][] = [
    ["400 PARAMETRES_INVALIDES", erreurHttp(400, { error: "x", code: "PARAMETRES_INVALIDES" }), /incomplète ou invalide/, false],
    ["403 ROLE_INSUFFISANT", erreurHttp(403, { error: "x", code: "ROLE_INSUFFISANT" }), /rôle ne permet pas/, false],
    ["403 AUTO_VALIDATION", erreurHttp(403, { error: "x", code: "AUTO_VALIDATION" }), /ne pouvez pas trancher/, false],
    ["403 HORS_DELEGATION", erreurHttp(403, { error: "x", code: "HORS_DELEGATION" }), /autre validateur est désigné/, false],
    ["404 INTROUVABLE", erreurHttp(404, { error: "x", code: "INTROUVABLE" }), /n'existe plus ou n'est pas dans votre périmètre/, false],
    ["409 OFFICIEL_PLUS_RECENT", erreurHttp(409, { error: "x", code: "OFFICIEL_PLUS_RECENT" }), /officielle plus récente/, false],
    ["409 DEJA_PROPOSEE", erreurHttp(409, { error: "x", code: "DEJA_PROPOSEE", miseAJourId: "m" }), /déjà une mise à jour proposée/, false],
    ["409 CLE_REUTILISEE", erreurHttp(409, { error: "x", code: "CLE_REUTILISEE" }), /contenu différent/, false],
    ["409 MISE_A_JOUR_PLUS_RECENTE_VALIDEE", erreurHttp(409, { error: "x", code: "MISE_A_JOUR_PLUS_RECENTE_VALIDEE" }), /plus récente a déjà été validée/, false],
    ["409 TRANSITION_INTERDITE", erreurHttp(409, { error: "x", code: "TRANSITION_INTERDITE" }), /déjà été tranchée/, false],
    ["409 DECISION_CONCURRENTE", erreurHttp(409, { error: "x", code: "DECISION_CONCURRENTE" }), /vient de trancher/, false],
    ["422 VALEUR_NON_AUTORISEE", erreurHttp(422, { error: "x", code: "VALEUR_NON_AUTORISEE" }), /choisissez Bon, Moyen, Mauvais ou Critique/, false],
    ["422 RELEVE_NON_RATTACHE", erreurHttp(422, { error: "x", code: "RELEVE_NON_RATTACHE" }), /confirmer le rattachement/, false],
    ["422 RELEVE_NON_RETENU", erreurHttp(422, { error: "x", code: "RELEVE_NON_RETENU" }), /rejeté, remplacé ou n'est qu'un brouillon/, false],
    ["422 DATE_DE_CONSTAT_FUTURE", erreurHttp(422, { error: "x", code: "DATE_DE_CONSTAT_FUTURE" }), /dans le futur/, false],
    ["422 COMMENTAIRE_REQUIS", erreurHttp(422, { error: "x", code: "COMMENTAIRE_REQUIS" }), /motif est obligatoire/, false],
    ["503", erreurHttp(503, { error: "indisponible" }), /momentanément indisponible/, true],
  ];
  it.each(cas)("%s est expliqué", (_nom, err, motif, retentable) => {
    const e = erreurTerrain(err);
    expect(e.message).toMatch(motif);
    expect(e.retentable).toBe(retentable);
  });
  it("sans réponse (réseau coupé) : la saisie est dite conservée et l'envoi retentable", () => {
    const e = erreurTerrain(new Error("Network Error"));
    expect(e).toMatchObject({ statut: null, retentable: true });
    expect(e.message).toContain("votre saisie est conservée");
  });
  it("l'explication du serveur (refus de gouvernance, 409 « plus récent ») est gardée en complément", () => {
    const e = erreurTerrain(erreurHttp(409, { error: "x", code: "MISE_A_JOUR_PLUS_RECENTE_VALIDEE", explication: "Une validation du 02/11 est plus récente." }));
    expect(e.message).toContain("Une validation du 02/11 est plus récente.");
  });
  it("un code inconnu garde le texte du serveur, sinon une phrase par statut ; rien n'est inventé", () => {
    expect(erreurTerrain(erreurHttp(409, { error: "Texte du serveur", code: "NOUVEAU_CODE" })).message).toBe("Texte du serveur");
    expect(erreurTerrain(erreurHttp(422, {})).message).toContain("règles du référentiel");
  });
  it("la synchronisation : refus en français, DEJA_PROPOSEE est un succès déguisé", () => {
    expect(messageRefusSynchro("MISE_A_JOUR_REFUSEE:OFFICIEL_PLUS_RECENT")).toContain("officielle plus récente");
    expect(messageRefusSynchro("MOTIF_INCONNU")).toContain("MOTIF_INCONNU");
    expect(estDejaProposee("MISE_A_JOUR_REFUSEE:DEJA_PROPOSEE")).toBe(true);
    expect(estDejaProposee("MISE_A_JOUR_REFUSEE:OFFICIEL_PLUS_RECENT")).toBe(false);
  });
});

describe("Relevé source (écran de validation)", () => {
  it("une observation : type, gravité telle qu'écrite, date de constat, auteur, photos ; rien n'est converti en état", () => {
    const s = normaliserReleveSource("OBSERVATION", { type: "DEGRADATION", gravite: "FORTE", description: "Affaissement", observeA: "2026-11-03T08:12:00Z", agentId: "u-agent", medias: [{ chemin: "a.jpg" }, { chemin: "b.jpg" }] });
    expect(s).toMatchObject({ libelle: "degradation", graviteTexte: "gravité forte", constateLe: "2026-11-03T08:12:00Z", auteurId: "u-agent", fichiers: ["a.jpg", "b.jpg"] });
    expect(s).not.toHaveProperty("etat");
  });
  it("un défaut : libellé du catalogue, gravité sur 5 ; une inspection : photos en liste de noms", () => {
    expect(normaliserReleveSource("DEFAUT", { catalogue: { libelle: "Nid de poule" }, gravite: 3, constateA: "2026-11-03", medias: [] })).toMatchObject({ libelle: "Nid de poule", graviteTexte: "gravité 3 sur 5" });
    expect(normaliserReleveSource("DEFAUT", { constateParId: "u-releveur" }).auteurId).toBe("u-releveur");
    expect(normaliserReleveSource("INSPECTION", { etatObserve: "MAUVAIS", photos: ["p.jpg"], inspecteurId: "u1", dateInspection: "2026-11-03" })).toMatchObject({ fichiers: ["p.jpg"], auteurId: "u1" });
  });
  it("une portion n'a ni photo ni texte propres", () => {
    expect(normaliserReleveSource("PORTION", {})).toMatchObject({ fichiers: [], description: null });
  });
});

describe("Provenance et nouveaux refus (sans effet quand les champs manquent)", () => {
  it("la superposition dit qu'un état officiel écrit par une inspection n'a pas été validé, seulement quand le serveur le dit", () => {
    const sans = elementSuperposition();
    expect(phrasesSuperposition(sans)).toHaveLength(1);
    const avec = elementSuperposition({ etatOfficielProvenance: { mention: "Écrit directement par une inspection, non validé par un tiers" } });
    expect(phrasesSuperposition(avec)).toEqual([phrasesSuperposition(sans)[0], "État officiel : Écrit directement par une inspection, non validé par un tiers"]);
    expect(phrasesSuperposition(elementSuperposition({ etatOfficielProvenance: { mention: null } }))).toHaveLength(1);
  });
  it.each([
    ["RELEVE_PLUS_RETENU", 409, /ne fonde plus cette mise à jour/],
    ["CIBLE_SUPPRIMEE", 409, /cible a été supprimée/],
    ["OFFICIEL_MODIFIE_DEPUIS_LA_PROPOSITION", 409, /a changé depuis la proposition.*écraserait la valeur courante/],
    ["MODULE_NON_AUTORISE", 403, /module nécessaire/],
  ])("le code %s est expliqué", (code, statut, motif) => {
    expect(erreurTerrain(erreurHttp(statut as number, { error: "x", code })).message).toMatch(motif as RegExp);
  });
  it("un 404 qui désigne le relevé le dit ; sans ce champ, la phrase habituelle", () => {
    expect(erreurTerrain(erreurHttp(404, { error: "x", code: "INTROUVABLE", reference: "releve" })).message).toContain("Ce relevé n'existe plus");
    expect(erreurTerrain(erreurHttp(404, { error: "x", code: "INTROUVABLE" })).message).toContain("Cet élément n'existe plus");
  });
});

describe("Cible d'une proposition faite depuis une épingle (le serveur refuse le tronçon pour un relevé d'ouvrage)", () => {
  const troncon = { libelle: "GN N0001", etat: "BON" as const, revetement: "BITUME" };
  const ouvrage = { libelle: "Pont exemple", etat: "MOYEN" as const };
  it("relevé de tronçon : le tronçon, avec sa valeur officielle", () => {
    expect(ciblesProposables(epingle(), troncon, undefined)).toEqual([{ type: "TRONCON", id: "t-1", libelle: "GN N0001", etatOfficiel: "BON", revetementOfficiel: "BITUME" }]);
  });
  it("relevé d'ouvrage, même rattaché aussi à un tronçon : l'ouvrage SEUL", () => {
    expect(ciblesProposables(epingle({ ouvrageId: "o-1" }), troncon, ouvrage)).toEqual([{ type: "OUVRAGE", id: "o-1", libelle: "Pont exemple", etatOfficiel: "MOYEN" }]);
  });
  it("relevé à confirmer ou sans rattachement : aucune cible ; élément absent de la carte : libellé générique", () => {
    expect(ciblesProposables(epingle({ rattachement: "A_CONFIRMER" }), troncon, undefined)).toEqual([]);
    expect(ciblesProposables(epingle({ tronconId: null }), undefined, undefined)).toEqual([]);
    expect(ciblesProposables(epingle(), undefined, undefined)[0]).toMatchObject({ libelle: "ce tronçon", etatOfficiel: null });
  });
  it("le refus de synchronisation DEJA_EXISTANTE est dit en français", () => {
    expect(messageRefusSynchro("MISE_A_JOUR_REFUSEE:DEJA_EXISTANTE")).toContain("existe déjà sur le serveur");
  });
});

describe("Contrat corrigé après la revue du backend", () => {
  it("auteur et identifiant du relevé nuls (compte ni auteur ni responsable) : la phrase ne nomme personne et n'invente rien", () => {
    const c = constat({ constatePar: null, source: { type: "OBSERVATION", id: null } });
    expect(phraseConstate(c)).toBe("État officiel : Bon ; constaté le 03/11 : Mauvais (non validé)");
  });
  it("état officiel écrit sans validation d'un tiers : la mention est dite même si le serveur n'envoie pas la phrase", () => {
    expect(mentionProvenance({ source: "INSPECTION_TERRAIN", valideParUnTiers: false, mention: null })).toBe(MENTION_INSPECTION_NON_VALIDEE);
    expect(MENTION_INSPECTION_NON_VALIDEE).toBe("Écrit directement par une inspection, non validé par un tiers");
    expect(mentionProvenance({ valideParUnTiers: true, mention: null })).toBeNull();
    expect(mentionProvenance({ valideParUnTiers: null })).toBeNull();
    expect(mentionProvenance(null)).toBeNull();
    expect(phrasesSuperposition(elementSuperposition({ etatOfficielProvenance: { valideParUnTiers: false } })).at(-1)).toBe(`État officiel : ${MENTION_INSPECTION_NON_VALIDEE}`);
  });
  it("le relevé écarté est expliqué par la phrase du serveur, sinon par son motif", () => {
    const m = (etat: Record<string, unknown>) => miseAJour({ releve: { type: "OBSERVATION", id: "o", etat } });
    expect(releveEcarte(m({ retenu: false }))).toBe(true);
    expect(releveEcarte(m({ retenu: true }))).toBe(false);
    expect(releveEcarte(miseAJour())).toBe(false);
    expect(explicationReleveEcarte(m({ retenu: false, explication: "Phrase du serveur." }))).toBe("Phrase du serveur.");
    expect(explicationReleveEcarte(m({ retenu: false, motif: "RELEVE_RATTACHE_AILLEURS" }))).toBe("Le relevé d'origine est désormais rattaché ailleurs.");
  });
  it("valider exige le module de la cible ; l'ADMIN en est exempté", () => {
    const g = (modulesAutorises: string[]) => ({ role: "GESTIONNAIRE", modulesAutorises });
    expect(aLeModuleDeLaCible(g(["inspections"]), "TRONCON")).toBe(false);
    expect(aLeModuleDeLaCible(g(["inspections", "troncons"]), "TRONCON")).toBe(true);
    expect(aLeModuleDeLaCible(g(["inspections", "troncons"]), "OUVRAGE")).toBe(false);
    expect(aLeModuleDeLaCible(g(["ouvrages"]), "OUVRAGE")).toBe(true);
    expect(aLeModuleDeLaCible({ role: "ADMIN", modulesAutorises: [] }, "OUVRAGE")).toBe(true);
    expect(moduleDeLaCible("OUVRAGE").libelle).toBe("Ouvrages d'art");
  });
  it("409 « officiel modifié » : les deux valeurs sont rendues pour la comparaison", () => {
    const e = erreurTerrain(erreurHttp(409, { error: "x", code: "OFFICIEL_MODIFIE_DEPUIS_LA_PROPOSITION", valeurAuMomentDeLaProposition: "BON", valeurCourante: "CRITIQUE" }));
    expect(e.ecart).toEqual({ auMomentDeLaProposition: "BON", courante: "CRITIQUE" });
    expect(e.retentable).toBe(false);
    expect(erreurTerrain(erreurHttp(409, { error: "x", code: "CIBLE_SUPPRIMEE" })).ecart).toBeUndefined();
  });
  it("400 (curseur invalide, caractère nul) : une phrase qui vaut pour une lecture comme pour une saisie", () => {
    expect(erreurTerrain(erreurHttp(400, { error: "Curseur invalide.", code: "PARAMETRES_INVALIDES" })).message).toBe("La demande est incomplète ou invalide. Vérifiez la saisie ou rechargez l'écran.");
  });
});
