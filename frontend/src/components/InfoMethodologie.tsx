import { useState, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Info, X } from "lucide-react";

/**
 * « À propos de ces chiffres » (chantier « Simplification de la navigation », sections 3.5, 7.2 et 9, etape 4).
 *
 * Les avertissements methodologiques (perimetre, sources, ce que l'ecran ne couvre pas, poids provisoires) ne sont PAS supprimes :
 * ils sont DEPLACES ici, derriere un bouton, dans un tiroir lateral (dialogue Radix : focus piege, Echap ferme, titre annonce).
 * L'ecran montre d'abord ses chiffres ; la methode reste a un clic.
 *
 * Deux garanties :
 *   - une mention qui CONDITIONNE une decision (« PROVISOIRE, non approuvé ») ne vient pas ici seule : la page la garde visible
 *     en badge compact (`BadgeEtat`), et le detail est ici ;
 *   - le texte deplace reste IMPRIME : tant que le tiroir est ferme, une copie est rendue pour l'impression seulement
 *     (`hidden print:block`). Une page imprimee ou exportee ne perd donc aucune reserve (l'impression des « Tronçons à vérifier »
 *     promet l'etiquette provisoire sur papier).
 */
export function InfoMethodologie({ titre = "À propos de ces chiffres", children }: { titre?: string; children: ReactNode }) {
  const [ouvert, setOuvert] = useState(false);
  return (
    <>
      <DialogPrimitive.Root open={ouvert} onOpenChange={setOuvert}>
        <DialogPrimitive.Trigger
          className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-input bg-white px-3 text-sm font-medium text-navy hover:bg-gray-50 print:hidden xl:min-h-9"
        >
          <Info className="h-4 w-4" aria-hidden="true" />
          {titre}
        </DialogPrimitive.Trigger>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col bg-white shadow-[var(--ombre-3)] focus:outline-none"
          >
            <div className="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-4">
              <DialogPrimitive.Title className="text-base font-semibold text-navy">{titre}</DialogPrimitive.Title>
              <DialogPrimitive.Close
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-gray-700 hover:bg-gray-100"
                aria-label="Fermer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </DialogPrimitive.Close>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4 text-sm text-gray-800" data-testid="info-methodologie">
              {children}
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
      {!ouvert && (
        <div className="hidden space-y-2 text-sm print:block" data-testid="info-methodologie-impression">
          {children}
        </div>
      )}
    </>
  );
}
