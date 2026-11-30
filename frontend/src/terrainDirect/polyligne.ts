/**
 * Polyligne encodee (algorithme « encoded polyline », celui de `ST_AsEncodedPolyline` de PostGIS) : 5 decimales, latitude puis
 * longitude, ecarts successifs. Le pack l'emploie parce qu'elle pese quatre a cinq fois moins que des coordonnees JSON.
 *
 * Le decodeur ne fait confiance a rien : une chaine tronquee ou un caractere hors alphabet rend `null`, et le troncon est ecarte de
 * l'index plutot que dessine de travers.
 */

const FACTEUR = 1e5;

/** Coordonnees a plat : `[lat0, lon0, lat1, lon1, ...]`. `null` si la chaine n'est pas une polyligne valide d'au moins deux points. */
export function decoderPolyligne(trace: string): Float64Array | null {
  const sortie: number[] = [];
  let i = 0;
  let lat = 0;
  let lon = 0;
  const n = trace.length;
  while (i < n) {
    for (let axe = 0; axe < 2; axe += 1) {
      let resultat = 0;
      let decalage = 0;
      let octet: number;
      do {
        if (i >= n) return null;
        octet = trace.charCodeAt(i) - 63;
        i += 1;
        if (octet < 0 || octet > 63 || decalage > 30) return null;
        resultat |= (octet & 0x1f) << decalage;
        decalage += 5;
      } while (octet >= 0x20);
      const ecart = resultat & 1 ? ~(resultat >> 1) : resultat >> 1;
      if (axe === 0) lat += ecart; else lon += ecart;
    }
    const la = lat / FACTEUR;
    const lo = lon / FACTEUR;
    if (la < -90 || la > 90 || lo < -180 || lo > 180) return null;
    sortie.push(la, lo);
  }
  return sortie.length >= 4 ? Float64Array.from(sortie) : null;
}

function encoderValeur(v: number): string {
  let e = v < 0 ? ~(v << 1) : v << 1;
  let s = "";
  while (e >= 0x20) {
    s += String.fromCharCode((0x20 | (e & 0x1f)) + 63);
    e >>= 5;
  }
  return s + String.fromCharCode(e + 63);
}

/** Encode des points `[lat, lon]`. Sert aux tests et aux jeux d'essai : le serveur encode lui-meme ses traces. */
export function encoderPolyligne(points: readonly (readonly [number, number])[]): string {
  let s = "";
  let lat = 0;
  let lon = 0;
  for (const [la, lo] of points) {
    const a = Math.round(la * FACTEUR);
    const o = Math.round(lo * FACTEUR);
    s += encoderValeur(a - lat) + encoderValeur(o - lon);
    lat = a;
    lon = o;
  }
  return s;
}
