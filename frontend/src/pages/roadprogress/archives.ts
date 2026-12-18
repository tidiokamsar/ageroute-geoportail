import type { EvenementRp } from "../../lib/roadprogressApi";

function mots(texte: string) {
  return texte.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/)
    .filter(Boolean).map(m => m.length > 3 ? m.replace(/s$/, "") : m);
}

export function correspond(e: EvenementRp, question: string) {
  const termes = mots(question).filter(m => !/^(de|du|le|les|la|des|en|au|l|sur|pour|et|quel|quelle|quels|quelles|montre|moi|trouve|voir|affiche|sont|il|y|a|ce|projet)$/.test(m));
  const source = e.type === "DOCUMENT" ? [e.titre,e.categorie,e.troncon,e.annee] :
    e.type === "ACTIVITE" ? [e.activite,e.code,e.statutValidation] :
    e.type === "MISSION" ? [e.code,e.intitule] :
    e.type === "OBSERVATION" ? [e.statut,e.nature] :
    e.type === "TRANSITION_OT" ? [e.de,e.vers,e.action,"ordre travaux"] :
    e.type === "PHOTO_OT" ? [e.prise,"ordre travaux"] : [];
  const index = new Set(mots([e.type,e.date,...source].join(" ")));
  return termes.every(t=>index.has(t));
}

type Photo = Extract<EvenementRp,{type:"PHOTO"|"PHOTO_OT"}>;
export function ecart(a: Photo,b: Photo) {
  if (a.lat == null || a.lon == null || b.lat == null || b.lon == null) return null;
  const rad = Math.PI/180;
  const h = Math.sin((a.lat-b.lat)*rad/2)**2 + Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((a.lon-b.lon)*rad/2)**2;
  const angle = a.type==="PHOTO" && b.type==="PHOTO" && a.cap!=null && b.cap!=null ? Math.abs(a.cap-b.cap)%360 : null;
  return { metres: Math.round(12742000*Math.asin(Math.sqrt(Math.min(1,h)))), angle: angle==null ? null : Math.min(angle,360-angle) };
}
