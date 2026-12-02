import { useEffect, useState } from "react";
import { messageAttentePhotos, politiqueEnvoiPhotos } from "../../capture/reseau";
import { useReglagePhotosMobiles } from "../../lib/parametresCollecte";

/**
 * Envoi des photos selon le réseau (décision D-C1-3 « collecte », 01/12/2026 ; contrat G2, 14.4) : dit à l'agent si ses photos partent
 * maintenant ou attendent le Wi-Fi, et pourquoi, et porte le réglage par compte « envoyer aussi les photos en données mobiles ».
 */
function connexion(): { type?: unknown } | undefined {
  return typeof navigator !== "undefined" ? (navigator as unknown as { connection?: { type?: unknown } }).connection : undefined;
}

export function ReglageEnvoiPhotos({ compteId }: { compteId: string | undefined }) {
  const [mobiles, setMobiles] = useReglagePhotosMobiles(compteId);
  const [, relire] = useState(0);
  useEffect(() => {
    const c = connexion() as unknown as EventTarget | undefined;
    if (!c || typeof c.addEventListener !== "function") return undefined;
    const surChangement = () => relire((n) => n + 1);
    c.addEventListener("change", surChangement);
    return () => c.removeEventListener("change", surChangement);
  }, []);
  const politique = politiqueEnvoiPhotos(connexion(), mobiles);
  return (
    <div className="space-y-1">
      {/* Annoncé (role="status") seulement quand les photos ATTENDENT : un Wi-Fi qui va bien n'a pas à être lu à chaque écran. */}
      <p role={politique.permis ? undefined : "status"} className={politique.permis ? "text-sm text-gray-900" : "rounded-md border border-amber-400 bg-amber-50 p-2 text-sm text-amber-950"}>
        {politique.permis ? (mobiles ? "Les photos partent sur tout réseau (données mobiles autorisées)." : "Wi-Fi : les photos partent.") : messageAttentePhotos(politique.raison)}
      </p>
      <label className="flex min-h-12 items-center gap-2 text-sm">
        <input type="checkbox" checked={mobiles} onChange={(e) => setMobiles(e.target.checked)} />
        Envoyer les photos sur tout réseau, y compris en données mobiles (réglage de ce compte sur cet appareil)
      </label>
    </div>
  );
}
