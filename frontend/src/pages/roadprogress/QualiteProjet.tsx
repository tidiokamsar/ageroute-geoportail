import type { ChronologieRp, EvenementRp } from "../../lib/roadprogressApi";
import { dateCourte, type OuvrageProjet, type ReponseCarteProjet, STATUTS_VALIDATION } from "../../lib/roadprogressCarte";

/**
 * Bloc « Qualité des données » de la fiche projet (§6.1 du cahier) : complétude, fraîcheur (dernière date connue par
 * type de donnée), conflits, localisation incertaine, données sans date.
 *
 * CE SONT DES CONSTATS, PAS DES SCORES : tout est calculé à l'affichage à partir des seules données servies à votre
 * compte ; aucune note, aucun pourcentage, aucun avancement (la couverture documentaire n'est pas un taux de
 * réalisation, cahier §7.3). Les dates de fraîcheur sont des dates métier de chaque source ; la date de mise à jour du
 * projet est une date système, libellée comme telle, jamais confondue avec une validation.
 */

function derniere(dates: (string | null | undefined)[]): string | null {
  const valides = dates.filter((d): d is string => typeof d === "string" && Number.isFinite(Date.parse(d)));
  return valides.length ? valides.reduce((a, b) => (Date.parse(a) > Date.parse(b) ? a : b)) : null;
}

function datesMetier(e: EvenementRp): string | null {
  return e.date ?? null;
}

function LigneQ({ libelle, children }: { libelle: string; children: React.ReactNode }) {
  return <div className="grid grid-cols-[11rem_1fr] gap-2 py-0.5 text-sm"><dt className="text-gray-700">{libelle}</dt><dd className="text-gray-900">{children}</dd></div>;
}

function SectionQ({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <section aria-label={titre} className="mt-3">
      <h4 className="text-sm font-semibold text-navy">{titre}</h4>
      <dl className="mt-1">{children}</dl>
    </section>
  );
}

export function QualiteProjet({ donnees, chrono, ouvrages }: {
  donnees: ReponseCarteProjet;
  chrono: ChronologieRp | undefined;
  ouvrages: OuvrageProjet[];
}) {
  const { projet, provenance, sections, activitesHorsSection, comptes } = donnees;
  const toutesActivites = [...sections.flatMap((s) => s.activites), ...activitesHorsSection];
  const sansDate = toutesActivites.filter((a) => !a.debutLe && !a.finLe).length;
  const validees = toutesActivites.filter((a) => a.statutValidation === "VALIDE").length;
  const bornesAuDela = sections.filter((s) => s.bornesAuDelaDuTrace).length;
  const portionsRemplacees = sections.filter((s) => s.portionRemplacee === true).length;
  const motifsSansGeometrie = [...new Set(sections.filter((s) => s.sansGeometrie).map((s) => s.sansGeometrie as string))];
  const frChrono = chrono?.evenements.filter((e) => e.type === "PHOTO" || e.type === "PHOTO_OT").map(datesMetier) ?? [];
  const obsChrono = chrono?.evenements.filter((e) => e.type === "OBSERVATION").map(datesMetier) ?? [];
  const docChrono = chrono?.evenements.filter((e) => e.type === "DOCUMENT").map(datesMetier) ?? [];
  const misChrono = chrono?.evenements.filter((e) => e.type === "MISSION").map(datesMetier) ?? [];
  const fraicheur: (string | null)[] = [
    projet.updatedAt, derniere(sections.map((s) => s.creeLe)), derniere(toutesActivites.map((a) => a.debutLe ?? a.finLe)),
    derniere(obsChrono), derniere(frChrono), derniere(docChrono), derniere(misChrono),
    provenance.inventaire?.dateReference ?? null,
  ];
  const quelqueChoseDate = fraicheur.some((f) => f !== null);
  const conflits = [
    ...(bornesAuDela ? [`${bornesAuDela} section(s) dont une borne déclarée dépasse le tracé (arrêtée au tracé et signalée)`] : []),
    ...(portionsRemplacees ? [`${portionsRemplacees} portion(s) homogène(s) remplacée(s) : le contexte patrimonial affiché n'est pas la version en cours`] : []),
    ...(comptes.sectionsRetirees ? [`${comptes.sectionsRetirees} section(s) retirée(s) du chantier (motifs servis dans l'onglet Carte et sections)`] : []),
  ];

  return (
    <section aria-labelledby="rp-qualite-titre">
      <h3 id="rp-qualite-titre" className="text-sm font-semibold text-navy">Qualité des données de ce dossier</h3>
      <p className="text-xs text-gray-700">
        Constats calculés à l'affichage à partir des seules données servies à votre compte. Aucun score ni pourcentage :
        la couverture documentaire n'est pas un avancement.
      </p>

      <SectionQ titre="Complétude : ce que le dossier porte, bloc par bloc">
        <LigneQ libelle="Identification">{projet.intitule ? `renseigné (${projet.region?.nom ? `région ${projet.region.nom}` : "région non renseignée"})` : "Non renseigné"}</LigneQ>
        <LigneQ libelle="PK déclarés">{projet.pkDebut === null && projet.pkFin === null ? "Non renseignés" : "renseignés"}</LigneQ>
        <LigneQ libelle="Dates prévues">{projet.dateDebutPrevue || projet.dateFinPrevue ? "renseignées" : "Non renseignées"}</LigneQ>
        <LigneQ libelle="Dates réelles">{projet.dateDebutReelle || projet.dateFinReelle ? "renseignées" : "Non renseignées"}</LigneQ>
        <LigneQ libelle="Localisation">
          {comptes.sectionsSansGeometrie === 0 && sections.length > 0
            ? "sections localisées"
            : `${comptes.sectionsSansGeometrie} section(s) sur ${sections.length} sans localisation`}
        </LigneQ>
        <LigneQ libelle="Provenance inventaire">
          {!projet.referenceReseauNational
            ? "sans objet (chantier hors inventaire du réseau national)"
            : provenance.inventaire === null
              ? "hors de vos modules (détail réservé au module Tronçons)"
              : provenance.inventaire.situation
                ? `renseignée (situation au ${dateCourte(provenance.inventaire.dateReference)})`
                : "référence absente de l'import actif du réseau national"}
        </LigneQ>
        <LigneQ libelle="Sections">{sections.length} en vigueur, {comptes.sectionsRetirees} retirée(s)</LigneQ>
        <LigneQ libelle="Activités">{toutesActivites.length} documentée(s) dont {validees} validée(s)</LigneQ>
        <LigneQ libelle="Ouvrages">{ouvrages.length} rattaché(s) par la règle du tronçon</LigneQ>
        <LigneQ libelle="Médias et documents">
          {chrono ? `${chrono.evenements.filter((e) => e.type === "PHOTO" || e.type === "PHOTO_OT").length} photo(s), ${chrono.evenements.filter((e) => e.type === "AUDIO").length} note(s) audio, ${chrono.evenements.filter((e) => e.type === "DOCUMENT").length} document(s)` : "chargement…"}
        </LigneQ>
      </SectionQ>

      <SectionQ titre="Fraîcheur : dernière date connue par type de donnée">
        <LigneQ libelle="Projet">{projet.updatedAt ? `${dateCourte(projet.updatedAt)} (mise à jour du module Chantiers, date système)` : "Non renseignée"}</LigneQ>
        <LigneQ libelle="Sections">{dateCourte(derniere(sections.map((s) => s.creeLe)))}</LigneQ>
        <LigneQ libelle="Activités">{dateCourte(derniere(toutesActivites.map((a) => a.debutLe ?? a.finLe)))}</LigneQ>
        <LigneQ libelle="Observations">{dateCourte(derniere(obsChrono))}</LigneQ>
        <LigneQ libelle="Photos">{dateCourte(derniere(frChrono))}</LigneQ>
        <LigneQ libelle="Documents">{dateCourte(derniere(docChrono))}</LigneQ>
        <LigneQ libelle="Missions">{dateCourte(derniere(misChrono))}</LigneQ>
        <LigneQ libelle="Inventaire national">{provenance.inventaire?.dateReference ? `${dateCourte(provenance.inventaire.dateReference)} (date de référence du fichier source)` : "Non renseignée"}</LigneQ>
        <p className="mt-1 text-xs text-gray-700">
          {quelqueChoseDate
            ? "Chaque ligne est la dernière date métier de sa source : une donnée plus fraîche n'existe pas dans ce dossier."
            : "Aucune date connue : le dossier est entièrement sans date."}
        </p>
      </SectionQ>

      <SectionQ titre="Conflits et anomalies de cohérence">
        {conflits.length === 0
          ? <p className="text-sm text-gray-700">Aucun conflit détecté dans les données servies.</p>
          : <ul className="list-disc pl-5 text-sm">{conflits.map((c) => <li key={c}>{c}</li>)}</ul>}
      </SectionQ>

      <SectionQ titre="Localisation incertaine">
        <LigneQ libelle="Emprise du projet">
          {donnees.emprise
            ? "géométrie du projet posée (validation d'une proposition de localisation)"
            : sections.length > 0
              ? "pas de géométrie propre : le projet se dessine par ses sections en vigueur"
              : "aucune localisation (ni géométrie propre, ni section localisable) : listé, jamais placé"}
        </LigneQ>
        {motifsSansGeometrie.map((m) => <LigneQ key={m} libelle="Motif">{m}</LigneQ>)}
        {comptes.sectionsSansGeometrie > 0 && (
          <LigneQ libelle="À retenir">{`${comptes.sectionsSansGeometrie} section(s) listée(s) sans être dessinée(s) ; leur longueur ne se calcule pas.`}</LigneQ>
        )}
      </SectionQ>

      <SectionQ titre="Données sans date">
        <LigneQ libelle="Activités">{sansDate} activité(s) sans aucune date : comptées, jamais placées dans une période.</LigneQ>
        <LigneQ libelle="Chronologie">
          {chrono
            ? `${chrono.sansDate.photos} photo(s), ${chrono.sansDate.audios ?? 0} note(s) audio et ${chrono.sansDate.missions} mission(s) sans date exploitable${comptes.activitesNonDateesEcartees ? ` ; ${comptes.activitesNonDateesEcartees} activité(s) écartée(s) du filtre de période` : ""}.`
            : "chargement…"}
        </LigneQ>
        <p className="mt-1 text-xs text-gray-700">Un événement sans date reste visible, groupé à part : aucune date ne lui est fabriquée.</p>
      </SectionQ>

      <SectionQ titre="États de validation documentés">
        <LigneQ libelle="Par état">
          {STATUTS_VALIDATION.map((s) => `${toutesActivites.filter((a) => a.statutValidation === s).length} ${s}`).join(" · ")}
        </LigneQ>
        <p className="mt-1 text-xs text-gray-700">Documenté n'est pas validé : le détail de chaque décision se lit dans l'historique de la fiche de l'activité.</p>
      </SectionQ>
    </section>
  );
}
