import { expect, it } from "vitest";
import { correspond, ecart } from "./archives";
const photo = {type:"PHOTO" as const, mediaId:"1",observationId:"2",fichier:"secret",date:"2026-02-01",lat:10,lon:-14,cap:355};
it("cherche par type et année sans indexer les chemins privés",()=>{
  expect(correspond(photo,"Quelles photos en 2026 ?")).toBe(true);
  expect(correspond(photo,"photos en 2025")).toBe(false);
  expect(correspond(photo,"secret")).toBe(false);
});
it("mesure les écarts GPS et les caps autour du nord",()=>{
  expect(ecart(photo,{...photo,lat:10.001,cap:5})).toEqual({metres:111,angle:10});
  expect(ecart(photo,{...photo,lon:null})).toBeNull();
});
