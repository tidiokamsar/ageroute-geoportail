import { Router } from "express";
import rateLimit from "express-rate-limit";
import { carteGeoHandler } from "./public.controller";
import { cheminPublicHandler } from "./chemin.public";
import { voirieGeoHandler } from "../voirie-locale/voirie-locale.controller";
import { infoRoutePubliqueHandler, dernierBulletinHandler } from "./info-route.public";
import { creerRouteurMetadonnees } from "../../metadonnees/metadonnees.routes";

// Routes PUBLIQUES : aucun requireAuth (contrairement à tous les autres
// routers de l'API). Limiter le débit ici puisque, sans authentification,
// rien d'autre ne protège la base contre un usage abusif.
export const publicRouter = Router();
publicRouter.use(rateLimit({ windowMs: 60 * 1000, max: 60 }));
publicRouter.get("/carte/geo", carteGeoHandler);
publicRouter.get("/carte/chemin", rateLimit({
  windowMs: 60_000,
  max: 12,
  message: { error: "Trop de demandes d’itinéraire. Réessayez dans une minute.", code: "DEBIT_LIMITE" },
}), cheminPublicHandler);

// Voirie locale : meme handler que le geoportail, memes garde-fous. La donnee est
// deja publique — c'est de l'OpenStreetMap — et le cadrage par emprise, la
// simplification et le plafond d'objets protegent la base ici comme la-bas.
publicRouter.get("/voirie-locale/geo", voirieGeoHandler);

// Info Route (paragraphe 7.17, EX-05) : seules les publications validees par l'exploitant, sans
// auteur ni texte interne. Le bulletin du jour (EX-06), tel qu'archive, en texte simple.
publicRouter.get("/info-route", infoRoutePubliqueHandler);
publicRouter.get("/info-route/bulletin", dernierBulletinHandler);

// Metadonnees ISO 19115 des jeux ci-dessus (description seulement, aucune donnee en plus).
publicRouter.use("/metadonnees", creerRouteurMetadonnees());
