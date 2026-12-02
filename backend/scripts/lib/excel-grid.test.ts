import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { openWorkbook } from "./excel-grid";

/**
 * La grille positionnelle doit reproduire sheet_to_json({ header: 1, defval: "" }) : les scripts d'import adressent leurs
 * colonnes par indice, et une ligne vide sautee decalerait tout le classeur d'une ligne.
 */
let dossier: string;
let fichier: string;

beforeAll(async () => {
  dossier = mkdtempSync(join(tmpdir(), "excel-grid-"));
  fichier = join(dossier, "essai.xlsx");
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Ouvrages");
  ws.getCell("A1").value = "Code";
  ws.getCell("B1").value = "Nom";
  ws.getCell("C1").value = "Etat";
  // ligne 2 entierement vide
  ws.getCell("A3").value = "OA-1";
  ws.getCell("C3").value = 3;
  ws.getCell("A4").value = "OA-2";
  ws.getCell("B4").value = "Pont";
  wb.addWorksheet("Autre");
  await wb.xlsx.writeFile(fichier);
});

afterAll(() => rmSync(dossier, { recursive: true, force: true }));

describe("openWorkbook().sheet : grille positionnelle", () => {
  it("une entree par ligne du classeur, ligne vide comprise, a la largeur de la feuille, cellule vide en \"\"", async () => {
    const grille = (await openWorkbook(fichier)).sheet("Ouvrages");
    expect(grille).toEqual([
      ["Code", "Nom", "Etat"],
      ["", "", ""],
      ["OA-1", "", 3],
      ["OA-2", "Pont", ""],
    ]);
  });

  it("feuille absente : erreur qui liste les feuilles presentes", async () => {
    const wb = await openWorkbook(fichier);
    expect(() => wb.sheet("Inconnue")).toThrow(/Feuilles presentes : "Ouvrages", "Autre"/);
  });

  it("format .xls refuse explicitement, avant toute lecture", async () => {
    await expect(openWorkbook(join(dossier, "ancien.xls"))).rejects.toThrow(/Format \.xls non pris en charge/);
  });
});
