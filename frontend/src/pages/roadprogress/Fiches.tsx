import { useState } from "react";
import { Link } from "react-router-dom";
import { TYPE_OUVRAGE_LABEL } from "../geoportail/symbols";
import { symbole } from "../../features/geoportail/map/symbology";
import {
  messageErreur, messageErreurModule, useActivite, useFicheSection, useInspectionsOuvrage, useOrdresTravauxOuvrage,
} from "../../lib/roadprogressCarteApi";
import {
  LIBELLES_ONGLET, NOTE_PK, ONGLETS_PROJET, bornesSection, dateCourte, etatVisuel, metres, periodeActivite, pkDeclare,
  rechercherPk, statutChantierVisuel, type Activite, type InspectionOuvrage, type Inventaire, type OngletProjet,
  type OuvrageProjet, type ReponseCarteProjet, type ResultatPk, type ResumeEtats, STATUTS_VALIDATION,
} from "../../lib/roadprogressCarte";
import { EtatActivite, ResumeEtatsActivites } from "./Etats";
import { Onglets, PanneauOnglet } from "./Onglets";

/**
 * Fiches de CONSULTATION en lecture seule (cahier 35 et addendum : « fiche metier source ou fiche de consultation clairement
 * identifiee » ; dossiers 360 du §6 pour les onglets, la qualite, les inspections et la fiche d'activite).
 * Aucune n'ecrit : la saisie reste dans les modules sources. La fiche complete d'un ouvrage est celle du geoportail (lien), pas une seconde.
 */

export const Ligne = ({ libelle, children }: { libelle: string; children: React.ReactNode }) => (
  <div className="grid grid-cols-[9rem_1fr] gap-2 py-0.5 text-sm"><dt className="text-gray-700">{libelle}</dt><dd className="text-gray-900">{children}</dd></div>
);

const MENTION_CONSULTATION = "Fiche de consultation (lecture seule). Les données se modifient dans leur module source.";

export function ListeActivites({ activites, titre, onChoisirActivite }: { activites: Activite[]; titre: string; onChoisirActivite?: (id: string) => void }) {
  return (
    <section aria-label={titre}>
      <h3 className="mt-3 text-sm font-semibold text-navy">{titre} ({activites.length})</h3>
      {activites.length === 0 ? (
        <p className="text-sm text-gray-700">Aucune activité documentée{titre.includes("filtres") ? " avec ces filtres" : ""}.</p>
      ) : (
        <ul className="mt-1 space-y-2">
          {activites.map((a) => {
            const corps = (
              <>
                <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{a.libelle}</span><EtatActivite statut={a.statutValidation} /></div>
                <p className="text-gray-800">{periodeActivite(a)}</p>
                <p className="text-xs text-gray-700">Source : {a.source} · Documentée par {a.auteur ?? "Non renseigné"} le {dateCourte(a.documenteeLe)}</p>
                {a.notes && <p className="text-xs text-gray-700">{a.notes}</p>}
              </>
            );
            return (
              <li key={a.id} className="rounded border border-gray-200 p-2 text-sm">
                {onChoisirActivite ? (
                  <button
                    type="button"
                    onClick={() => onChoisirActivite(a.id)}
                    className="min-h-11 w-full text-left hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
                    aria-label={`${a.libelle}, ${periodeActivite(a)} : ouvrir la fiche de l'activité`}
                  >
                    {corps}
                  </button>
                ) : corps}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const LIBELLES_SITUATION: Record<string, string> = {
  CONSTRUCTION_EN_COURS: "Construction en cours", RECONSTRUCTION_EN_COURS: "Reconstruction en cours", MARCHE_ATTRIBUE: "Marché attribué",
  EN_PROJET: "En projet", ACHEVE_CONFIRME: "Achevé (confirmé)", SITUATION_PARTICULIERE: "Situation particulière", A_VERIFIER: "À vérifier",
  SANS_INFORMATION: "Aucuns travaux signalés",
};

export function BlocInventaire({ inventaire, reference }: { inventaire: Inventaire | null; reference: string | null }) {
  if (!reference) return null;
  if (!inventaire) return <Ligne libelle="Inventaire">Référence {reference} (détail réservé au module Tronçons)</Ligne>;
  if (!inventaire.situation) return <Ligne libelle="Inventaire">Référence {reference} absente de l'import actif du réseau national</Ligne>;
  return (
    <>
      <Ligne libelle="Inventaire">{reference} : {LIBELLES_SITUATION[inventaire.situation] ?? inventaire.situation} (situation au {dateCourte(inventaire.dateReference)})</Ligne>
      {inventaire.mention && <Ligne libelle="Mention du fichier">« {inventaire.mention} »</Ligne>}
    </>
  );
}

function RecherchePk({ projet, ouvrages, onChoisirOuvrage }: { projet: { pkDebut: number | null; pkFin: number | null }; ouvrages: OuvrageProjet[]; onChoisirOuvrage: (id: string) => void }) {
  const [valeur, setValeur] = useState("");
  const [resultat, setResultat] = useState<ResultatPk | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  return (
    <section aria-labelledby="rp-pk-titre" className="mt-3">
      <h3 id="rp-pk-titre" className="text-sm font-semibold text-navy">Rechercher un PK</h3>
      <form
        className="mt-1 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const v = Number(valeur.replace(",", "."));
          if (!valeur.trim() || !Number.isFinite(v) || v < 0) { setErreur("Saisissez un PK en kilomètres, par exemple 12,4."); setResultat(null); return; }
          setErreur(null);
          setResultat(rechercherPk(v, projet, ouvrages));
        }}
      >
        <label htmlFor="rp-pk" className="sr-only">PK en kilomètres</label>
        <input id="rp-pk" inputMode="decimal" value={valeur} onChange={(e) => setValeur(e.target.value)} placeholder="PK (km)" aria-describedby="rp-pk-note" className="min-h-11 w-28 rounded border border-gray-300 px-2 text-sm" />
        <button type="submit" className="min-h-11 rounded border border-navy px-3 text-sm font-medium text-navy hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60">Chercher</button>
      </form>
      <p id="rp-pk-note" className="mt-1 text-xs text-gray-700">{NOTE_PK}</p>
      <div aria-live="polite">
        {erreur && <p className="text-sm text-red-700">{erreur}</p>}
        {resultat && (
          <div className="mt-1 text-sm">
            <p>{resultat.message}</p>
            {resultat.ouvragesProches.length > 0 ? (
              <p>Ouvrage(s) au PK déclaré le plus proche :{" "}
                {resultat.ouvragesProches.map((o, i) => (
                  <span key={o.id}>{i > 0 && ", "}<button type="button" className="underline text-navy" onClick={() => onChoisirOuvrage(o.id)}>{o.nom} ({pkDeclare(o.pk)})</button></span>
                ))}
              </p>
            ) : <p>Aucun ouvrage du projet ne porte de PK déclaré.</p>}
          </div>
        )}
      </div>
    </section>
  );
}

/** Resume par etat de TOUTES les activites servies (sections et hors section), sans fusion ni score. */
function resumeGlobal(donnees: ReponseCarteProjet): ResumeEtats {
  const toutes = [...donnees.sections.flatMap((s) => s.activites), ...donnees.activitesHorsSection];
  const r: ResumeEtats = { A_VALIDER: 0, VALIDE: 0, A_CORRIGER: 0, REJETE: 0 };
  for (const a of toutes) if ((STATUTS_VALIDATION as readonly string[]).includes(a.statutValidation)) r[a.statutValidation as keyof ResumeEtats] += 1;
  return r;
}

function derniereDate(dates: (string | null | undefined)[]): string | null {
  const valides = dates.filter((d): d is string => typeof d === "string" && Number.isFinite(Date.parse(d)));
  return valides.length ? valides.reduce((a, b) => (Date.parse(a) > Date.parse(b) ? a : b)) : null;
}

export function FicheProjet(props: {
  donnees: ReponseCarteProjet;
  ouvrages: OuvrageProjet[];
  methodeOuvrages: string | null;
  filtreActif: boolean;
  sectionChoisie: string | null;
  onglet: OngletProjet;
  onOnglet: (o: OngletProjet) => void;
  onChoisirSection: (id: string) => void;
  onChoisirOuvrage: (id: string) => void;
  onChoisirActivite: (id: string) => void;
  onFermer: () => void;
  contenus: {
    medias: React.ReactNode;
    terrain: React.ReactNode;
    documents: React.ReactNode;
    chronologie: React.ReactNode;
    qualite: React.ReactNode;
  };
}) {
  const { projet, provenance, sections, sectionsRetirees, activitesHorsSection, comptes, tronque } = props.donnees;
  const v = statutChantierVisuel(projet.statut);
  const etats = resumeGlobal(props.donnees);
  const dernierConstat = derniereDate([...props.donnees.sections.flatMap((s) => s.activites).map((a) => a.debutLe ?? a.finLe), ...activitesHorsSection.map((a) => a.debutLe ?? a.finLe)]);
  const activitesParSection = props.donnees.sections.filter((s) => s.activites.length > 0);
  return (
    <article aria-labelledby="rp-fiche-projet" className="text-sm">
      <div className="flex items-start justify-between gap-2">
        <h2 id="rp-fiche-projet" className="text-base font-semibold text-navy">{projet.intitule}</h2>
        <button type="button" onClick={props.onFermer} className="min-h-11 shrink-0 rounded border border-gray-300 px-3 text-sm hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60">Retour à la carte nationale</button>
      </div>
      <p className="text-xs text-gray-700">{MENTION_CONSULTATION}</p>

      <Onglets onglets={ONGLETS_PROJET.map((c) => ({ cle: c, libelle: LIBELLES_ONGLET[c] }))} actif={props.onglet} onChoisir={props.onOnglet} etiquette="Onglets du dossier du projet" />

      <PanneauOnglet cle="synthese" actif={props.onglet}>
        <dl className="mt-2">
          <Ligne libelle="Statut">{v.libelle} (module Chantiers)</Ligne>
          <Ligne libelle="Région">{projet.region?.nom ?? "Non renseignée"}</Ligne>
          <Ligne libelle="PK déclarés">{projet.pkDebut === null && projet.pkFin === null ? "Non renseignés" : `${pkDeclare(projet.pkDebut)} à ${pkDeclare(projet.pkFin)}`}</Ligne>
          <Ligne libelle="Dates prévues">{dateCourte(projet.dateDebutPrevue)} au {dateCourte(projet.dateFinPrevue)}</Ligne>
          <Ligne libelle="Dates réelles">{dateCourte(projet.dateDebutReelle)} au {dateCourte(projet.dateFinReelle)}</Ligne>
          <Ligne libelle="Avancement">{projet.avancementSaisi} % (saisi à la main dans le module Chantiers, non calculé ici)</Ligne>
          <Ligne libelle="Source">{provenance.systeme}</Ligne>
          <BlocInventaire inventaire={provenance.inventaire} reference={projet.referenceReseauNational} />
          <Ligne libelle="Emprise">{props.donnees.emprise ? "géométrie du projet posée" : sections.length > 0 ? "pas de géométrie propre : dessiné par ses sections en vigueur" : "aucune localisation : listé, jamais placé"}</Ligne>
          <Ligne libelle="Dernier constat">{dernierConstat ? `${dateCourte(dernierConstat)} (date métier la plus récente des activités documentées)` : "aucune activité datée"}</Ligne>
          <Ligne libelle="Fraîcheur">{projet.updatedAt ? `${dateCourte(projet.updatedAt)} (mise à jour du module, date système)` : "Non renseignée"}</Ligne>
        </dl>
        <div className="mt-2"><ResumeEtatsActivites etats={etats} /></div>
        <p className="mt-1"><Link to="/chantiers" className="text-navy underline">Ouvrir le module Chantiers</Link></p>
      </PanneauOnglet>

      <PanneauOnglet cle="sections" actif={props.onglet}>
        <p className="mt-2 text-xs text-gray-700">La carte au centre dessine les sections en vigueur ; les retirées restent listées ici, jamais dessinées.</p>
        <section aria-label="Sections de travaux" className="mt-2">
          <h3 className="text-sm font-semibold text-navy">Sections en vigueur ({comptes.sections})</h3>
          {comptes.sectionsSansGeometrie > 0 && <p className="text-xs text-amber-900">{comptes.sectionsSansGeometrie} section(s) sans localisation : listées, non dessinées.</p>}
          {tronque.sections && <p className="text-xs text-amber-900">Liste tronquée : toutes les sections ne sont pas affichées.</p>}
          {sections.length === 0 ? <p className="text-gray-700">Aucune section de travaux liée à ce chantier.</p> : (
            <ul className="mt-1 divide-y divide-gray-100 rounded border border-gray-200">
              {sections.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    aria-pressed={props.sectionChoisie === s.id}
                    onClick={() => props.onChoisirSection(s.id)}
                    className={`flex min-h-11 w-full flex-col items-start gap-0.5 px-2 py-1.5 text-left hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold/60 ${props.sectionChoisie === s.id ? "bg-amber-50" : ""}`}
                  >
                    <span className="font-medium">{s.troncon.code} · {bornesSection(s)}</span>
                    <span className="text-xs text-gray-700">{s.sansGeometrie ?? `${s.methodeLibelle}, ${metres(s.longueurM)}`}</span>
                    <ResumeEtatsActivites etats={s.etats} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-label="Sections retirées" className="mt-3">
          <h3 className="text-sm font-semibold text-navy">Sections retirées ({comptes.sectionsRetirees})</h3>
          {tronque.sectionsRetirees && <p className="text-xs text-amber-900">Liste tronquée à 100 : toutes les sections retirées ne sont pas affichées.</p>}
          {sectionsRetirees.length === 0 ? (
            <p className="text-gray-700">Aucune section retirée : chaque lien posé sur ce chantier est encore en vigueur.</p>
          ) : (
            <ul className="mt-1 divide-y divide-gray-100 rounded border border-gray-200">
              {sectionsRetirees.map((s) => (
                <li key={s.id} className="flex flex-col items-start gap-0.5 px-2 py-1.5 text-left">
                  <span className="font-medium">{s.troncon.code} · {bornesSection(s)}</span>
                  <span className="text-xs text-gray-700">{s.sansGeometrie ?? `${s.methodeLibelle}, ${metres(s.longueurM)}`}</span>
                  <span className="text-xs text-amber-900">Retirée le {dateCourte(s.retireLe)} : {s.motifRetrait ?? "motif non renseigné"}. Le lien est conservé (suppression logique) ; l'activité posée dessus, s'il y en a, se lit avec les activités hors section.</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </PanneauOnglet>

      <PanneauOnglet cle="activites" actif={props.onglet}>
        <p className="mt-2 text-xs text-gray-700">Chaque activité se lit une par une : catalogue, dates documentées, état de validation, auteur et provenance. Ouvrez-en une pour lire l'historique de sa validation.</p>
        {props.filtreActif && comptes.activitesNonDateesEcartees > 0 && (
          <p className="mt-1 text-xs text-amber-900">{comptes.activitesNonDateesEcartees} activité(s) sans date ne sont pas dans la période choisie (elles ne sont pas placées au hasard).</p>
        )}
        <div className="mt-1"><ResumeEtatsActivites etats={etats} /></div>
        {activitesParSection.map((s) => (
          <ListeActivites key={s.id} activites={s.activites} titre={`Section ${s.troncon.code}${props.filtreActif ? " (filtres appliqués)" : ""}`} onChoisirActivite={props.onChoisirActivite} />
        ))}
        <ListeActivites activites={activitesHorsSection} titre={props.filtreActif ? "Activités du chantier sans section (filtres appliqués)" : "Activités du chantier sans section"} onChoisirActivite={props.onChoisirActivite} />
        <p className="mt-2 text-xs text-gray-700">
          Mesures de chaque activité : non disponibles -- le modèle des relevés quantitatifs n'existe pas encore dans le dépôt (prévu au Lot 5 du cahier).
        </p>
      </PanneauOnglet>

      <PanneauOnglet cle="ouvrages" actif={props.onglet}>
        <section aria-label="Ouvrages du projet" className="mt-2">
          <h3 className="text-sm font-semibold text-navy">Ouvrages ({props.ouvrages.length})</h3>
          {props.methodeOuvrages && <p className="text-xs text-gray-700">{props.methodeOuvrages}</p>}
          <p className="text-xs text-gray-700">
            Règle impérative : un ouvrage n'est rattaché au projet que par ce lien métier (le tronçon principal ou le tronçon d'une section en
            vigueur). Une simple proximité spatiale n'est jamais présentée comme une association confirmée.
          </p>
          {props.ouvrages.length > 0 && (
            <ul className="mt-1 divide-y divide-gray-100 rounded border border-gray-200">
              {props.ouvrages.map((o) => (
                <li key={o.id}>
                  <button type="button" onClick={() => props.onChoisirOuvrage(o.id)} className="flex min-h-11 w-full items-center justify-between gap-2 px-2 text-left hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold/60">
                    <span>{TYPE_OUVRAGE_LABEL[o.type] ?? o.type} : {o.nom}</span>
                    <span className="text-xs text-gray-700">{pkDeclare(o.pk)}{o.localise ? "" : " · non localisé"}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <RecherchePk projet={projet} ouvrages={props.ouvrages} onChoisirOuvrage={props.onChoisirOuvrage} />
      </PanneauOnglet>

      <PanneauOnglet cle="mesures" actif={props.onglet}>
        <p className="mt-2 text-sm text-gray-700">
          Mesures non disponible : le modèle des relevés quantitatifs (quantités de référence, déclarées, vérifiées) n'existe pas encore dans le
          dépôt -- il est prévu au Lot 5 du cahier des charges. Aucun avancement physique n'est donc calculé ici, et aucune valeur n'est inventée :
          l'avancement affiché en Synthèse est celui, saisi à la main, du module Chantiers.
        </p>
      </PanneauOnglet>

      <PanneauOnglet cle="medias" actif={props.onglet}>{props.contenus.medias}</PanneauOnglet>
      <PanneauOnglet cle="terrain" actif={props.onglet}>{props.contenus.terrain}</PanneauOnglet>
      <PanneauOnglet cle="documents" actif={props.onglet}>{props.contenus.documents}</PanneauOnglet>
      <PanneauOnglet cle="chronologie" actif={props.onglet}>{props.contenus.chronologie}</PanneauOnglet>
      <PanneauOnglet cle="qualite" actif={props.onglet}>{props.contenus.qualite}</PanneauOnglet>
    </article>
  );
}

export function FicheSection({ id, onFermer, onChoisirActivite }: { id: string; onFermer: () => void; onChoisirActivite?: (id: string) => void }) {
  const q = useFicheSection(id);
  if (q.isLoading) return <p role="status" className="text-sm">Chargement de la section…</p>;
  if (q.isError) return <p role="alert" className="text-sm text-red-700">{messageErreur(q.error).message}</p>;
  if (!q.data) return null;
  const { section: s, chantier, portion, activites, etats, inventaire } = q.data;
  return (
    <article aria-labelledby="rp-fiche-section" className="text-sm">
      <div className="flex items-start justify-between gap-2">
        <h2 id="rp-fiche-section" className="text-base font-semibold text-navy">Section {s.troncon.code} : {s.troncon.nom}</h2>
        <button type="button" onClick={onFermer} className="min-h-11 shrink-0 rounded border border-gray-300 px-3 text-sm hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60">Retour au projet</button>
      </div>
      <p className="text-xs text-gray-700">{MENTION_CONSULTATION}</p>
      {s.retireLe && <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-amber-900">Section retirée le {dateCourte(s.retireLe)} : {s.motifRetrait ?? "motif non renseigné"}.</p>}
      <dl className="mt-2">
        <Ligne libelle="Chantier">{chantier.intitule}</Ligne>
        <Ligne libelle="Localisation">{s.methodeLibelle}</Ligne>
        <Ligne libelle="Bornes">{bornesSection(s)}</Ligne>
        <Ligne libelle="Longueur">{s.sansGeometrie ?? metres(s.longueurM)}</Ligne>
        {s.bornesAuDelaDuTrace && <Ligne libelle="Attention">La fin déclarée dépasse le tracé ({metres(s.longueurTraceM)}) : la section est arrêtée à la fin du tracé.</Ligne>}
        {portion && (
          <Ligne libelle="Contexte patrimonial">
            Portion homogène de {metres(portion.debutM)} à {metres(portion.finM)} : état {portion.etat ?? "non renseigné"}, revêtement {portion.revetement ?? "non renseigné"}.
            C'est l'ÉTAT DE LA ROUTE (constat patrimonial{portion.observeeLe ? ` au ${dateCourte(portion.observeeLe)}` : ""}), pas l'avancement des travaux de cette section.
          </Ligne>
        )}
        <BlocInventaire inventaire={inventaire} reference={chantier.referenceReseauNational} />
      </dl>
      <section aria-label="Historique de la section" className="mt-2">
        <h3 className="text-sm font-semibold text-navy">Historique de la section</h3>
        <dl className="mt-1">
          <Ligne libelle="Liée le">{dateCourte(s.creeLe)} (date de saisie du lien){s.commentaire ? ` -- ${s.commentaire}` : ""}</Ligne>
          {s.retireLe && <Ligne libelle="Retirée le">{dateCourte(s.retireLe)} : {s.motifRetrait ?? "motif non renseigné"}. Le lien reste conservé en base.</Ligne>}
          <Ligne libelle="Corrections">se lisent dans le module Chantiers (historique audité du lien de section).</Ligne>
        </dl>
      </section>
      <p className="mt-1"><Link to={`/geoportail?select=troncon&id=${encodeURIComponent(s.troncon.id)}`} className="text-navy underline">Ouvrir la fiche du tronçon (géoportail)</Link></p>
      <div className="mt-2"><ResumeEtatsActivites etats={etats} /></div>
      <p className="mt-1 text-xs text-gray-700">
        Les activités successives ou simultanées de la portion se lisent une par une, chacune avec son auteur, sa provenance et son état de validation ;
        elles ne se fusionnent jamais en un statut unique. Ouvrez-en une pour lire son historique de validation.
      </p>
      <ListeActivites activites={activites} titre="Activités documentées" onChoisirActivite={onChoisirActivite} />
    </article>
  );
}

/** Historique des inspections d'un ouvrage : LECTURE EXISTANTE du module Inspections (`GET /api/inspections?ouvrageId=`),
 * reutilisee telle quelle -- module exige et regle de lecture du module source, jamais une copie. */
function InspectionsOuvrage({ ouvrageId }: { ouvrageId: string }) {
  const q = useInspectionsOuvrage(ouvrageId);
  if (q.isLoading) return <p role="status" className="text-xs">Chargement des inspections…</p>;
  if (q.isError) return <p role="alert" className="text-xs text-red-700">{messageErreurModule(q.error, "Inspections").message}</p>;
  const inspections: InspectionOuvrage[] = q.data?.data ?? [];
  return (
    <section aria-labelledby="rp-insp-ouvrage" className="mt-3">
      <h3 id="rp-insp-ouvrage" className="text-sm font-semibold text-navy">Historique des inspections ({inspections.length})</h3>
      <p className="text-xs text-gray-700">Date, inspecteur, état observé, défauts et recommandations, tels que portés par le module Inspections. Aucune écriture ici.</p>
      {inspections.length === 0 ? (
        <p className="mt-1 text-sm text-gray-700">Aucune inspection servie pour cet ouvrage selon vos droits.</p>
      ) : (
        <ul className="mt-1 space-y-2">
          {inspections.map((i) => (
            <li key={i.id} className="rounded border border-gray-200 p-2 text-xs">
              <p className="font-medium">
                {dateCourte(i.dateInspection)} · {i.type ?? "type non renseigné"} · état observé : {symbole(i.etatObserve).libelle}
                {i.statutValidation ? " · " : ""}
                {i.statutValidation && <EtatActivite statut={i.statutValidation} />}
              </p>
              <p>Inspecteur : {i.inspecteur?.nomComplet ?? "Non renseigné"}</p>
              {i.defautsConstates && <p>Défauts constatés : {i.defautsConstates}</p>}
              {i.constatDefauts && <p>Constat des défauts : {i.constatDefauts.replaceAll("_", " ").toLowerCase()}</p>}
              {i.methodeObservation && <p>Méthode : {i.methodeObservation.replaceAll("_", " ").toLowerCase()}</p>}
              {i.recommandations && <p>Recommandations : {i.recommandations}</p>}
              <p>
                Position : {i.lat != null && i.lon != null ? `${i.lat.toFixed(5)}, ${i.lon.toFixed(5)}${i.precisionM != null ? ` (précision déclarée ${i.precisionM} m)` : ""}` : "non relevée"}
                {i.photos.length ? ` · ${i.photos.length} photo(s) dans le module source` : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-xs"><Link to="/inspections" className="text-navy underline">Ouvrir le module Inspections</Link></p>
    </section>
  );
}

/** Interventions associees d'un ouvrage (§6.3) : la cle metier `ouvrageId` du module Ordres de travaux, servie par
 * /api/v2/roadprogress/ouvrages/:id/ordres-travaux. Aucun champ financier n'est servi ni affiche. */
function OrdresOuvrage({ ouvrageId }: { ouvrageId: string }) {
  const q = useOrdresTravauxOuvrage(ouvrageId);
  if (q.isLoading) return <p role="status" className="text-xs">Chargement des interventions…</p>;
  if (q.isError) return <p role="alert" className="text-xs text-red-700">{messageErreurModule(q.error, "Ordres de travaux").message}</p>;
  const d = q.data!;
  return (
    <section aria-labelledby="rp-ot-ouvrage" className="mt-3">
      <h3 id="rp-ot-ouvrage" className="text-sm font-semibold text-navy">Interventions associées ({d.ordres.length})</h3>
      <p className="text-xs text-gray-700">Ordres de travaux rattachés à CET ouvrage par sa clé métier (lien confirmé du module source). Aucune proximité spatiale n'est utilisée.</p>
      {d.tronque && <p className="text-xs text-amber-900">Liste tronquée à 50 interventions.</p>}
      {d.ordres.length === 0 ? (
        <p className="mt-1 text-sm text-gray-700">Aucun ordre de travaux accessible pour cet ouvrage selon vos droits.</p>
      ) : (
        <ul className="mt-1 divide-y divide-gray-100 rounded border border-gray-200">
          {d.ordres.map((o) => (
            <li key={o.id} className="px-2 py-1.5 text-xs">
              <span className="font-medium">{o.numero}</span> · {o.titre}
              <p>{o.typeIntervention.replaceAll("_", " ").toLowerCase()} · statut : {o.statut.replaceAll("_", " ").toLowerCase()} · priorité : {o.priorite.replaceAll("_", " ").toLowerCase()}</p>
              <p>
                Échéance : {dateCourte(o.dateEcheance)} · début réel : {dateCourte(o.dateDebutReel)} · fin réelle : {dateCourte(o.dateFinReelle)}
              </p>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-xs"><Link to="/ordres-travaux" className="text-navy underline">Ouvrir le module Ordres de travaux</Link></p>
    </section>
  );
}

export function FicheOuvrage({ ouvrage, onFermer, libelleFermer }: { ouvrage: OuvrageProjet; onFermer: () => void; /** Vue nationale (Lot 1) : l'ouvrage vient du referentiel, il n'y a pas de projet a laquelle revenir. */ libelleFermer?: string }) {
  return (
    <article aria-labelledby="rp-fiche-ouvrage" className="text-sm">
      <div className="flex items-start justify-between gap-2">
        <h2 id="rp-fiche-ouvrage" className="text-base font-semibold text-navy">{TYPE_OUVRAGE_LABEL[ouvrage.type] ?? ouvrage.type} : {ouvrage.nom}</h2>
        <button type="button" onClick={onFermer} className="min-h-11 shrink-0 rounded border border-gray-300 px-3 text-sm hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60">{libelleFermer ?? "Retour au projet"}</button>
      </div>
      <p className="text-xs text-gray-700">Résumé de consultation. La fiche complète de l'ouvrage (patrimoine, composants) est celle du géoportail ; les inspections et interventions ci-dessous viennent de leurs modules sources.</p>
      <dl className="mt-2">
        <Ligne libelle="État">{symbole(ouvrage.etat).libelle} (référentiel des ouvrages)</Ligne>
        <Ligne libelle="Code">{ouvrage.code ?? "Non renseigné"}</Ligne>
        <Ligne libelle="Tronçon">{ouvrage.tronconCode ?? "Non renseigné"}</Ligne>
        <Ligne libelle="PK déclaré">{pkDeclare(ouvrage.pk)}</Ligne>
        <Ligne libelle="Dernière inspection">{dateCourte(ouvrage.derniereInspectionDate)}</Ligne>
        <Ligne libelle="Origine">{ouvrage.repris ? "Repris d'une source cartographique externe (à vérifier)" : "Inventorié par AGEROUTE"}</Ligne>
        <Ligne libelle="Localisation">{ouvrage.localise ? "Position du référentiel" : "Non localisé (absent de la carte)"}</Ligne>
        <Ligne libelle="Phases">Non renseignées : aucune phase d'ouvrage n'est configurée dans le dépôt.</Ligne>
        <Ligne libelle="Rattachement au projet">
          {ouvrage.tronconCode
            ? "par la règle métier du tronçon (rappelée dans l'onglet Ouvrages du projet) ; une simple proximité spatiale ne serait qu'une proximité indicative, jamais une association confirmée"
            : "aucun tronçon porteur : l'ouvrage n'est rattaché à aucun projet par une règle métier"}
        </Ligne>
      </dl>
      <p className="mt-1"><Link to={`/geoportail?select=ouvrage&id=${encodeURIComponent(ouvrage.id)}`} className="text-navy underline">Ouvrir la fiche de l'ouvrage (géoportail)</Link></p>
      <InspectionsOuvrage ouvrageId={ouvrage.id} />
      <OrdresOuvrage ouvrageId={ouvrage.id} />
    </article>
  );
}

/** Fiche d'une activite (§6.4) : vue detaillee en LECTURE SEULE (catalogue, dates, auteur, provenance, historique de
 * validation, pieces). Ce n'est pas un second formulaire de gestion : toute modification se fait dans le module Chantiers. */
export function FicheActivite({ id, onFermer, libelleFermer = "Retour à la fiche" }: { id: string; onFermer: () => void; libelleFermer?: string }) {
  const q = useActivite(id);
  if (q.isLoading) return <p role="status" className="text-sm">Chargement de l'activité…</p>;
  if (q.isError) return <p role="alert" className="text-sm text-red-700">{messageErreur(q.error).message}</p>;
  if (!q.data) return null;
  const { activite, chantier, section, validations, pieces } = q.data;
  return (
    <article aria-labelledby="rp-fiche-activite" className="text-sm">
      <div className="flex items-start justify-between gap-2">
        <h2 id="rp-fiche-activite" className="text-base font-semibold text-navy">Activité : {activite.libelle}</h2>
        <button type="button" onClick={onFermer} className="min-h-11 shrink-0 rounded border border-gray-300 px-3 text-sm hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60">{libelleFermer}</button>
      </div>
      <p className="text-xs text-gray-700">{MENTION_CONSULTATION} Aucun bouton de validation ici : la décision se prend dans le module Chantiers, par la gouvernance commune.</p>
      <dl className="mt-2">
        <Ligne libelle="Catalogue">{activite.libelle} (code {activite.code})</Ligne>
        <Ligne libelle="Chantier">{chantier.intitule}</Ligne>
        <Ligne libelle="Section">
          {section
            ? `${section.troncon.code} : ${section.troncon.nom} (${bornesSection({ methode: "INTERVALLE", debutM: section.debutM, finM: section.finM })})${section.retireLe ? ` -- section retirée depuis le ${dateCourte(section.retireLe)}` : ""}`
            : "aucune section : activité posée sur l'emprise principale du chantier"}
        </Ligne>
        <Ligne libelle="Période">{periodeActivite(activite)}</Ligne>
        <Ligne libelle="Documentée le">{dateCourte(activite.documenteeLe)} (date de saisie, distincte des dates métier) · version {activite.version}</Ligne>
        <Ligne libelle="Auteur">{activite.auteur ?? "Non renseigné"}</Ligne>
        <Ligne libelle="Provenance">{activite.source}</Ligne>
        <Ligne libelle="Statut"><EtatActivite statut={activite.statutValidation} /></Ligne>
        {activite.notes && <Ligne libelle="Notes">{activite.notes}</Ligne>}
        <Ligne libelle="Mesures">non disponibles : le modèle des relevés quantitatifs arrive au Lot 5 du cahier.</Ligne>
      </dl>
      <section aria-labelledby="rp-validation-activite" className="mt-3">
        <h3 id="rp-validation-activite" className="text-sm font-semibold text-navy">Historique de la validation</h3>
        {validations.length === 0 ? (
          <p className="mt-1 text-sm text-gray-700">Aucune décision de validation enregistrée : l'activité est déclarée, pas encore tranchée.</p>
        ) : (
          <ul className="mt-1 divide-y divide-gray-100 rounded border border-gray-200">
            {validations.map((v) => (
              <li key={v.id} className="px-2 py-1.5 text-xs">
                <span className="font-medium">{dateCourte(v.decideA)}</span> (date de décision) : {v.statutAvant ? etatVisuel(v.statutAvant).libelle : "aucun état antérieur"} → {etatVisuel(v.statutApres).libelle}
                {v.decidePar ? ` par ${v.decidePar}` : ""}
                {v.commentaire ? ` -- « ${v.commentaire} »` : ""}
                {v.source ? ` · voie : ${v.source}` : ""}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="rp-pieces-activite" className="mt-3">
        <h3 id="rp-pieces-activite" className="text-sm font-semibold text-navy">Pièces rattachées</h3>
        <p className="mt-1 text-xs text-gray-700">{pieces.raison}</p>
      </section>
      <p className="mt-2"><Link to="/chantiers" className="text-navy underline">Ouvrir le module Chantiers (saisie et validation)</Link></p>
    </article>
  );
}
