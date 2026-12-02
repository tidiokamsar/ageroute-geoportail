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

  it("cellules fusionnees : la valeur une seule fois (cellule principale), les autres en \"\" (pas d'ouvrage en double)", async () => {
    const f = join(dossier, "fusion.xlsx");
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("F");
    ws.getCell("A1").value = "PK"; ws.getCell("B1").value = "Nom";
    ws.getCell("A2").value = 12; ws.getCell("B2").value = "Pont du Konkoure";
    ws.mergeCells("A2:A3"); ws.mergeCells("B2:B3");
    await wb.xlsx.writeFile(f);
    expect((await openWorkbook(f)).sheet("F")).toEqual([["PK", "Nom"], [12, "Pont du Konkoure"], ["", ""]]);
  });

  it("formule : son resultat ; sans resultat en cache ou en erreur : \"\" (jamais « [object Object] »)", async () => {
    const f = join(dossier, "formules.xlsx");
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("F");
    ws.getCell("A1").value = { formula: "1+1", result: 2 };
    ws.getCell("B1").value = { formula: "A9/0" };
    ws.getCell("C1").value = { error: "#REF!" } as unknown as ExcelJS.CellValue;
    await wb.xlsx.writeFile(f);
    expect((await openWorkbook(f)).sheet("F")).toEqual([[2, "", ""]]);
  });

  it("feuille qui ne commence pas en A1 : la grille part du coin de la zone utilisee (comme sheet_to_json)", async () => {
    const f = join(dossier, "decalee.xlsx");
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("F");
    ws.getCell("B2").value = "Code"; ws.getCell("C2").value = "Etat";
    ws.getCell("B3").value = "OA-9"; ws.getCell("C3").value = "BON";
    await wb.xlsx.writeFile(f);
    expect((await openWorkbook(f)).sheet("F")).toEqual([["Code", "Etat"], ["OA-9", "BON"]]);
  });

  it("feuille vide : grille vide", async () => {
    const f = join(dossier, "vide.xlsx");
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("F");
    await wb.xlsx.writeFile(f);
    expect((await openWorkbook(f)).sheet("F")).toEqual([]);
  });

  it("format .xls refuse explicitement, avant toute lecture", async () => {
    await expect(openWorkbook(join(dossier, "ancien.xls"))).rejects.toThrow(/Format \.xls non pris en charge/);
  });
});
