import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX_MODULE from "xlsx";
import { approveClear, figureWarnings, figuresNotInSource, fillDetails, findFigure, isSameNumber, mergeReread, numbersIn, pageOf, sheetOf, viewSource, type SourceSheet } from "./factReview";
import { applyDatasetEdit, buildPartnerDossier, extractionInstructions, normalizeExtraction, type ResearchDataset, type ResearchFact } from "./partnerData";
import { readSourceSheets } from "../server/researchSource";

const XLSX: typeof XLSX_MODULE = (XLSX_MODULE as any).utils ? XLSX_MODULE : (XLSX_MODULE as any).default;

let n = 0;
const fact = (o: Partial<ResearchFact> = {}): ResearchFact => ({
  id: `f${++n}`, statement: "38% of Boston adults stream weekly.", figure: "38%", measure: "share", population: "Adults", geography: "Boston", period: "2026",
  location: "p. 1", fileName: "a.pdf", fromSummary: false, status: "pending", ...o,
});
const dataset = (facts: ResearchFact[], o: Partial<ResearchDataset> = {}) => ({
  id: "d", revision: 1, title: "a", provider: "gwi", providerLabel: "", advertiserName: "", advertiserKey: "", category: "", markets: [], period: "", description: "",
  fileCount: 1, fileHashes: [], factCounts: { pending: 0, approved: 0, rejected: 0 }, extraction: { status: "done", at: "" }, createdAt: "", createdBy: "", updatedAt: "", updatedBy: "",
  archived: false, files: [{ fileName: "a.pdf" }], facts, ...o,
}) as ResearchDataset;
const warn = (facts: ResearchFact[], o: Partial<ResearchDataset> = {}, missing: string[] = []) => [...figureWarnings(dataset(facts, o), new Set(missing)).values()].flat();

test("a complete figure is clear", () => {
  assert.deepEqual(warn([fact()]), []);
});

test("a figure from a write-up is marked", () => {
  assert.match(warn([fact({ fromSummary: true })])[0], /write-up/);
});

test("a figure with no period is marked until it or the upload has one", () => {
  assert.match(warn([fact({ period: "" })])[0], /No period/);
  assert.match(warn([fact({ period: "Not stated (workbook generated Sept 2026)" })], { period: "Not stated" })[0], /No period/);
  assert.deepEqual(warn([fact({ period: "Not stated" })], { period: "Q3 2026" }), []);
});

test("a figure with no geography is marked unless the upload names its markets", () => {
  assert.match(warn([fact({ geography: "" })])[0], /No geography/);
  assert.deepEqual(warn([fact({ geography: "" })], { markets: ["Boston"] }), []);
  assert.deepEqual(warn([fact({ geography: "Nashville" })]), [], "a place starting with 'na' is a place");
});

test("a measure that does not fit its figure is marked", () => {
  const measure = (figure: string, m: ResearchFact["measure"]) => warn([fact({ figure, measure: m })]);
  assert.match(measure("949.5%", "share")[0], /over 100%/);
  assert.match(measure("142", "share")[0], /not a percentage/);
  assert.match(measure("42%", "index")[0], /is a percentage/);
  assert.match(measure("12%", "spend")[0], /not in dollars/);
  assert.match(measure("12%", "count")[0], /is a percentage/);
  for (const [figure, m] of [["100%", "share"], ["1 in 4", "share"], ["190 index", "index"], ["20.8% reach, 949.5 index", "index"], ["$316,976", "spend"], ["1.3M", "count"], ["142%", "rate"]] as const) {
    assert.deepEqual(measure(figure, m), [], `${figure} as ${m}`);
  }
});

test("the same claim with two values is marked on both, and settled by rejecting one", () => {
  const [a, b] = [fact(), fact({ statement: "44% of Boston adults stream weekly.", figure: "44%" })];
  assert.equal(warn([a, b]).length, 2);
  assert.deepEqual(warn([a, { ...b, status: "rejected" }]), []);
  assert.equal(warn([a, { ...b, status: "approved" }]).length, 1, "only the undecided one");
});

test("different groups, periods and places are not a disagreement", () => {
  const of = (ages: string, figure: string) => fact({ statement: `${figure} of adults ages ${ages} stream.`, figure });
  assert.deepEqual(warn([of("18-24", "40%"), of("25-34", "50%"), fact(), fact({ geography: "Detroit", figure: "41%", statement: "41% of Boston adults stream weekly." })]), []);
});

test("a figure added to its sentence is marked until the sentence is rewritten", () => {
  const read = normalizeExtraction({ facts: [
    { statement: "Most households own a tablet.", figure: "64%", geography: "US", period: "2026" },
    { statement: "64% of households own a phone.", figure: "64%", geography: "US", period: "2026" },
  ] }, [{ fileName: "a.pdf", role: "source" }], () => `x${++n}`);
  assert.deepEqual(read.facts.map((f) => Boolean(f.figureAdded)), [true, false]);
  assert.match(warn(read.facts)[0], /did not contain/);
  const edited = applyDatasetEdit(dataset(read.facts), { facts: [{ id: read.facts[0].id, statement: "64% of households own a tablet." }] }, "Ana", "now");
  assert.deepEqual(warn(edited.facts), []);
});

test("approving all clear figures leaves marked and rejected ones alone", () => {
  const facts = [fact(), fact({ fromSummary: true, statement: "Another thing entirely is 38%." }), fact({ status: "rejected", statement: "Something else is 38%." })];
  assert.deepEqual(approveClear(facts, figureWarnings(dataset(facts))).map((f) => f.status), ["approved", "pending", "rejected"]);
});

const book = (): SourceSheet[] => {
  const wb = XLSX.utils.book_new();
  const money = XLSX.utils.aoa_to_sheet([[], ["Total", 15393268.81], ["T-Mobile", 0.605], ["In millions", 1.2], ["Small", 4.6], ["Five", 0.05]]);
  money.B2.z = "$#,##0";
  money.B3.z = "0.0%";
  money.B6.z = "0%";
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Contents"]]), "Summary");
  XLSX.utils.book_append_sheet(wb, money, "Executive Summary");
  return readSourceSheets(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }), "spend.xlsx");
};

test("a figure is found however the spreadsheet stores it", () => {
  const figures = ["$15,393,269", "$15,393,268.81", "60.5%", "$1.2M", "$15.4 million"].map((figure) => ({ id: figure, figure }));
  assert.deepEqual(figuresNotInSource([...figures, { id: "wrong", figure: "61.5%" }, { id: "typo", figure: "$15,393,296" }, { id: "none", figure: "ranked first" }], book()), ["wrong", "typo"]);
});

test("the exact cell is highlighted, not every number that rounds to it", () => {
  const sheet = book()[1];
  assert.deepEqual(findFigure(sheet, "5%"), [[5, 1]]);
  assert.deepEqual(findFigure(sheet, "$15,393,268.81"), [[1, 1]]);
});

test("the named sheet opens, and one without the figure says where it is", () => {
  const view = viewSource(book(), "table", { location: "Sheet: Executive Summary", figure: "60.5%" });
  assert.deepEqual([view.sheet, view.hits, view.rows[2], view.firstRow], ["Executive Summary", [[2, 1]], ["T-Mobile", "60.5%"], 1]);
  const wrong = viewSource(book(), "table", { location: "Sheet: Summary", figure: "60.5%" });
  assert.deepEqual([wrong.sheet, wrong.hits, wrong.foundIn], ["Summary", [], ["Executive Summary"]]);
  assert.equal(viewSource(book(), "table", { location: "Rows 2-3", figure: "60.5%" }).sheet, "Executive Summary", "no sheet named: the one holding it");
});

test("a figure far down a long sheet is in the part that is sent", () => {
  const rows = Array.from({ length: 5000 }, (_, i) => [`row ${i}`, i === 3000 ? "77.7%" : "x"]);
  const view = viewSource([{ name: "S", rows }], "table", { location: "", figure: "77.7%" });
  assert.equal(view.rows[view.hits[0][0]][0], "row 3000");
  assert.equal(view.firstRow + view.hits[0][0], 3001);
  assert.ok(view.rows.length <= 200);
});

test("pages and sheets are read from the location, or left unknown", () => {
  assert.deepEqual(["p. 3", "Page 12", "pp. 4-5", "Chart", "Rows 2-3", ""].map(pageOf), [3, 12, 4, null, null, null]);
  assert.equal(sheetOf("Sheet: Executive Summary, row 4", ["Summary", "Executive Summary"]), "Executive Summary");
});

test("scaled and decimal numbers are read as their value", () => {
  assert.deepEqual(numbersIn("1.3M adults, 42 % and 15,798.3 million").map((x) => x.value), [1.3e6, 42, 15798.3e6]);
  assert.deepEqual(numbersIn("3 months").map((x) => x.value), [3]);
  assert.equal(isSameNumber(numbersIn("38%")[0], 0.384), true);
  assert.equal(isSameNumber(numbersIn("38.4%")[0], 0.38), false);
});

test("reading again keeps every decision, skips repeats however worded, and adds what was missed", () => {
  const existing = [fact({ status: "approved", reviewedBy: "Ana" }), fact({ status: "rejected", statement: "12% of Detroit adults plan to switch providers.", figure: "12%", geography: "Detroit" })];
  const read = [
    fact({ statement: "Weekly streaming reaches 38% of adults in Boston." }),
    fact({ statement: "12% of adults in Detroit plan to switch internet providers.", figure: "12%", geography: "Detroit" }),
    fact({ statement: "38% of Fargo homeowners bought a dishwasher.", geography: "Fargo" }),
  ];
  const merged = mergeReread(existing, read);
  assert.deepEqual(merged.facts.slice(0, 2), existing);
  assert.deepEqual([merged.added, merged.repeats, merged.facts[2].statement], [1, 2, read[2].statement]);
});

test("reading again stops at the limit and says how many did not fit", () => {
  const read = ["Cats nap", "Dogs bark", "Fish swim"].map((s, i) => fact({ statement: `${s} for ${i + 40}% of owners.`, figure: `${i + 40}%` }));
  const merged = mergeReread([fact()], read, 2);
  assert.deepEqual([merged.facts.length, merged.added, merged.overLimit], [2, 1, 2]);
});

test("a second reading fills blanks left by a failed one and never replaces what a person wrote", () => {
  const read = normalizeExtraction({ title: "Streaming habits", provider: "gwi", period: "2026", category: "Streaming", markets: ["US"], facts: [] }, [{ fileName: "a.pdf", role: "source" }], () => "x");
  const failed = fillDetails(dataset([], { provider: "other", extraction: { status: "failed", at: "" }, category: "Mine" }), read);
  assert.deepEqual([failed.title, failed.provider, failed.period, failed.category, failed.markets], ["Streaming habits", "gwi", "2026", "Mine", ["US"]]);
  assert.equal(fillDetails(dataset([]), read).title, undefined);
});

test("the reader is told what is already recorded only when reading again", () => {
  assert.doesNotMatch(extractionInstructions([], null), /ALREADY RECORDED/);
  assert.match(extractionInstructions([], null, undefined, ["38% stream."]), /ALREADY RECORDED[\s\S]*- 38% stream\./);
});

test("a figure without a period carries the upload's into the plan, never a reviewer's note", () => {
  const text = (period: string) => buildPartnerDossier([dataset([fact({ status: "approved", period: "Not stated (workbook)" })], { period })], { advertiserName: "X" })!.dossier.text;
  assert.match(text("Q3 2026"), /Boston; period: Q3 2026/);
  assert.doesNotMatch(text(""), /Not stated/);
});
