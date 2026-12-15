import test from "node:test";
import assert from "node:assert/strict";
import { briefGap, coverage, freshnessOf, newestFirst, parsePeriodEnd, plansByVertical } from "./libraryHealth";
import { DEFAULT_VERTICALS, NO_FILTER, filterLibrary, suggestResearch } from "./datasetLabels";
import { applyDatasetEdit, type ResearchDataset, type ResearchDatasetSummary } from "./partnerData";
import { toSummary } from "../storage/localFileAdapter";

const NOW = new Date("2026-12-15T12:00:00Z");
const d = (o: Partial<ResearchDatasetSummary> = {}): ResearchDatasetSummary => ({
  id: "d", revision: 1, title: "Research", provider: "gwi", providerLabel: "", advertiserName: "", advertiserKey: "", category: "", markets: [], period: "2026", description: "",
  fileCount: 1, fileHashes: [], factCounts: { pending: 0, approved: 5, rejected: 0 }, extraction: { status: "done", at: "" }, createdAt: "", createdBy: "", updatedAt: "", updatedBy: "",
  archived: false, labelsConfirmedAt: "2026-12-01", audience: "vertical", verticals: ["telecommunications"], tags: ["media habits"], ...o,
});

test("the end of a period is read from the ways partners write it", () => {
  const cases: Array<[string, string | null]> = [
    ["Sep 2025 - Jul 2026", "2026-07"], ["Jan - Aug 2026", "2026-08"], ["ACS 2020-2024", "2024-12"], ["ACS 5-Year 2024", "2024-12"], ["2025", "2025-12"], ["2026", "2026-12"],
    ["Q2 2026", "2026-06"], ["2025 Q4", "2025-12"], ["H1 2026", "2026-06"], ["Sept. 2025", "2025-09"], ["March 15, 2026", "2026-03"], ["2026-03-31", "2026-03"], ["03/31/2026", "2026-03"], ["3/2026", "2026-03"],
    ["2023-24", "2024-12"], ["2023/24", "2024-12"], ["FY2025", "2025-12"], ["Fall 2025", "2025-11"], ["Next 12 months, as of 2026", "2026-12"], ["September 2025 – July 2026", "2026-07"],
    ["2025, with forecasts to 2030", "2025-12"],
    ["Not stated (workbook generated Sept 2026)", null], ["", null], ["Last 12 months", null], ["2030 forecast", null], ["Wave 12", null],
  ];
  for (const [period, end] of cases) assert.equal(parsePeriodEnd(period, NOW), end, period);
});

test("each partner's data ages at its own pace, and never before its limit", () => {
  const state = (provider: ResearchDatasetSummary["provider"], period: string) => freshnessOf(d({ provider, period }), NOW).state;
  assert.equal(state("mediaradar", "Dec 2025"), "current");
  assert.equal(state("mediaradar", "Nov 2025"), "old");
  assert.equal(state("gwi", "Nov 2025"), "current");
  assert.equal(state("census", "2023"), "current");
  assert.equal(state("census", "2022"), "old");
  assert.equal(state("statista", "Not stated"), "unknown");
  assert.equal(state("gwi", "2026"), "current", "a year still running");
});

test("a reviewer's date wins over the period's, and can be taken back", () => {
  assert.equal(freshnessOf(d({ provider: "mediaradar", period: "2026", periodEnd: "2024-01" }), NOW).state, "old");
  const existing = { ...d({ periodEnd: "2024-01" }), files: [], facts: [] } as ResearchDataset;
  assert.equal(applyDatasetEdit(existing, { title: "x" }, "Ana", "now").periodEnd, "2024-01");
  assert.equal(applyDatasetEdit(existing, { periodEnd: "2025-06" }, "Ana", "now").periodEnd, "2025-06");
  assert.equal(applyDatasetEdit(existing, { periodEnd: "soon" }, "Ana", "now").periodEnd, "2024-01");
  assert.equal(applyDatasetEdit(existing, { periodEnd: "" }, "Ana", "now").periodEnd, undefined);
});

test("newer data comes first, and old data is still suggested and listed", () => {
  const library = [d({ id: "none", period: "" }), d({ id: "old", period: "2019" }), d({ id: "new", period: "2026" })];
  assert.deepEqual(newestFirst(library, NOW).map((x) => x.id), ["new", "old", "none"]);
  const tagged = library.map((x) => ({ ...x, tags: ["home internet"] }));
  const result = suggestResearch(tagged, { advertiserName: "X", text: "home internet", geography: "", verticals: ["telecommunications"], tags: [] }, DEFAULT_VERTICALS);
  assert.deepEqual(result.suggested.map((s) => s.id), ["new", "old", "none"]);
  assert.deepEqual(filterLibrary(library, { ...NO_FILTER, status: "undated" }).map((x) => x.id), ["none"]);
  assert.deepEqual(filterLibrary(library, { ...NO_FILTER, status: "old" }).map((x) => x.id), ["old"]);
});

test("coverage puts the verticals planned for most first and shows the best research for each kind", () => {
  const rows = coverage([
    d({ id: "stale", provider: "mediaradar", period: "2020", tags: ["competitive spend"] }),
    d({ id: "fresh", provider: "mediaradar", period: "Oct 2026", tags: ["competitive spend", "home internet"] }),
    d({ id: "health", verticals: ["healthcare-medical"], period: "2020", tags: ["competitive spend"] }),
  ], DEFAULT_VERTICALS, { qsr: 9, telecommunications: 6 }, NOW);
  assert.deepEqual(rows.slice(0, 2).map((r) => [r.name, r.plans]), [["QSR", 9], ["Telecommunications", 6]]);
  assert.equal(rows[0].cells.spend.state, "none");
  assert.deepEqual([rows[1].cells.spend.state, rows[1].cells.spend.datasets.map((x) => x.id), rows[1].cells.audience.state], ["current", ["fresh", "stale"], "none"]);
  assert.equal(rows.find((r) => r.vertical === "healthcare-medical")!.cells.spend.state, "old");
});

test("coverage does not count what other plans cannot use", () => {
  const cell = (o: Partial<ResearchDatasetSummary>) => coverage([d(o)], DEFAULT_VERTICALS, {}, NOW).find((r) => r.vertical === "telecommunications")!.cells.audience.state;
  assert.equal(cell({}), "current");
  assert.equal(cell({ audience: "advertiser", advertiserName: "Acme" }), "single");
  assert.equal(cell({ labelsConfirmedAt: undefined }), "none");
  assert.equal(cell({ factCounts: { pending: 5, approved: 0, rejected: 0 } }), "none");
});

test("research for any advertiser has its own row instead of filling every gap", () => {
  const rows = coverage([d({ audience: "any", verticals: [], tags: ["demographics"] })], DEFAULT_VERTICALS, { qsr: 2 }, NOW);
  assert.deepEqual([rows[0].name, rows[0].cells.audience.state, rows[1].name, rows[1].cells.audience.state], ["Any advertiser", "current", "QSR", "none"]);
});

test("a retired vertical stays only while plans still use it", () => {
  const list = [{ id: "qsr", name: "QSR", hint: "", retired: true }];
  assert.equal(coverage([], list, {}, NOW).length, 0);
  assert.equal(coverage([], list, { qsr: 1 }, NOW).length, 1);
});

test("plans are counted once per vertical, from the last 90 days", () => {
  const made = (daysAgo: number, verticals?: string[]) => ({ createdAt: new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString(), verticals });
  assert.deepEqual(plansByVertical([made(1, ["qsr", "retail"]), made(89, ["qsr", "qsr"]), made(91, ["qsr"]), made(5)], NOW), { plans: { qsr: 2, retail: 1 }, noVertical: 1 });
});

test("a plan's verticals are on its listing, and the plan itself is unchanged", () => {
  const plan: any = { id: "p", createdAt: "", payload: { verticals: ["qsr"] } };
  assert.deepEqual(toSummary(plan).verticals, ["qsr"]);
  assert.equal("verticals" in toSummary({ ...plan, payload: {} }), false);
  assert.equal("verticals" in plan, false);
});

test("a brief is told when nothing fits its verticals", () => {
  assert.deepEqual(briefGap([d()], ["qsr"]), { verticals: ["qsr"], single: false });
  assert.deepEqual(briefGap([d({ audience: "advertiser", advertiserName: "Acme" })], ["telecommunications"]), { verticals: ["telecommunications"], single: true });
  assert.equal(briefGap([d()], ["qsr", "telecommunications"]), null);
  assert.equal(briefGap([d()], []), null);
  assert.equal(briefGap([d()], ["other"]), null);
});
