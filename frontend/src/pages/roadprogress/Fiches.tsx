import { useState } from "react";
import { Link } from "react-router-dom";
import { TYPE_OUVRAGE_LABEL } from "../geoportail/symbols";
import { symbole } from "../../features/geoportail/map/symbology";
import { useFicheSection, messageErreur } from "../../lib/roadprogressCarteApi";
import {
  NOTE_PK, bornesSection, dateCourte, metres, periodeActivite, pkDeclare, rechercherPk, statutChantierVisuel,
  type Activite, type Inventaire, type OuvrageProjet, type ReponseCarteProjet, type ResultatPk,
} from "../../lib/roadprogressCarte";
import { EtatActivite, ResumeEtatsActivites } from "./Etats";

/**
 * Fiches de CONSULTATION en lecture seule (cahier 35 et addendum : « fiche metier source ou fiche de consultation clairement identifiee »).
 * Aucune n'ecrit : la saisie reste dans les modules sources. La fiche complete d'un ouvrage est celle du geoportail (lien), pas une seconde.
 */

const Ligne = ({ libelle, children }: { libelle: string; children: React.ReactNode }) => (
  <div className="grid grid-cols-[9rem_1fr] gap-2 py-0.5 text-sm"><dt className="text-gray-700">{libelle}</dt><dd className="text-gray-900">{children}</dd></div>
);

const MENTION_CONSULTATION = "Fiche de consultation (lecture seule). Les données se modifient dans leur module source.";

export function ListeActivites({ activites, titre }: { activites: Activite[]; titre: string }) {
  return (
    <section aria-label={titre}>
      <h3 className="mt-3 text-sm font-semibold text-navy">{titre} ({activites.length})</h3>
      {activites.length === 0 ? (
        <p className="text-sm text-gray-700">Aucune activité documentée{titre.includes("filtres") ? " avec ces filtres" : ""}.</p>
      ) : (
        <ul className="mt-1 space-y-2">
          {activites.map((a) => (
            <li key={a.id} className="rounded border border-gray-200 p-2 text-sm">
              <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{a.libelle}</span><EtatActivite statut={a.statutValidation} /></div>
              <p className="text-gray-800">{periodeActivite(a)}</p>
              <p className="text-xs text-gray-700">Source : {a.source} · Documentée par {a.auteur ?? "Non renseigné"} le {dateCourte(a.documenteeLe)}</p>
              {a.notes && <p className="text-xs text-gray-700">{a.notes}</p>}
            </li>
          ))}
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

export function FicheProjet(props: {
  donnees: ReponseCarteProjet;
  ouvrages: OuvrageProjet[];
  methodeOuvrages: string | null;
  filtreActif: boolean;
  sectionChoisie: string | null;
  onChoisirSection: (id: string) => void;
  onChoisirOuvrage: (id: string) => void;
  onFermer: () => void;
}) {
  const { projet, provenance, sections, activitesHorsSection, comptes, tronque } = props.donnees;
  const v = statutChantierVisuel(projet.statut);
  return (
    <article aria-labelledby="rp-fiche-projet" className="text-sm">
      <div className="flex items-start justify-between gap-2">
        <h2 id="rp-fiche-projet" className="text-base font-semibold text-navy">{projet.intitule}</h2>
        <button type="button" onClick={props.onFermer} className="min-h-11 shrink-0 rounded border border-gray-300 px-3 text-sm hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60">Retour à la carte nationale</button>
      </div>
      <p className="text-xs text-gray-700">{MENTION_CONSULTATION}</p>
      <dl className="mt-2">
        <Ligne libelle="Statut">{v.libelle} (module Chantiers)</Ligne>
        <Ligne libelle="Région">{projet.region?.nom ?? "Non renseignée"}</Ligne>
        <Ligne libelle="PK déclarés">{projet.pkDebut === null && projet.pkFin === null ? "Non renseignés" : `${pkDeclare(projet.pkDebut)} à ${pkDeclare(projet.pkFin)}`}</Ligne>
        <Ligne libelle="Dates prévues">{dateCourte(projet.dateDebutPrevue)} au {dateCourte(projet.dateFinPrevue)}</Ligne>
        <Ligne libelle="Dates réelles">{dateCourte(projet.dateDebutReelle)} au {dateCourte(projet.dateFinReelle)}</Ligne>
        <Ligne libelle="Avancement">{projet.avancementSaisi} % (saisi à la main dans le module Chantiers, non calculé ici)</Ligne>
        <Ligne libelle="Source">{provenance.systeme}</Ligne>
        <BlocInventaire inventaire={provenance.inventaire} reference={projet.referenceReseauNational} />
      </dl>
      <p className="mt-1"><Link to="/chantiers" className="text-navy underline">Ouvrir le module Chantiers</Link></p>

      <section aria-label="Sections de travaux" className="mt-3">
        <h3 className="text-sm font-semibold text-navy">Sections de travaux ({comptes.sections})</h3>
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

      {props.filtreActif && comptes.activitesNonDateesEcartees > 0 && (
        <p className="mt-2 text-xs text-amber-900">{comptes.activitesNonDateesEcartees} activité(s) sans date ne sont pas dans la période choisie (elles ne sont pas placées au hasard).</p>
      )}
      <ListeActivites activites={activitesHorsSection} titre={props.filtreActif ? "Activités du chantier sans section (filtres appliqués)" : "Activités du chantier sans section"} />

      <section aria-label="Ouvrages du projet" className="mt-3">
        <h3 className="text-sm font-semibold text-navy">Ouvrages ({props.ouvrages.length})</h3>
        {props.methodeOuvrages && <p className="text-xs text-gray-700">{props.methodeOuvrages}</p>}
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
    </article>
  );
}

export function FicheSection({ id, onFermer }: { id: string; onFermer: () => void }) {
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
        <Ligne libelle="Liée le">{dateCourte(s.creeLe)}{s.commentaire ? ` (${s.commentaire})` : ""}</Ligne>
        {portion && (
          <Ligne libelle="Portion homogène">
            {metres(portion.debutM)} à {metres(portion.finM)} : état {portion.etat ?? "non renseigné"}, revêtement {portion.revetement ?? "non renseigné"} (état de route, distinct des travaux){portion.remplaceeLe ? " ; version remplacée" : ""}
          </Ligne>
        )}
        <BlocInventaire inventaire={inventaire} reference={chantier.referenceReseauNational} />
      </dl>
      <p className="mt-1"><Link to={`/geoportail?select=troncon&id=${encodeURIComponent(s.troncon.id)}`} className="text-navy underline">Ouvrir la fiche du tronçon (géoportail)</Link></p>
      <div className="mt-2"><ResumeEtatsActivites etats={etats} /></div>
      <ListeActivites activites={activites} titre="Activités documentées" />
    </article>
  );
}

export function FicheOuvrage({ ouvrage, onFermer, libelleFermer }: { ouvrage: OuvrageProjet; onFermer: () => void; /** Vue nationale (Lot 1) : l'ouvrage vient du referentiel, il n'y a pas de projet a laquelle revenir. */ libelleFermer?: string }) {
  return (
    <article aria-labelledby="rp-fiche-ouvrage" className="text-sm">
      <div className="flex items-start justify-between gap-2">
        <h2 id="rp-fiche-ouvrage" className="text-base font-semibold text-navy">{TYPE_OUVRAGE_LABEL[ouvrage.type] ?? ouvrage.type} : {ouvrage.nom}</h2>
        <button type="button" onClick={onFermer} className="min-h-11 shrink-0 rounded border border-gray-300 px-3 text-sm hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60">{libelleFermer ?? "Retour au projet"}</button>
      </div>
      <p className="text-xs text-gray-700">Résumé de consultation. La fiche complète de l'ouvrage (inspections, photos, documents) est celle du géoportail.</p>
      <dl className="mt-2">
        <Ligne libelle="État">{symbole(ouvrage.etat).libelle} (référentiel des ouvrages)</Ligne>
        <Ligne libelle="Code">{ouvrage.code ?? "Non renseigné"}</Ligne>
        <Ligne libelle="Tronçon">{ouvrage.tronconCode ?? "Non renseigné"}</Ligne>
        <Ligne libelle="PK déclaré">{pkDeclare(ouvrage.pk)}</Ligne>
        <Ligne libelle="Dernière inspection">{dateCourte(ouvrage.derniereInspectionDate)}</Ligne>
        <Ligne libelle="Origine">{ouvrage.repris ? "Repris d'une source cartographique externe (à vérifier)" : "Inventorié par AGEROUTE"}</Ligne>
        <Ligne libelle="Localisation">{ouvrage.localise ? "Position du référentiel" : "Non localisé (absent de la carte)"}</Ligne>
        <Ligne libelle="Phases">Non renseignées : aucune phase d'ouvrage n'est configurée dans le dépôt.</Ligne>
      </dl>
      <p className="mt-1"><Link to={`/geoportail?select=ouvrage&id=${encodeURIComponent(ouvrage.id)}`} className="text-navy underline">Ouvrir la fiche de l'ouvrage (géoportail)</Link></p>
    </article>
  );
}
