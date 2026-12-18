/**
 * Galerie d'un projet RoadProgress (Lot 4) : l'index des médias de l'agrégateur, et
 * chaque image servie par la chaîne authentifiée — JAMAIS un <img src="/api/photos/...">
 * qui ne porte pas le Bearer (même raison que PhotoGallery.AuthedThumbnail, qui n'est
 * pas exportée : le mécanisme est copié ici avec la même explication).
 *
 * CE QUE LA GALERIE DISTINGUE TOUJOURS
 *
 * Capture ≠ dépôt (capturedA ≠ createdAt) : la carte et le tri parlent de la date de
 * CAPTURE ; l'ordre d'arrivée dans le système est une autre information, affichée en
 * second. Les photos d'ordres de travaux (AVANT/PENDANT/APRES) sont la sémantique
 * avant/après du dépôt : un filtre les isole, base de la comparaison du Lot 5.
 */
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Camera, Loader2 } from "lucide-react";
import { api } from "../../lib/api";
import { lireMediasProjet, type MediaProjetRp } from "../../lib/roadprogressApi";

const dateFr = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString("fr-FR") : "—");

/** Une image servie par la chaîne authentifiée : blob local, jamais d'URL en dur. */
function ImageAuthentifiee({ fichier, alt, titre }: { fichier: string; alt: string; titre: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    api.get(`/photos/${fichier}`, { responseType: "blob" }).then((res) => {
      url = URL.createObjectURL(res.data as Blob);
      setSrc(url);
    });
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [fichier]);
  return (
    <figure className="overflow-hidden rounded-md border border-gray-200 bg-gray-50" title={titre}>
      {src ? (
        <img src={src} alt={alt} className="h-28 w-full object-cover" />
      ) : (
        <div className="flex h-28 w-full items-center justify-center text-xs text-gray-500">…</div>
      )}
      <figcaption className="border-t border-gray-100 px-2 py-1 text-[11px] text-gray-700">
        {alt} · {titre}
      </figcaption>
    </figure>
  );
}

export function GalerieProjet({ projetId }: { projetId: string }) {
  const [prise, setPrise] = useState<"" | "AVANT" | "PENDANT" | "APRES">("");
  const medias = useQuery({
    queryKey: ["roadprogress", "medias", projetId, prise],
    queryFn: () => lireMediasProjet(projetId, { prise: prise || undefined }),
  });

  const parCapture = useMemo(() => {
    const p = [...(medias.data?.photos ?? [])].sort(
      (a, b) => (a.captureLe ?? a.deposeLe).localeCompare(b.captureLe ?? b.deposeLe),
    );
    return p;
  }, [medias.data]);

  if (medias.isPending) {
    return <p className="flex items-center gap-2 text-sm text-gray-600"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Lecture des médias…</p>;
  }
  if (medias.isError) {
    return <p className="text-sm text-red-800">Les médias n'ont pas pu être lus.</p>;
  }

  const nbOt = medias.data?.photosOrdresTravaux.length ?? 0;

  return (
    <div className="space-y-2" data-testid="galerie-projet">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-1 font-medium text-gray-900"><Camera className="h-4 w-4" aria-hidden="true" /> Médias ({parCapture.length + nbOt})</h3>
        {medias.data?.ordresTravauxVisibles && (
          <label className="flex items-center gap-1 text-xs text-gray-700">
            Photos d'ordres de travaux
            <select value={prise} onChange={(e) => setPrise(e.target.value as typeof prise)} className="rounded border border-gray-300 px-1 py-0.5">
              <option value="">Toutes</option>
              <option value="AVANT">Avant</option>
              <option value="PENDANT">Pendant</option>
              <option value="APRES">Après</option>
            </select>
          </label>
        )}
      </div>

      {parCapture.length === 0 && nbOt === 0 && (
        <p className="text-xs text-gray-600">Aucun média rattaché à ce projet dans votre périmètre.</p>
      )}

      {parCapture.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {parCapture.map((m: MediaProjetRp) => (
            <ImageAuthentifiee
              key={m.id}
              fichier={m.fichier}
              alt={`Photo d'observation — capturée le ${dateFr(m.captureLe)}`}
              titre={`Capture ${dateFr(m.captureLe)} · déposée ${dateFr(m.deposeLe)}`}
            />
          ))}
        </div>
      )}

      {nbOt > 0 && (
        <div className="space-y-1">
          <h4 className="text-xs font-medium text-gray-900">Photos d'ordres de travaux ({nbOt})</h4>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {medias.data?.photosOrdresTravaux.map((m) => (
              <ImageAuthentifiee
                key={m.id}
                fichier={m.fichier}
                alt={`Photo ${m.prise.toLowerCase()} travaux`}
                titre={`${m.prise} · ${dateFr(m.captureLe)}`}
              />
            ))}
          </div>
        </div>
      )}

      <p className="text-[11px] text-gray-500">{medias.data?.note}</p>
    </div>
  );
}
