import * as XLSX_MODULE from "xlsx";
import { docxLines } from "../utils/docxText";
import { fileExtension } from "../research/partnerData";
import type { SourceCell, SourceSheet } from "../research/factReview";

// Uploaded research files as rows, to show beside a figure and to check its number against. Read on
// the server: the files are licensed, so only the part being looked at is sent.

// SheetJS is on the default export under Node's CommonJS interop, and by name in a bundle.
const XLSX: typeof XLSX_MODULE = (XLSX_MODULE as any).read ? XLSX_MODULE : (XLSX_MODULE as any).default;

const MAX_ROWS = 20_000;

/** A spreadsheet's sheets, or a document's lines as one column. Throws if it cannot be read. */
export function readSourceSheets(bytes: Buffer, fileName: string): SourceSheet[] {
  const ext = fileExtension(fileName);
  if (ext === "docx") return [{ name: "Document", rows: docxLines(new Uint8Array(bytes)).map((line) => [line]) }];
  if (ext === "txt") return [{ name: "Document", rows: bytes.toString("utf8").split(/\r?\n/).filter((l) => l.trim()).slice(0, MAX_ROWS).map((line) => [line]) }];
  // codepage: a CSV without a byte-order mark is otherwise read as Windows-1252.
  const workbook = XLSX.read(bytes, { type: "buffer", sheetRows: MAX_ROWS, codepage: 65001, cellDates: false });
  return workbook.SheetNames.map((name) => {
    const sheet = workbook.Sheets[name];
    // From A1, so row numbers are the file's own even when it starts with blank rows.
    const range = { ...XLSX.utils.decode_range(sheet["!ref"] || "A1"), s: { r: 0, c: 0 } };
    const read = <T,>(raw: boolean) => XLSX.utils.sheet_to_json<T[]>(sheet, { header: 1, raw, defval: null, blankrows: true, range });
    return {
      name,
      rows: read<SourceCell>(false),
      values: read<unknown>(true).map((row) => row.map((v) => (typeof v === "number" ? v : null))),
    };
  });
}

// Files never change once stored, and a reviewer moves through many figures of one file.
const CACHE_SIZE = 3;
const cache = new Map<string, SourceSheet[]>();

export function cachedSourceSheets(storedId: string, fileName: string, bytes: Buffer): SourceSheet[] {
  const sheets = cache.get(storedId) ?? readSourceSheets(bytes, fileName);
  cache.delete(storedId);
  cache.set(storedId, sheets);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
  return sheets;
}
