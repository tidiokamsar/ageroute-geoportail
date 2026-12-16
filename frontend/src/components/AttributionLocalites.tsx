import type { ManifesteCatalogueVilles } from "../lib/villes";

export function AttributionLocalites({ manifeste, className = "" }: { manifeste: ManifesteCatalogueVilles | null; className?: string }) {
  if (!manifeste) return null;
  const attribution = manifeste.attribution ?? "© OpenStreetMap contributors";
  const source = manifeste.sourceUrl ?? "https://www.openstreetmap.org/copyright";
  return (
    <p className={`text-[10px] leading-snug text-gray-500 ${className}`}>
      Localités indicatives : <a href={source} target="_blank" rel="noreferrer" className="underline">{attribution}</a>
      {manifeste.dateExtrait ? ` · extrait du ${manifeste.dateExtrait}` : ""}
    </p>
  );
}
