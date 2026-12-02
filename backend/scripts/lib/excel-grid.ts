/**
 * Lecture d'une feuille Excel sous forme de grille positionnelle (tableau de
 * tableaux), pour les scripts d'import qui adressent leurs colonnes par indice.
 *
 * Remplace XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" }) du paquet
 * `xlsx`, retire du projet au profit d'exceljs pour cause de CVE — voir l'en-tete
 * de src/lib/excel.ts. Les conventions de sheet_to_json sont reproduites, sans
 * quoi l'indexation positionnelle des scripts se decalerait :
 *   - une entree par ligne du classeur, lignes vides comprises (la ligne 1 du
 *     classeur est a l'indice 0) ;
 *   - chaque ligne est completee jusqu'a la largeur de la feuille ;
 *   - cellule vide -> "" (l'equivalent de defval).
 *
 * LIMITE DE FORMAT : exceljs ne lit que .xlsx, la ou `xlsx` lisait aussi le
 * format binaire .xls (BIFF). Un classeur .xls doit etre converti au prealable ;
 * openWorkbook le refuse explicitement plutot que d'echouer sur une erreur zip.
 */
import ExcelJSDefault from "exceljs";
import { cellValue } from "../../src/lib/excel";

export interface Workbook {
  /**
   * Grille positionnelle de la feuille `name`. Leve si la feuille est absente,
   * en listant les feuilles reellement presentes.
   */
  sheet(name: string): unknown[][];
}

/**
 * Valeur d'une cellule dans la grille, avec les conventions de sheet_to_json :
 *   - cellule secondaire d'une zone fusionnee -> "" (exceljs y repete la valeur de la cellule principale ; sheet_to_json ne
 *     la donnait qu'une fois, et un script qui lit ligne par ligne creerait sinon un ouvrage en double) ;
 *   - formule sans resultat en cache, ou en erreur (#REF!, #N/A...) -> "" (et non « [object Object] ») ;
 *   - cellule vide -> "".
 */
function valeurGrille(cell: ExcelJSDefault.Cell): unknown {
  if (cell.isMerged && cell.master && cell.master.address !== cell.address) return "";
  const v = cellValue(cell);
  if (v === null || v === undefined) return "";
  if (typeof v === "object" && !(v instanceof Date)) return "";
  return v;
}

export async function openWorkbook(filePath: string): Promise<Workbook> {
  if (/\.xls$/i.test(filePath)) {
    throw new Error(
      `Format .xls non pris en charge (${filePath}). exceljs ne lit que .xlsx : ` +
        "convertir le classeur (Excel/LibreOffice, « Enregistrer sous » au format .xlsx) puis relancer.",
    );
  }

  const workbook = new ExcelJSDefault.Workbook();
  await workbook.xlsx.readFile(filePath);

  return {
    sheet(name: string): unknown[][] {
      const sheet = workbook.getWorksheet(name);
      if (!sheet) {
        const presentes = workbook.worksheets.map((w) => `"${w.name}"`).join(", ") || "aucune";
        throw new Error(`Feuille "${name}" absente du classeur. Feuilles presentes : ${presentes}.`);
      }
      // Zone utilisee de la feuille (la plage !ref que lisait sheet_to_json) : la grille part de son coin haut-gauche, et non
      // toujours de A1, sinon un classeur qui commence en B2 decalerait les indices des scripts.
      const zone = sheet.dimensions as unknown as { top: number; left: number; bottom: number; right: number } | undefined;
      if (!zone || !zone.top || sheet.actualRowCount === 0) return [];
      const grid: unknown[][] = [];
      for (let rowNumber = zone.top; rowNumber <= zone.bottom; rowNumber++) {
        const row = sheet.getRow(rowNumber);
        const cells: unknown[] = [];
        for (let colNumber = zone.left; colNumber <= zone.right; colNumber++) {
          cells.push(valeurGrille(row.getCell(colNumber)));
        }
        grid.push(cells);
      }
      return grid;
    },
  };
}
