import test from "node:test";
import assert from "node:assert/strict";
import { figureCounts, figureUse } from "./citedFigures";
import { withoutInternalResearch } from "./partnerShare";
import { buildPartnerDossier, normalizePins, partnerRulesFor, scrubForAdvertiser, MAX_PINNED_FIGURES, type PlanFigure, type ResearchDataset, type ResearchFact } from "./partnerData";

const fig = (o: Partial<PlanFigure> = {}): PlanFigure => ({
  id: "f1", datasetId: "res", credit: "Resonate", statement: "37% of Boston DMA households would switch internet provider over cost.", figure: "37%", measure: "share",
  population: "Boston DMA households", geography: "Boston, MA DMA", period: "2026", ...o,
});
const plan = (figures: PlanFigure[], profile: Record<string, any> = {}, evidence: Record<string, any> = {}): any => ({
  intro: "", takeaways: [], recommendations: [], personas: [], ctvPublishers: [],
  partnerEvidence: {
    capturedAt: "2026", factCount: figures.length, figures,
    providers: [["resonate", "Resonate"], ["gwi", "GWI"], ["mediaradar", "MediaRadar"], ["census", "U.S. Census Bureau"]].map(([id, name]) => ({ id, name, description: "", logoUrl: "", color: "", kind: "licensed" })),
    datasets: [["res", "resonate", "Resonate"], ["gwi", "gwi", "GWI"], ["mr", "mediaradar", "MediaRadar"], ["cen", "census", "U.S. Census Bureau"]].map(([id, provider, providerLabel]) => ({ id, provider, providerLabel, description: "", markets: [], period: "", factCount: 1 })),
    ...evidence,
  },
  ...profile,
});
const citedIn = (text: string, figures = [fig()]) => figureUse(plan(figures, { intro: text }))!.cited.map((c) => c.figure.id);

test("a figure counts when the partner is named or the wording is clearly about it", () => {
  assert.deepEqual(citedIn("According to Resonate, 37% would switch provider."), ["f1"]);
  assert.deepEqual(citedIn("In Boston, 37% of households would switch internet provider over cost."), ["f1"]);
  assert.deepEqual(citedIn("Resonate tracked these markets. 37% would switch provider."), ["f1"]);
});

test("the same number by coincidence is not counted", () => {
  for (const text of [
    "CTV receives 37% of the budget.",
    "37% of households stream sports on weekends.",
    "Some 37% of Boston households own a dog.",
    "According to GWI, 37% would switch internet provider over cost.",
    "In Detroit, 37% would switch internet provider over cost, Resonate reports.",
    "Resonate reports that 38% would switch internet provider over cost.",
    "Resonate reports an index of 37 for switching internet provider over cost.",
    "Resonate data shows many would switch internet provider over cost.",
  ]) {
    const figures = [fig(), fig({ id: "g", datasetId: "gwi", credit: "GWI", statement: "12% of adults own a tablet.", figure: "12%", geography: "Detroit, MI DMA" })];
    assert.deepEqual(citedIn(text, figures), [], text);
  }
});

test("when two figures share a number, the one the sentence is about is cited", () => {
  const figures = [fig({ id: "dogs", statement: "37% of Boston DMA households own a dog.", }), fig()];
  assert.deepEqual(citedIn("Resonate finds 37% of Boston households would switch internet provider.", figures), ["f1"]);
});

test("a figure is recognized however it is written", () => {
  const spend = fig({ id: "s", datasetId: "mr", credit: "MediaRadar", statement: "Competitors spent $1,832,959 on AVOD.", figure: "$1,832,959", measure: "spend", geography: "", population: "" });
  for (const text of ["MediaRadar shows $1,832,959 in AVOD.", "MediaRadar shows $1.8M in AVOD.", "MediaRadar shows $1.83 million in AVOD."]) assert.deepEqual(citedIn(text, [spend]), ["s"], text);
  assert.deepEqual(citedIn("MediaRadar shows $1.9M in AVOD.", [spend]), []);
  const index = fig({ id: "i", statement: "Boston residents moving soon index at 190.", figure: "190", measure: "index" });
  for (const text of ["Resonate shows movers index at 190, moving soon.", "Resonate shows they are 1.9x as likely to be moving soon.", "Resonate shows they are 90% more likely to be moving soon."]) assert.deepEqual(citedIn(text, [index]), ["i"], text);
  assert.deepEqual(citedIn("Resonate shows 90% are moving soon.", [index]), [], "an index is not a share of people");
});

test("editing a cited figure out of the text lowers the count", () => {
  const p = plan([fig()], { intro: "According to Resonate, 37% would switch provider." });
  assert.equal(figureUse(p)!.cited.length, 1);
  assert.equal(figureUse({ ...p, intro: "According to Resonate, many would switch provider." })!.cited.length, 0);
});

test("charts credited to the partner cite the figure their label names", () => {
  const age = fig({ id: "a", datasetId: "cen", credit: "U.S. Census Bureau", statement: "Adults aged 25-34 make up 22.5% of the population.", figure: "22.5%", geography: "" });
  const chart = (o: object) => figureUse(plan([age], { demographics: { ageChartData: [{ range: "25-34", value: 22.5, isModeled: false, source: "U.S. Census Bureau, ACS 2024", ...o }] } }))!.cited;
  assert.deepEqual(chart({}).map((c) => c.places), [[{ section: "demographics", label: "Age distribution chart" }]]);
  assert.equal(chart({ range: "35-44" }).length, 0);
  assert.equal(chart({ source: "Nielsen 2025" }).length, 0);
  assert.equal(chart({ isModeled: true }).length, 0);
});

test("only what the client sees counts: hidden sections, personas and replaced text do not", () => {
  const text = "According to Resonate, 37% would switch provider.";
  assert.equal(figureUse(plan([fig()], { intro: text, hiddenSections: ["intro"] }))!.cited.length, 0);
  assert.equal(figureUse(plan([fig()], { personas: [{ name: "A", narrative: text }] }))!.cited.length, 1);
  assert.equal(figureUse(plan([fig()], { personas: [{ name: "A", narrative: text, hiddenFromShare: true }] }))!.cited.length, 0);
  const strategy = (override?: object) => ({ channelStrategy: { mediaPlan: { channels: [{ channelId: "ctv", gapAddressed: text }] }, channelOverrides: override ? { ctv: override } : {} } });
  assert.equal(figureUse(plan([fig()], strategy()))!.cited.length, 1);
  assert.equal(figureUse(plan([fig()], strategy({ hiddenPanels: ["gapAddressed"] })))!.cited.length, 0);
  assert.equal(figureUse(plan([fig()], strategy({ fieldEdits: { gapAddressed: { content: "Reworded." } } })))!.cited.length, 0);
});

test("the executive brief counts, as edited", () => {
  const brief = { version: 1, sections: [{ key: "audience", headline: "", bullets: [{ lead: "Switchers", text: "Resonate shows 37% would switch provider." }] }], plannerNotes: [] };
  assert.equal(figureUse(plan([fig()], { executiveBrief: brief }))!.cited[0].places[0].label, "Executive summary");
  assert.equal(figureUse(plan([fig()], { executiveBrief: { ...brief, edits: { audience: { content: "Many would switch." } } } }))!.cited.length, 0);
  assert.equal(figureUse(plan([fig()], { executiveBrief: { ...brief, hiddenPanels: ["audience"] } }))!.cited.length, 0);
});

test("a share link carries only the cited figures, and no pins", () => {
  const p = plan([fig(), fig({ id: "secret", statement: "61% of Boston DMA households pay over $80.", figure: "61%" })], { intro: "According to Resonate, 37% would switch provider." }, { pinned: ["secret"] });
  const shared = withoutInternalResearch(p);
  assert.doesNotMatch(JSON.stringify(shared), /61%|secret|pinned/);
  assert.deepEqual(shared.partnerEvidence.figures.map((f: PlanFigure) => f.id), ["f1"]);
  assert.equal(shared.partnerEvidence.factCount, 1);
  assert.equal(figureUse(shared)!.cited.length, figureUse(p)!.cited.length, "the client's count is the planner's");
  assert.deepEqual(figureUse(p)!.missedPins.map((f) => f.id), ["secret"]);
});

test("a plan from before figures were kept keeps its earlier wording", () => {
  const p = plan([], {}, { figures: undefined, factCount: 40 });
  assert.equal(figureUse(p), null);
  assert.deepEqual([figureCounts(p.partnerEvidence, null).total, figureCounts(p.partnerEvidence, null).label], [40, "verified data points"]);
});

// ---- pins, and what another client's research may carry ----

const fact = (i: number, o: Partial<ResearchFact> = {}): ResearchFact => ({ id: `x${i}`, statement: `${i}% of residents preferred training format number ${i}.`, figure: `${i}%`, measure: "share", population: "Residents", geography: "Albany DMA", period: "2026", location: "", fileName: "", fromSummary: false, status: "approved", ...o });
const dataset = (id: string, facts: ResearchFact[], o: Partial<ResearchDataset> = {}) => ({ id, revision: 1, title: "T", provider: "resonate", providerLabel: "", advertiserName: "", advertiserKey: "", category: "", markets: [], period: "2026", description: "Survey", archived: false, files: [], facts, ...o }) as unknown as ResearchDataset;

test("every pinned figure is given to the writer, however little room there is and however many uploads share it", () => {
  const sets = Array.from({ length: 12 }, (_, d) => dataset(`d${d}`, Array.from({ length: 40 }, (_, i) => fact(i, { id: `d${d}-${i}` }))));
  const pinned = ["d11-39", "d11-38", "d11-37", "d11-36", "d3-39"];
  const built = buildPartnerDossier(sets, { advertiserName: "Acme", pinned, maxChars: 6000 })!;
  assert.deepEqual(built.evidence.pinned, pinned);
  assert.ok(built.dossier.text.length <= 6000);
  for (const id of pinned) assert.ok(built.evidence.figures!.some((f) => f.id === id), id);
  assert.match(partnerRulesFor(built.evidence), /39% of residents preferred training format number 39\./);
});

test("no more than five pins are accepted, and one whose figure was rejected is dropped", () => {
  assert.equal(normalizePins(["a", "a", "b", "c", "d", "e", "f", 4, ""]).length, MAX_PINNED_FIGURES);
  const built = buildPartnerDossier([dataset("d", [fact(1), fact(2, { status: "rejected" })])], { advertiserName: "Acme", pinned: ["x1", "x2", "gone"] })!;
  assert.deepEqual([built.evidence.pinned, built.droppedPins], [["x1"], 2]);
  assert.doesNotMatch(partnerRulesFor({ figures: built.evidence.figures }), /asked for/);
});

test("another client is named nowhere: not in the credit, the markets, the place or the period", () => {
  const set = dataset("d", [fact(1, { statement: "Gateway Fiber's area has 1% churn.", population: "Gateway Fiber customers", geography: "Gateway Fiber footprint", period: "Gateway Fiber wave 2" })], {
    advertiserName: "Gateway Fiber, Inc.", providerLabel: "Gateway Fiber study via Resonate", markets: ["Gateway  Fiber footprint", "Albany"], description: "Survey for Gateway Fiber", period: "Gateway Fiber 2026",
  });
  const other = buildPartnerDossier([set], { advertiserName: "Acme", pinned: ["x1"] })!;
  assert.doesNotMatch(JSON.stringify(other), /gateway/i);
  assert.equal(other.evidence.datasets[0].providerLabel, "Resonate");
  assert.match(JSON.stringify(buildPartnerDossier([set], { advertiserName: "Gateway Fiber" })), /Gateway Fiber study via Resonate/);
});

test("names are removed however they are written, and the plan's own brand is kept", () => {
  assert.equal(scrubForAdvertiser("Yahoo! leads; Yahoo!'s share", "Yahoo!", "Acme"), "the brand leads; the brand share");
  assert.equal(scrubForAdvertiser("Acme, Inc. and Acme’s users", "Acme Inc.", "Zed"), "the brand and the brand users");
  assert.equal(scrubForAdvertiser("Verizon Fios leads.", "Verizon", "Verizon Fios"), "Verizon Fios leads.");
  assert.equal(scrubForAdvertiser("Acmeville grew.", "Acme", "Zed"), "Acmeville grew.");
});
