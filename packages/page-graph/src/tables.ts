import {
  captureLimits,
  type GraphLink,
  type RawBlock,
  type TypedValue,
  type ValueType,
} from "@morph/contracts";
import { dominantType, typeValue } from "./values.js";

type RawTable = Extract<RawBlock, { kind: "table" }>;

export interface ShapedCell {
  text: string;
  value: TypedValue;
  links: GraphLink[];
  header: boolean;
  column: number;
  colspan: number;
  rowspan: number;
}

export interface ShapedRow {
  header: boolean;
  rowKey: string | null;
  label: string | null;
  cells: ShapedCell[];
}

export interface ShapedTable {
  caption: string | null;
  columns: { index: number; label: string | null; type: ValueType }[];
  rows: ShapedRow[];
  droppedColumns: number;
}

export interface CellCleaner {
  text(value: string): string;
  links(links: RawTable["rows"][number]["cells"][number]["links"]): GraphLink[];
}

/**
 * Places cells on the grid (expanding row and column spans), finds leading header rows, labels
 * columns from them and types every cell. A header row made of one cell spanning the whole
 * table is a title, not column labels.
 */
export function shapeTable(raw: RawTable, clean: CellCleaner, lang: string | null): ShapedTable {
  const occupied: boolean[][] = raw.rows.map(() => []);
  let droppedColumns = 0;
  const rows: ShapedRow[] = [];
  /** Labels of row headers that span down into later rows, by row index. */
  const spannedLabels: (string | null)[] = [];
  let width = 0;
  raw.rows.forEach((row, r) => {
    let column = 0;
    const cells: ShapedCell[] = [];
    for (const cell of row.cells) {
      while (occupied[r]?.[column]) column += 1;
      if (column >= captureLimits.maxTableColumns) {
        droppedColumns += 1;
        continue;
      }
      const colspan = Math.min(cell.colspan, captureLimits.maxTableColumns - column);
      const rowspan = Math.min(cell.rowspan, raw.rows.length - r);
      for (let dr = 0; dr < rowspan; dr++)
        for (let dc = 0; dc < colspan; dc++) {
          const target = occupied[r + dr];
          if (target) target[column + dc] = true;
        }
      const text = clean.text(cell.text);
      cells.push({
        text,
        value: cell.header ? typeValue("") : typeValue(text, { lang }),
        links: clean.links(cell.links),
        header: cell.header,
        column,
        colspan,
        rowspan,
      });
      column += colspan;
    }
    width = Math.max(width, column);
    const allHeader = cells.length > 0 && cells.every((cell) => cell.header);
    const first = cells[0];
    const rowHeader =
      first?.header && !allHeader && (row.cells[0]?.scope === "row" || first.column === 0);
    const label = rowHeader && first ? first.text || null : null;
    // A row header spanning several rows labels each of them, not only the first.
    if (label && first && first.rowspan > 1)
      for (let dr = 1; dr < first.rowspan; dr++) spannedLabels[r + dr] ??= label;
    rows.push({
      header: row.section === "head" || allHeader,
      rowKey: row.key ?? null,
      label: label ?? spannedLabels[r] ?? null,
      cells,
    });
  });

  let headerRows = 0;
  while (headerRows < rows.length && rows[headerRows]?.header) headerRows += 1;
  const titleRow = (row: ShapedRow) =>
    row.cells.length === 1 && (row.cells[0]?.colspan ?? 0) >= width;
  let caption = raw.caption ? clean.text(raw.caption) || null : null;
  const labels: string[][] = Array.from({ length: width }, () => []);
  for (const row of rows.slice(0, headerRows)) {
    if (titleRow(row)) {
      caption ??= row.cells[0]?.text || null;
      continue;
    }
    for (const cell of row.cells) {
      if (!cell.text) continue;
      for (let c = cell.column; c < cell.column + cell.colspan && c < width; c++) {
        const list = labels[c];
        if (list && list.at(-1) !== cell.text) list.push(cell.text);
      }
    }
  }

  const columns = labels.map((parts, index) => {
    const values = rows
      .slice(headerRows)
      .filter((row) => !row.header)
      .flatMap((row) =>
        row.cells.filter((cell) => cell.column === index && !cell.header && cell.text),
      )
      .map((cell) => cell.value);
    return {
      index,
      label: parts.length > 0 ? parts.join(" / ") : null,
      type: dominantType(values),
    };
  });
  return { caption, columns, rows, droppedColumns };
}
