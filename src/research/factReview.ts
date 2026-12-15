// Reviewing partner figures: which ones need a closer look, where a figure sits in its source, and
// how a second reading joins a review already under way.
//
// The checks are plain rules rather than another AI opinion: they explain themselves, cost nothing,
// and cannot misread the file the way the reader that produced the figure may have. A mark only
// orders the work and keeps "approve all" off the doubtful ones; the reviewer still decides.
//
// Pure, shared by the server and the review screen.

import {
  MAX_FACTS_PER_DATASET,
  clientPeriod,
  fileExtension,
  type ExtractedDataset,
  type ResearchDataset,
  type ResearchFact,
} from "./partnerData";

// --- numbers --------------------------------------------------------------------------

export interface ParsedNumber {
  value: number;
  /** Half the last digit shown: how far an unrounded source value may sit from it. */
  tolerance: number;
  percent: boolean;
}

const SCALES: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mm: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9 };
const NUMBER = /(\d[\d,]*(?:\.\d+)?|\.\d+)\s*(%|percent\b|(?:thousand|million|billion|mm|bn|[kmb])\b)?/gi;

/** The numbers in a text, with "1.3M" read as 1,300,000. */
export function numbersIn(text: string): ParsedNumber[] {
  return [...String(text ?? "").matchAll(NUMBER)].flatMap((match) => {
    const digits = match[1].replace(/,/g, "");
    const base = Number(digits);
    if (!Number.isFinite(base)) return [];
    const unit = (match[2] || "").toLowerCase();
    const scale = SCALES[unit] ?? 1;
    const decimals = digits.split(".")[1]?.length ?? 0;
    return [{ value: base * scale, tolerance: 0.5 * 10 ** -decimals * scale, percent: unit === "%" || unit === "percent" }];
  });
}

const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance * (1 + 1e-6) + 1e-9;

/**
 * Whether a source number is the one a figure reports. Spreadsheets keep "38.4%" as 0.384, dollars
 * with cents nobody quotes, and "in millions" columns whose unit is only in the heading.
 */
export function isSameNumber(figure: ParsedNumber, source: number): boolean {
  if (near(source, figure.value, figure.tolerance)) return true;
  if (figure.percent) return near(source * 100, figure.value, figure.tolerance);
  return figure.value >= 1e3 && [1e3, 1e6, 1e9].some((unit) => near(source * unit, figure.value, figure.tolerance));
}

// --- finding a figure in its source ---------------------------------------------------

/** A cell as the file shows it. */
export type SourceCell = string | null;
export interface SourceSheet {
  name: string;
  rows: SourceCell[][];
  /** The stored numbers behind formatted cells: "$15,393,269" may hold 15393268.81, and either may be quoted. */
  values?: Array<Array<number | null>>;
}

/** How well a cell matches: 3 the same number in the same form, 2 the same number, 1 the same once rounded, 0 not. */
function cellMatch(wanted: ParsedNumber[], shown: SourceCell, stored: number | null | undefined): number {
  let best = 0;
  for (const want of wanted) {
    for (const n of shown ? numbersIn(shown) : []) {
      if (near(n.value, want.value, 0)) best = Math.max(best, n.percent === want.percent ? 3 : 2);
      else if (isSameNumber(want, n.value)) best = Math.max(best, 1);
    }
    if (typeof stored === "number" && isSameNumber(want, Math.abs(stored))) best = Math.max(best, 1);
  }
  return best;
}

/**
 * Every [row, column] whose cell holds one of the figure's numbers. Only the best kind of match is
 * returned: "5%" should not light up every 4.6 in the sheet when a cell reads "5%".
 */
export function findFigure(sheet: Pick<SourceSheet, "rows" | "values">, figure: string): Array<[number, number]> {
  const wanted = numbersIn(figure);
  if (wanted.length === 0) return [];
  let best = 1;
  let hits: Array<[number, number]> = [];
  sheet.rows.forEach((row, r) => row.forEach((cell, c) => {
    const match = cellMatch(wanted, cell, sheet.values?.[r]?.[c]);
    if (match < best) return;
    if (match > best) { best = match; hits = []; }
    hits.push([r, c]);
  }));
  return hits;
}

/** Figures with a number their spreadsheet does not contain anywhere. */
export function figuresNotInSource(facts: Array<Pick<ResearchFact, "id" | "figure">>, sheets: SourceSheet[]): string[] {
  // A workbook repeats itself (totals, subtotals, zeroes), so each distinct value is tried once.
  const values = new Set<number>();
  for (const sheet of sheets) {
    for (const row of sheet.rows) for (const cell of row) if (cell) for (const n of numbersIn(cell)) values.add(n.value);
    for (const row of sheet.values ?? []) for (const v of row) if (typeof v === "number") values.add(Math.abs(v));
  }
  const distinct = [...values];
  return facts
    .filter((fact) => numbersIn(fact.figure).some((wanted) => !distinct.some((v) => isSameNumber(wanted, v))))
    .map((fact) => fact.id);
}

/** The PDF page a location names ("p. 3", "Page 12"), or null when it names none. */
export function pageOf(location: string): number | null {
  const page = Number(location.match(/\b(?:pages?|pgs?|pp?|slides?)\b\.?\s*(\d{1,4})/i)?.[1]);
  return page >= 1 ? page : null;
}

/** The sheet a location names. The longest match wins: "Summary" is also in "Executive Summary". */
export function sheetOf(location: string, names: string[]): string | null {
  const text = location.toLowerCase();
  return [...names].sort((a, b) => b.length - a.length).find((name) => name.trim() && text.includes(name.trim().toLowerCase())) ?? null;
}

/** What the server sends of a spreadsheet or document, around where a figure sits. */
export interface SourceView {
  kind: "table" | "text";
  sheets: string[];
  sheet: string;
  rows: SourceCell[][];
  /** The first row's number in the file, counting from 1. */
  firstRow: number;
  totalRows: number;
  /** Positions within `rows`. */
  hits: Array<[number, number]>;
  /** Other sheets holding the figure, when this one does not. */
  foundIn: string[];
}

export const SOURCE_ROWS = 200;
const SOURCE_COLUMNS = 40;
const ROWS_BEFORE_HIT = 20;

/**
 * The part of a file to show beside a figure. The place is text an AI wrote, so it can be wrong:
 * a named sheet is opened even without the figure (that is worth seeing), and where it was found
 * instead is reported.
 */
export function viewSource(sheets: SourceSheet[], kind: SourceView["kind"], at: { location: string; figure: string; sheet?: string }): SourceView {
  const names = sheets.map((s) => s.name);
  const named = at.sheet && names.includes(at.sheet) ? at.sheet : sheetOf(at.location, names);
  const holding = sheets.filter((s) => findFigure(s, at.figure).length > 0).map((s) => s.name);
  const sheet = sheets.find((s) => s.name === (named ?? holding[0])) ?? sheets[0];
  if (!sheet) return { kind, sheets: names, sheet: "", rows: [], firstRow: 1, totalRows: 0, hits: [], foundIn: [] };
  const hits = findFigure(sheet, at.figure);
  const start = hits.length > 0 && hits[0][0] >= SOURCE_ROWS ? hits[0][0] - ROWS_BEFORE_HIT : 0;
  return {
    kind,
    sheets: names,
    sheet: sheet.name,
    rows: sheet.rows.slice(start, start + SOURCE_ROWS).map((row) => row.slice(0, SOURCE_COLUMNS)),
    firstRow: start + 1,
    totalRows: sheet.rows.length,
    hits: hits.filter(([r, c]) => r >= start && r < start + SOURCE_ROWS && c < SOURCE_COLUMNS).map(([r, c]) => [r - start, c]),
    foundIn: hits.length > 0 ? [] : holding,
  };
}

/** Files whose numbers can be checked cell by cell. */
export const isSpreadsheet = (fileName: string) => ["xlsx", "xls", "csv"].includes(fileExtension(fileName));
/** Word and text files are shown as their text. The old .doc format cannot be read here. */
export const isTextDocument = (fileName: string) => ["docx", "txt"].includes(fileExtension(fileName));

// --- figures to look at closely -------------------------------------------------------

const isMissing = (value: string) => !value.trim() || /^(not (stated|specified|given|available|provided)|unknown|n\/?a|none|unspecified)\b/i.test(value.trim());

function measureProblem(fact: ResearchFact): string | null {
  const { figure, measure } = fact;
  const percent = /%|percent/i.test(figure);
  if (measure === "share") {
    if (numbersIn(figure).some((n) => n.percent && n.value > 100)) return "A share over 100%: it may be an index or a growth rate";
    if (!percent && !/\b\d+ (in|of|out of) \d+\b/i.test(figure)) return "Marked as a share, but the figure is not a percentage";
  }
  if (measure === "index" && percent && !/index/i.test(figure)) return "Marked as an index, but the figure is a percentage";
  if (measure === "spend" && (percent || !/\$|usd|dollar/i.test(figure))) return "Marked as ad spend, but the figure is not in dollars";
  if (measure === "count" && percent) return "Marked as a count, but the figure is a percentage";
  return null;
}

/** What a figure is of, with its own value taken out. Other numbers stay: "ages 18-24" is a different group from "25-34". */
function subjectKey(fact: ResearchFact): string {
  const value = fact.figure.match(/\d[\d,]*(?:\.\d+)?/)?.[0];
  const statement = value ? fact.statement.replace(value, "#") : fact.statement;
  return [statement, fact.population, fact.geography, fact.period, fact.measure].join("|").toLowerCase().replace(/[^a-z0-9#|]+/g, " ");
}

/**
 * Why each undecided figure needs a closer look, by fact id. Figures with no entry are clear.
 * Decided figures are never marked: someone has already looked.
 */
export function figureWarnings(dataset: Pick<ResearchDataset, "facts" | "period" | "markets">, notInSource: ReadonlySet<string> = new Set()): Map<string, string[]> {
  const subjects = new Map<string, Set<string>>();
  for (const fact of dataset.facts) {
    if (fact.status === "rejected") continue;
    const key = subjectKey(fact);
    subjects.set(key, (subjects.get(key) ?? new Set()).add(numbersIn(fact.figure).map((n) => n.value).join("/")));
  }
  const datasetPeriod = clientPeriod(dataset.period);
  const warnings = new Map<string, string[]>();
  for (const fact of dataset.facts) {
    if (fact.status !== "pending") continue;
    const reasons = [
      notInSource.has(fact.id) && "This number is not in the spreadsheet",
      (subjects.get(subjectKey(fact))?.size ?? 0) > 1 && "Another figure says the same thing with a different value",
      measureProblem(fact),
      fact.figureAdded && "The sentence did not contain this figure, so it was added: check they belong together",
      fact.fromSummary && "Read from a write-up, not the partner's own data",
      // Filling in the upload's own period or markets settles every figure that lacks one.
      !clientPeriod(fact.period) && !datasetPeriod && "No period. Set one for the whole upload above, or edit this figure",
      isMissing(fact.geography) && dataset.markets.length === 0 && "No geography. Set the markets above, or edit this figure",
    ].filter((r): r is string => Boolean(r));
    if (reasons.length > 0) warnings.set(fact.id, reasons);
  }
  return warnings;
}

/** "Approve all", without the figures that need a look. */
export function approveClear(facts: ResearchFact[], warnings: ReadonlyMap<string, string[]>): ResearchFact[] {
  return facts.map((f) => (f.status === "pending" && !warnings.has(f.id) ? { ...f, status: "approved" } : f));
}

// --- reading again --------------------------------------------------------------------

const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]{3,}/g) ?? []);

/** A second reading words things differently, so a repeat is the same number about much the same thing. */
function isRepeat(a: ResearchFact, b: ResearchFact): boolean {
  const numbers = (f: ResearchFact) => numbersIn(f.figure).map((n) => n.value).sort((x, y) => x - y).join("/");
  if (numbers(a) !== numbers(b)) return false;
  const [x, y] = [words(`${a.statement} ${a.geography}`), words(`${b.statement} ${b.geography}`)];
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / Math.max(1, Math.min(x.size, y.size)) >= 0.6;
}

export interface RereadResult {
  facts: ResearchFact[];
  added: number;
  repeats: number;
  /** New figures there was no room for. */
  overLimit: number;
}

/**
 * Joins a second reading to the figures already there. Nothing existing changes, rejected figures
 * included: a figure someone threw out must not come back for them to throw out again.
 */
export function mergeReread(existing: ResearchFact[], read: ResearchFact[], max = MAX_FACTS_PER_DATASET): RereadResult {
  const fresh = read.filter((fact) => !existing.some((e) => isRepeat(e, fact)));
  const added = fresh.slice(0, Math.max(0, max - existing.length));
  return { facts: [...existing, ...added], added: added.length, repeats: read.length - fresh.length, overLimit: fresh.length - added.length };
}

/** Details a first reading left blank, e.g. because it failed. What is already filled in stays. */
export function fillDetails(dataset: ResearchDataset, read: ExtractedDataset): Partial<ResearchDataset> {
  const or = (current: string | undefined, next: string) => (current?.trim() ? current : next);
  return {
    providerLabel: or(dataset.providerLabel, read.providerLabel),
    category: or(dataset.category, read.category),
    period: or(dataset.period, read.period),
    description: or(dataset.description, read.description),
    notes: or(dataset.notes, read.notes),
    markets: dataset.markets.length ? dataset.markets : read.markets,
    ...(dataset.provider === "other" ? { provider: read.provider } : {}),
    // A failed upload is titled after its file.
    ...(dataset.extraction.status === "failed" && dataset.files.some((f) => f.fileName.replace(/\.[^.]+$/, "") === dataset.title) ? { title: read.title } : {}),
  };
}
