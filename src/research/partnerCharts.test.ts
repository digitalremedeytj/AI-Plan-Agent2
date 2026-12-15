import test from "node:test";
import assert from "node:assert/strict";
import { chartGeometry, chartsInput, clientCharts, figureValue, normalizeCharts, refreshCharts, verifyCharts, withChartFigures, type PartnerChart } from "./partnerCharts";
import { figureUse } from "./citedFigures";
import { withoutInternalResearch } from "./partnerShare";
import { partnerSlides } from "./partnerSlides";
import { exportProfileToMarkdown } from "../utils/markdownExporter";
import type { PartnerEvidence, ResearchDataset, ResearchFact } from "./partnerData";

let n = 0;
const fact = (statement: string, figure: string, o: Partial<ResearchFact> = {}): ResearchFact => ({
  id: `f${++n}`, statement, figure, measure: "share", population: "Residents of the Detroit DMA; baseline: online adult population", geography: "Detroit DMA", period: "2026",
  location: "", fileName: "a.pdf", fromSummary: false, status: "approved", ...o,
});
const dataset = (facts: ResearchFact[], o: Partial<ResearchDataset> = {}): ResearchDataset => ({
  id: `d${++n}`, revision: 1, title: "T", provider: "resonate", providerLabel: "", advertiserName: "", advertiserKey: "", category: "", markets: [], period: "2026", description: "",
  fileCount: 1, fileHashes: [], factCounts: { pending: 0, approved: facts.length, rejected: 0 }, extraction: { status: "done", at: "" }, createdAt: "", createdBy: "", updatedAt: "", updatedBy: "",
  archived: false, files: [], facts, ...o,
});

const training = (what: string, figure: string, o: Partial<ResearchFact> = {}) => fact(`${figure} of residents of the Detroit DMA preferred ${what} for career training.`, figure, o);
const formats = () => [training("webinars", "30%"), training("white papers", "12%"), training("conferences", "37%")];
const labels = ["Webinars", "White papers", "Conferences"];
const indexes = (o: Partial<ResearchFact> = {}) => ["affordability", "curriculum", "credentials"].map((what, i) => fact(`Detroit DMA residents selecting ${what} as a factor when choosing a college indexed at ${240 - i * 10}.`, `${240 - i * 10} index`, { measure: "index", ...o }));
const indexLabels = ["Affordability", "Curriculum", "Credentials"];
const market = (place: string, figure: string, text = "were not considering switching internet providers within the next year", o: Partial<ResearchFact> = {}) =>
  fact(`${figure} of ${place} residents ${text}.`, figure, { geography: place, population: "Residents", ...o });

/** Draws one chart the way the model would ask for it. */
function draw(kind: string, facts: ResearchFact[], names: string[], o: { title?: string; datasets?: ResearchDataset[]; advertiser?: string } = {}): PartnerChart[] {
  const datasets = o.datasets ?? [dataset(facts)];
  const refs = new Map(facts.map((f, i) => [`F${i + 1}`, { fact: f, dataset: datasets.find((d) => d.facts.includes(f))! }]));
  return normalizeCharts({ charts: [{ kind, title: o.title ?? "Preferred career training", points: facts.map((_, i) => ({ figure: `F${i + 1}`, label: names[i] })) }] }, refs, { planAdvertiser: o.advertiser ?? "Acme", newId: () => "c1" });
}

test("every charted value is the approved figure's own, largest first", () => {
  const facts = formats();
  const [chart] = draw("shares", facts, labels);
  assert.deepEqual(chart.points.map((p) => [p.label, p.value, p.display]), [["Conferences", 37, "37%"], ["Webinars", 30, "30%"], ["White papers", 12, "12%"]]);
  for (const p of chart.points) assert.equal(p.value, figureValue(facts.find((f) => f.id === p.factId)!));
  assert.equal(chart.scope, "Residents, Detroit");
});

test("figures that are not a fair comparison do not share a chart", () => {
  const mixed = (change: Partial<ResearchFact>) => draw("shares", [...formats().slice(0, 2), training("conferences", "37%", change)], labels);
  assert.equal(mixed({}).length, 1);
  assert.deepEqual(mixed({ period: "2024" }), [], "another period");
  assert.deepEqual(mixed({ population: "Parents of teenagers in the Detroit DMA" }), [], "another group");
  assert.deepEqual(mixed({ geography: "Boston DMA" }), [], "another place");
  assert.deepEqual(mixed({ measure: "index", figure: "137 index" }), [], "another measure");
  assert.deepEqual(mixed({ status: "pending" }), [], "not approved");
  const facts = formats();
  assert.deepEqual(draw("shares", facts, labels, { datasets: [dataset(facts.slice(0, 2)), dataset(facts.slice(2))] }), [], "another upload");
});

test("answers to different questions are not ranked against each other", () => {
  const facts = [...formats().slice(0, 2), fact("37% of residents of the Detroit DMA rented their home.", "37%")];
  assert.deepEqual(draw("shares", facts, ["Webinars", "White papers", "Renters"]), []);
});

test("an index chart needs one baseline and is drawn from the average, not from zero", () => {
  const [chart] = draw("index", indexes(), indexLabels);
  assert.match(chart.scope, /compared with the online adult population/);
  assert.equal(chartGeometry(chart).average, 0, "all above average: the line is at the left");
  const facts = [...indexes().slice(0, 2), ...indexes({ population: "Residents of the Detroit DMA; baseline: all US adults" }).slice(2)];
  assert.deepEqual(draw("index", facts, indexLabels), []);
  const below = chartGeometry({ ...chart, points: [{ ...chart.points[0], value: 150 }, { ...chart.points[1], value: 50 }] });
  assert.equal(below.average, 50);
  assert.deepEqual(below.bars, [{ left: 50, width: 50, below: false }, { left: 0, width: 50, below: true }]);
});

test("a market chart compares the same measure, and never a market against a total", () => {
  const same = [market("Albany DMA", "67%"), market("Detroit DMA", "49%"), market("Boston DMA", "59%")];
  const [chart] = draw("markets", same, ["", "", ""], { title: "Not considering switching providers" });
  assert.deepEqual(chart.points.map((p) => `${p.label} ${p.display}`), ["Albany 67%", "Boston 59%", "Detroit 49%"]);
  assert.deepEqual(draw("markets", [...same.slice(0, 2), market("Boston DMA", "59%", "were locked into their current internet provider for the next year")], ["", "", ""]), []);
  assert.deepEqual(draw("markets", [...same.slice(0, 2), market("United States", "59%")], ["", "", ""]), []);
});

test("a title or label may not say the opposite of its figures", () => {
  const same = [market("Albany DMA", "67%"), market("Detroit DMA", "49%"), market("Boston DMA", "59%")];
  assert.equal(draw("markets", same, ["", "", ""], { title: "Considering switching providers" })[0].title, "Market by market");
  const facts = [...formats().slice(0, 2), fact("37% of residents of the Detroit DMA did not prefer conferences for career training.", "37%")];
  assert.deepEqual(draw("shares", facts, labels), []);
});

test("a label that belongs to another figure is refused, and so is a number in the title", () => {
  assert.deepEqual(draw("shares", formats(), ["White papers", "Webinars", "Conferences"]), []);
  assert.equal(draw("shares", formats(), labels, { title: "80% want training" })[0].title, "What matters to them");
});

test("a range, a negative or an impossible share is not drawn as one bar", () => {
  for (const figure of ["10-20%", "-5%", "140%", "many"]) assert.equal(figureValue({ figure, measure: "share" }), null, figure);
  assert.equal(figureValue({ figure: "15,798.3 million U.S. dollars", measure: "other" }), 15_798_300_000);
});

test("another client named in a figure never reaches a chart", () => {
  const facts = [...formats().slice(0, 2), fact("37% of residents of the Detroit DMA preferred Globex conferences for career training.", "37%")];
  assert.deepEqual(draw("shares", facts, labels, { datasets: [dataset(facts, { advertiserName: "Globex" })] }), []);
});

test("a chart sent back is rebuilt from the library, so a made-up value or a rejected figure is lost", () => {
  const d = dataset(formats());
  const [chart] = draw("shares", d.facts, labels, { datasets: [d] });
  const forged = { ...chart, points: chart.points.map((p) => ({ ...p, value: 99, display: "99%" })) };
  assert.deepEqual(verifyCharts([forged], [d], "Acme")[0].points, chart.points);
  const rejected = { ...d, facts: d.facts.map((f, i) => (i ? f : { ...f, status: "rejected" as const })) };
  assert.deepEqual(verifyCharts([chart], [rejected], "Acme"), []);
  assert.equal(chartsInput([rejected], { planAdvertiser: "Acme", campaign: "x" }), null, "nor is it offered for a new plan");
});

test("updating research keeps the planner's title but follows the library's values", () => {
  const d = dataset([...formats(), training("podcasts", "20%")]);
  const [chart] = draw("shares", d.facts, [...labels, "Podcasts"], { datasets: [d] });
  const mine = { ...chart, title: "How they learn", hidden: true };
  const changed = { ...d, facts: d.facts.map((f, i) => (i === 0 ? { ...f, status: "rejected" as const } : i === 1 ? { ...f, figure: "40%" } : f)) };
  const [next] = refreshCharts([mine], [changed]);
  assert.equal(next.title, "How they learn");
  assert.equal(next.hidden, true);
  assert.deepEqual(next.points.map((p) => p.display), ["40%", "37%", "20%"]);
  assert.deepEqual(refreshCharts([mine], []), [], "research no longer used");
});

test("two charts of the same figures count once", () => {
  const d = dataset(formats());
  const ask = { kind: "shares", title: "Training", points: labels.map((label, i) => ({ figure: `F${i + 1}`, label })) };
  const refs = new Map(d.facts.map((f, i) => [`F${i + 1}`, { fact: f, dataset: d }]));
  assert.equal(normalizeCharts({ charts: [ask, ask] }, refs, { planAdvertiser: "Acme", newId: () => "c" }).length, 1);
  assert.deepEqual(normalizeCharts({ charts: "none" }, refs, { planAdvertiser: "Acme", newId: () => "c" }), []);
});

function planWith(chart: Partial<PartnerChart>, hiddenSections: string[] = []): any {
  const d = dataset(formats());
  const charts = draw("shares", d.facts, labels, { datasets: [d] }).map((c) => ({ ...c, ...chart }));
  const evidence: PartnerEvidence = {
    capturedAt: "2026", factCount: 0, figures: [], providers: [{ id: "resonate", name: "Resonate", description: "", logoUrl: "", color: "#000", kind: "licensed" }],
    datasets: [{ id: d.id, provider: "resonate", providerLabel: "Resonate", description: "", markets: [], period: "2026", factCount: 0 }],
  };
  // Every other section is hidden, so the export needs only these.
  const others = ["intro", "personas", "segments", "domainAffinity", "deviceShare", "demographics", "temporal", "channels", "executiveSummary", "sources"];
  return { intro: "", personas: [], takeaways: [], recommendations: [], sources: [], hiddenSections: [...others, ...hiddenSections], partnerEvidence: withChartFigures(evidence, charts, [d], "Acme") };
}

test("a chart shows on the share link, slides and Markdown, and its figures count as cited", () => {
  const profile = planWith({});
  assert.equal(clientCharts(profile).length, 1);
  assert.equal(figureUse(profile)!.cited.length, 3);
  assert.match(JSON.stringify(withoutInternalResearch(profile)), /Preferred career training/);
  assert.ok(partnerSlides(profile.partnerEvidence, { dataPartners: false, competitive: false, charts: false }).some((s) => s.kind === "chart-0"));
  assert.match(exportProfileToMarkdown(profile, false, false), /Preferred career training[\s\S]*\| Conferences \| 37% \|/);
});

test("hiding one chart or the whole section removes it, and its figures, everywhere", () => {
  for (const profile of [planWith({ hidden: true }), planWith({}, ["partnerCharts"])]) {
    const section = profile.hiddenSections.includes("partnerCharts");
    const shared = JSON.stringify(withoutInternalResearch(profile));
    assert.doesNotMatch(shared, /Preferred career training|37%/);
    assert.ok(!partnerSlides(profile.partnerEvidence, { dataPartners: false, competitive: false, charts: section }).some((s) => s.kind.startsWith("chart-")));
    assert.doesNotMatch(exportProfileToMarkdown(profile, false, false), /Preferred career training/);
    assert.equal(figureUse(profile)!.cited.length, 0);
  }
});
