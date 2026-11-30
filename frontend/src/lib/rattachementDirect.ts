/**
 * Ce que le validateur lit du rattachement d'une observation posée depuis le bandeau « Vous êtes sur... » (lot G1, contrat section 6).
 *
 * Le serveur enregistre l'origine du rattachement (`rattachementOrigine`) et ce qu'il en a fait (`rattachementDetail`). Sans cette
 * phrase, un responsable verrait « rattachée à un tronçon » sans savoir que ce tronçon vient d'une identification faite sur le
 * téléphone, ni que le serveur l'a remplacé ou écarté. Fonction PURE : elle ne lit que l'objet rendu par le serveur.
 */

const MOTIFS: Record<string, string> = {
  PRECISION_INSUFFISANTE: "la précision GPS dépassait 50 m",
  TRONCON_LOCAL_HORS_PORTEE: "la position est à plus de 50 m de ce tronçon sur la géométrie du serveur, ou ce tronçon n'y existe plus",
  TRONCON_LOCAL_DEVANCE: "un autre tronçon est plus plausible pour le serveur, sans être certain",
  QUALITE_INSUFFISANTE: "la position ou le cap ne concordent pas assez avec ce tronçon",
  // Le serveur désigne FRANCHEMENT un autre tronçon, qu'il n'adopte pas hors de la région de la saisie : y compris contre un tronçon
  // déclaré « choisi par l'agent » (revue du lot, M3).
  TRONCON_SERVEUR_AUTRE_REGION: "le serveur désigne un autre tronçon, situé dans une autre région",
};

export interface RattachementLu {
  rattachementOrigine?: string | null;
  rattachementDetail?: unknown;
}

/** La phrase à montrer, ou `null` quand l'observation n'a pas été posée depuis le bandeau (rien à dire de plus). */
export function phraseRattachementDirect(o: RattachementLu): string | null {
  const origine = o.rattachementOrigine;
  if (origine !== "LOCAL_PROVISOIRE" && origine !== "CHOISI_PAR_L_AGENT") return null;
  const d = (typeof o.rattachementDetail === "object" && o.rattachementDetail !== null ? o.rattachementDetail : {}) as { decision?: unknown; ecart?: unknown; motif?: unknown; confirmation?: unknown };
  const source = origine === "CHOISI_PAR_L_AGENT" ? "Tronçon choisi par l'agent parmi plusieurs candidats, sur son téléphone" : "Tronçon identifié sur le téléphone de l'agent";
  // Rattachement CONFIRMÉ ensuite par un responsable (contre-revue C5) : c'est lui qui fait foi maintenant ; la décision de l'envoi
  // est rappelée, pas présentée comme l'état actuel.
  if (typeof d.confirmation === "object" && d.confirmation !== null) {
    const envoi = d.decision === "NON_RATTACHE" ? "le serveur ne l'avait rattachée à aucun tronçon"
      : d.decision === "SERVEUR" ? (d.ecart === true ? "le serveur avait enregistré un autre tronçon que celui du téléphone" : "le serveur avait confirmé le tronçon du téléphone")
        : d.decision === "LOCAL_RETENU" ? "le serveur avait gardé le tronçon identifié sur le téléphone"
          : d.decision === "CHOIX_AGENT_RETENU" ? "le serveur avait gardé le tronçon choisi par l'agent"
            : "la décision du serveur n'est pas lisible";
    return `Rattachée ensuite par un responsable, sur proposition du serveur. À l'envoi, ${envoi}.`;
  }
  switch (d.decision) {
    case "SERVEUR":
      return d.ecart === true
        ? "Le téléphone de l'agent proposait un AUTRE tronçon : le serveur a enregistré le sien à l'envoi (écart de rattachement)."
        : `${source}, confirmé par le serveur à l'envoi.`;
    case "LOCAL_RETENU":
      return `${source}. Le serveur ne tranchait pas seul (carrefour ou route voisine) et l'a gardé : c'est son premier candidat.`;
    case "CHOIX_AGENT_RETENU":
      return `${source}. Le serveur hésitait lui-même entre plusieurs tronçons, dont celui-ci, et a gardé ce choix : la position est à portée de ce tronçon.`;
    case "NON_RATTACHE": {
      const motif = typeof d.motif === "string" ? MOTIFS[d.motif] : undefined;
      return `Le téléphone de l'agent proposait un tronçon que le serveur n'a pas retenu${motif ? ` (${motif})` : ""} : l'observation n'est rattachée à aucun tronçon. Proposez-en un ci-dessous.`;
    }
    default:
      return `${source}. Le détail de la vérification du serveur n'est pas lisible.`;
  }
}
