import type { RequestHandler } from "express";
import { z } from "zod";
import { cheminEntrePoints, RefusChemin } from "../../geo/chemin.service";
import { prisma } from "../../lib/prisma";

const coordonnee = (limite: number) => z.string().trim().min(1)
  .regex(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/)
  .transform(Number)
  .pipe(z.number().finite().min(-limite).max(limite));

const parametres = z.object({
  deLat: coordonnee(90),
  deLon: coordonnee(180),
  versLat: coordonnee(90),
  versLon: coordonnee(180),
}).strict();

// Un calcul charge jusqu’à 20 000 tronçons. Ce plafond complète le débit par IP.
const MAX_CALCULS_PUBLICS = 2;
let calculsActifs = 0;

export const cheminPublicHandler: RequestHandler = async (req, res, next) => {
  const params = parametres.safeParse(req.query);
  if (!params.success) {
    res.status(400).json({ error: "Les coordonnées du départ ou de l’arrivée sont invalides.", code: "PARAMETRES_INVALIDES" });
    return;
  }
  if (calculsActifs >= MAX_CALCULS_PUBLICS) {
    res.set("Retry-After", "5").status(503).json({ error: "Le calcul d’itinéraire est occupé. Réessayez dans quelques instants.", code: "CALCUL_OCCUPE" });
    return;
  }

  calculsActifs++;
  try {
    const { deLat, deLon, versLat, versLon } = params.data;
    const trajet = await cheminEntrePoints(prisma, { lat: deLat, lon: deLon }, { lat: versLat, lon: versLon });
    res.json({
      longueurM: trajet.longueurM,
      troncons: trajet.troncons.map(({ id, ordre, code, nom, classe, etat, etatDeclare, region, longueurM, parcourM, partiel, trace, traceEntiere }) => ({
        id, ordre, code, nom, classe, etat, etatDeclare, region, longueurM, parcourM, partiel, trace, traceEntiere,
      })),
      avertissements: trajet.avertissements.filter((message) => !message.includes("changer son etat")),
    });
  } catch (err) {
    if (err instanceof RefusChemin) {
      res.status(err.http).json({ error: err.message, code: err.code });
      return;
    }
    next(err);
  } finally {
    calculsActifs--;
  }
};
