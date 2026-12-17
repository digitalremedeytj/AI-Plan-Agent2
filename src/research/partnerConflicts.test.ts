import test from "node:test";
import assert from "node:assert/strict";
import { PARTNER_PROVIDERS, toPlanFigure, type ResearchDataset, type ResearchFact } from "./partnerData";
import { startingChoice, chartPoints, conflictNote, withPartnerFigures, type PartnerConflict } from "./partnerConflicts";
import { applyConflictTexts, chooseCharts, conflictTextAsk, CONFLICT_TEXT_INSTRUCTION, findNumberConflicts, labelsCovered, mergeNumberConflicts, mergeStoryConflicts, normalizeConflictText, normalizeStoryConflicts, readChoices, rebuildStoryConflicts, recordChoices, textsToCheck, STORY_CONFLICT_INSTRUCTION, textPaths, unreviewedConflicts } from "./partnerConflictFind";
import { basedOn, planCallouts } from "./citedFigures";
import { clientHighlights } from "./planHighlights";
import { planHighlightsInput } from "./planHighlights";
import { proofInput, rebuildProof } from "./partnerProof";
import { withoutInternalResearch } from "./partnerShare";
import { MATCH_SYSTEM_INSTRUCTION, matchInput, normalizeMatch } from "./partnerMatchAsk";
import { validatePlanningSettings, clonePlanningSettings, DEFAULT_PLANNING_SETTINGS } from "../planning/settings";

let n = 0;
const fact = (statement: string, figure: string, o: Partial<ResearchFact> = {}): ResearchFact => ({
  id: `f${++n}`, statement, figure, measure: "share", population: "Fiber intenders", geography: "United States", period: "2026",
  location: "", fileName: "a.pdf", fromSummary: false, status: "approved", ...o,
});
const dataset = (facts: ResearchFact[], o: Partial<ResearchDataset> = {}): ResearchDataset => ({
  id: `d${++n}`, revision: 1, title: "T", provider: "other", providerLabel: "Acme Panel", advertiserName: "", advertiserKey: "", category: "", markets: [], period: "2026", description: "",
  fileCount: 1, fileHashes: [], factCounts: { pending: 0, approved: facts.length, rejected: 0 }, extraction: { status: "done", at: "" }, createdAt: "", createdBy: "", updatedAt: "", updatedBy: "",
  archived: false, files: [], facts, ...o,
});
const INCOME = [["<$25k", 8], ["$25k-$50k", 10], ["$50k-$75k", 22], ["$75k-$100k", 20], ["$100k-$150k", 25], ["$150k+", 15]] as const;
const income = (modeled = true) => INCOME.map(([bracket, value]) => ({ bracket, value, isModeled: modeled, source: modeled ? "ScoutAI estimate" : "Pew 2025" }));
const about = { planAdvertiser: "Northwind" };
const plan = (datasets: ResearchDataset[], o: Record<string, any> = {}): any => ({
  intro: "Northwind sells home internet.",
  takeaways: ["18% of this audience earns under $50k, so price matters.", "Switchers are ready to leave cable."],
  personas: [{ name: "Broadband Switcher", narrative: "They plan to switch provider this year.", reach: "CTV introduces the offer.", buy: "Compares plans" }],
  demographics: { overview: "Only 18% earn under $50k, so this is a comfortable audience.", incomeChartData: income() },
  deviceTypeIndex: { overview: "Streaming leads.", chartSource: "ScoutAI estimate", chartData: [{ device: "CTV", value: 60, isModeled: true, source: "ScoutAI estimate" }, { device: "Mobile", value: 40, isModeled: true, source: "ScoutAI estimate" }] },
  channelStrategy: { mediaPlan: { channels: [{ channelId: "ctv", channelName: "CTV", allocationPercent: 100, gapAddressed: "Reaches switchers." }] } },
  ...o,
  partnerEvidence: { capturedAt: "", providers: [], datasets: datasets.map((d) => ({ id: d.id, provider: d.provider, providerLabel: d.providerLabel, description: "", markets: [], period: "2026", factCount: 1 })), factCount: 1, figures: datasets.flatMap((d) => d.facts.map((f) => toPlanFigure(f, d, "Northwind"))), ...o.partnerEvidence },
});
const matched = (...items: Array<[ResearchFact, string[], string?]>) => ({ matches: items.map(([f, labels, id = "income"]) => ({ factIds: [f.id], uses: [{ section: "demographics" as const, how: "value" as const }], why: "", chart: { id, labels } })) });
const low = (value = "31%", o: Partial<ResearchFact> = {}) => fact(`${value} of fiber intenders live in households earning under $50,000.`, value, o);
const LOW = ["<$25k", "$25k-$50k"];
const found = (p: any, d: ResearchDataset, match: any, geo: any = null) => findNumberConflicts(p, [d], match, geo, about);
/** A plan whose income chart disagrees with the partner, with that conflict on it. */
function disagreeing() {
  const f = low();
  const d = dataset([f]);
  const p = plan([d]);
  p.partnerEvidence.conflicts = found(p, d, matched([f, LOW]));
  return { f, d, p };
}
const decide = (p: any, d: ResearchDataset, choice: Record<string, string>, texts: any[] = []) => {
  const next = structuredClone(p);
  const { picks, restore, blocked } = chooseCharts(next, readChoices(next, choice));
  assert.equal(blocked, null);
  const { applied } = applyConflictTexts(next, [...restore, ...texts]);
  recordChoices(next, picks, applied, (pick) => textPaths(next, pick.place), [d], about, "Pat", "2026-12-17");
  return next;
};
const values = (p: any) => chartPoints(p, "income").map((x) => x.value);
const total = (p: any) => Math.round(values(p).reduce((a, b) => a + b, 0) * 10) / 10;

// ---- What is and is not a conflict ----

test("a partner figure for the same people, place and brackets that is well off the chart is a conflict", () => {
  const { p } = disagreeing();
  const [c] = p.partnerEvidence.conflicts as PartnerConflict[];
  assert.equal(c.kind, "number");
  assert.equal(c.choice, null);
  assert.deepEqual(c.chart!.figures.map((f) => [f.labels, f.value]), [[LOW, 31]]);
});

test("a city's households are not the plan's audience, so a different answer is not a conflict", () => {
  const detroit = fact("47% of Detroit households earn under $50,000.", "47%", { geography: "Detroit (DMA)", population: "All households" });
  const d = dataset([detroit]);
  assert.equal(found(plan([d]), d, matched([detroit, LOW])).length, 0, "the place differs");
  // And the matching step does not let it near the chart in the first place.
  const ask = matchInput([d], { ...about, campaign: "" })!;
  const answer = (people: string) => normalizeMatch({ matches: [{ finding: "R1", why: "x", sections: [{ section: "demographics", how: "value" }], chart: { id: "income", labels: LOW, people } }], unused: [] }, ask, [d], "Northwind")!;
  assert.equal(answer("wider group").matches[0].chart, undefined);
  assert.deepEqual(answer("this audience").matches[0].chart, { id: "income", labels: LOW });
});

test("a small difference is two good surveys, not a conflict", () => {
  const f = low("21%");
  const d = dataset([f]);
  assert.equal(found(plan([d]), d, matched([f, LOW])).length, 0);
});

test("a plan for one market is compared with figures from that market only", () => {
  const geo = { scope: "dma", entries: [{ id: "505", name: "Detroit, MI", states: ["MI"] }], unresolved: [], inputMethod: "select" };
  const [here, nation] = [low("31%", { geography: "Detroit (DMA)" }), low("33%")];
  const d = dataset([here, nation]);
  assert.deepEqual(found(plan([d]), d, matched([nation, LOW]), geo).length, 0);
  assert.deepEqual(found(plan([d]), d, matched([here, LOW]), geo).length, 1);
  assert.equal(found(plan([d]), d, matched([here, LOW]), { ...geo, entries: [...geo.entries, { id: "506", name: "Boston, MA", states: ["MA"] }] }).length, 0, "one of several markets");
});

test("an index, or what competitors spend, is never compared with a chart of shares", () => {
  for (const measure of ["index", "spend"] as const) {
    const f = low("31", { measure });
    const d = dataset([f]);
    assert.equal(found(plan([d]), d, matched([f, LOW])).length, 0);
  }
});

test("the brackets must be in the partner's own sentence, whatever the model says", () => {
  const ages = ["18-24", "25-34", "35-44", "45-54", "55-64", "65+"].map((range) => ({ range }));
  const ask = (labels: string[], s: string) => labelsCovered("age", ages, labels, s);
  assert.deepEqual(ask(["18-24", "25-34"], "45% are aged 18 to 34."), ["18-24", "25-34"]);
  assert.deepEqual(ask(["18-24", "25-34"], "45% are under 35."), ["18-24", "25-34"]);
  for (const wrong of [["18-24"], ["25-34"], ["Young adults"]]) assert.deepEqual(ask(wrong, "45% are aged 18 to 34."), ["18-24", "25-34"]);
  assert.deepEqual(ask(["55-64", "65+"], "45% are 55 or older."), ["55-64", "65+"]);
  assert.deepEqual(ask(["18-24", "25-34"], "45% are 35 or older."), ["35-44", "45-54", "55-64", "65+"]);
  assert.equal(ask(["18-24"], "45% are aged 18 to 29."), null, "the chart has no such bracket");
  assert.equal(ask(["Young adults"], "45% are 18 to 24, against 20% who are 25 to 34."), null, "which of the two is not known");
  // Named before the chart existed, and this chart splits income differently.
  assert.deepEqual(labelsCovered("income", [{ bracket: "<$50k" }, { bracket: "$50k-$74,999" }, { bracket: "$75k+" }], ["<$25k", "$25k-$50k"], "31% live in households earning under $50,000."), ["<$50k"]);
  assert.deepEqual(labelsCovered("income", income(), ["x"], "22% earn $50,000 to $74,999."), ["$50k-$75k"]);
  assert.deepEqual(labelsCovered("income", income(), ["$50k-$75k"], "22% earn $50,000 to $74,999."), ["$50k-$75k"]);
  assert.deepEqual(labelsCovered("income", income(), ["$150k+"], "22% earn $100,000 or more."), ["$100k-$150k", "$150k+"]);
  assert.deepEqual(labelsCovered("gender", [{ gender: "Male" }, { gender: "Female" }], ["Female"], "61% are women."), ["Female"]);
  assert.equal(labelsCovered("gender", [{ gender: "Male" }, { gender: "Female" }], ["Male"], "61% are women."), null);
  assert.deepEqual(labelsCovered("device", [{ device: "CTV" }, { device: "Mobile" }], ["Smart TV"], "61% of viewing is on a connected TV."), ["CTV"]);
});

test("without a match nothing is compared, so word matching never opens the window", () => {
  const { p, d } = disagreeing();
  assert.deepEqual(findNumberConflicts({ ...p, partnerEvidence: {} }, [d], null, null, about), []);
});

// ---- The chart ----

test("using the partner's figure keeps the chart at 100 and scales only our estimates", () => {
  const { p, d } = disagreeing();
  const after = decide(p, d, { "chart-income": "partner" });
  assert.equal(total(after), 100);
  assert.equal(Math.round((values(after)[0] + values(after)[1]) * 10) / 10, 31);
  assert.ok(chartPoints(after, "income").every((x) => x.isModeled), "two brackets share one figure, so both are still estimates");
});

test("a published chart keeps its figures until a planner chooses the partner's, and can have them back", () => {
  const f = low();
  const d = dataset([f]);
  const p = plan([d], { demographics: { overview: "x", incomeChartData: income(false) } });
  p.partnerEvidence.conflicts = found(p, d, matched([f, LOW]));
  const { chart } = p.partnerEvidence.conflicts[0];
  assert.equal(chart.published, true);
  assert.equal(startingChoice(chart, "partner"), "context");
  assert.equal(startingChoice(chart, "leave_out"), "leave_out");
  const used = decide(p, d, { "chart-income": "partner" });
  assert.equal(total(used), 100);
  // A value moved to fit is no longer what the source published.
  assert.ok(chartPoints(used, "income").every((x) => x.isModeled === true && !/Pew/.test(x.source)));
  assert.deepEqual(chartPoints(decide(used, d, { "chart-income": "context" }), "income"), income(false));
});

test("our own estimates start with the choice in Settings", () => {
  const { p } = disagreeing();
  assert.equal(startingChoice(p.partnerEvidence.conflicts[0].chart, "partner"), "partner");
});

test("when the partner reports every bracket the whole chart is theirs, even over published values", () => {
  const points = [{ gender: "Male", value: 50, source: "Pew" }, { gender: "Female", value: 50, source: "Pew" }];
  const next = withPartnerFigures("gender", points, [{ factId: "a", labels: ["Male"], value: 38.6 }, { factId: "b", labels: ["Female"], value: 61.3 }], "Acme Panel")!;
  assert.deepEqual(next.map((x) => [x.value, x.isModeled, x.source]), [[38.6, false, "Acme Panel"], [61.3, false, "Acme Panel"]]);
  assert.equal(withPartnerFigures("gender", points, [{ factId: "a", labels: ["Male"], value: 70 }, { factId: "b", labels: ["Female"], value: 61 }], "Acme Panel"), null);
});

test("switching back restores the chart exactly, and leaves one someone has edited since alone", () => {
  const { p, d } = disagreeing();
  const used = decide(p, d, { "chart-income": "partner" });
  assert.deepEqual(chartPoints(decide(used, d, { "chart-income": "leave_out" }), "income"), income());
  const edited = structuredClone(used);
  edited.demographics.incomeChartData[5].value = 99;
  assert.equal(values(decide(edited, d, { "chart-income": "leave_out" }))[5], 99);
});

test("undoing one choice does not bring back words that are wrong for another that shares its text", () => {
  const { p, d, f } = disagreeing();
  const older = fact("61% of fiber intenders are women.", "61%");
  d.facts.push(older);
  p.partnerEvidence.figures.push(toPlanFigure(older, d, "Northwind"));
  p.demographics.genderChartData = [{ gender: "Male", value: 50, isModeled: true }, { gender: "Female", value: 50, isModeled: true }];
  p.partnerEvidence.conflicts = found(p, d, matched([f, LOW], [older, ["Female"], "gender"]));
  assert.equal(p.partnerEvidence.conflicts.length, 2);
  const text = { path: "demographics.overview", before: p.demographics.overview, after: "31% earn under $50k and 61% are women." };
  const both = decide(p, d, { "chart-income": "partner", "chart-gender": "partner" }, [text]);
  const undo = (choices: Record<string, string>) => chooseCharts(structuredClone(both), readChoices(both, choices));
  assert.equal(undo({ "chart-income": "leave_out" }).restore.length, 0);
  assert.equal(undo({ "chart-income": "leave_out" }).write.length, 1);
  assert.deepEqual(undo({ "chart-income": "leave_out", "chart-gender": "leave_out" }).restore.map((r) => r.after), [text.before]);
});

test("a chart using the partner's figure credits them, until it is edited away", () => {
  const { p, d } = disagreeing();
  const used = decide(p, d, { "chart-income": "partner" });
  assert.equal(basedOn(used).get("demographics/overview")?.figures.length, 1);
  used.demographics.incomeChartData[0].value = 2;
  assert.equal(basedOn(used).get("demographics/overview"), undefined);
});

// ---- What a client gets ----

test("no share response shows a trace of a conflict, before review or after any choice", () => {
  const { p, d, f } = disagreeing();
  const story: PartnerConflict = { id: "s", kind: "story", factIds: [f.id], target: proofInput(p).places.get("P2")!.target, credit: "Acme Panel", statement: "x", caption: "", note: "ARGUES", choice: null };
  p.partnerEvidence.conflicts.push(story);
  for (const after of [p, ...["partner", "context", "leave_out"].map((c) => decide(p, d, { "chart-income": c, s: "keep" }))]) {
    const sent = JSON.stringify(withoutInternalResearch(after));
    assert.doesNotMatch(sent, /conflict|ARGUES|before|reviewed|leave_out|Pat/i);
  }
});

test("an unreviewed figure is not shown beside its chart, and after review only as chosen", () => {
  const { p, d, f } = disagreeing();
  const target = proofInput(p).places.get([...proofInput(p).places].find(([, x]) => x.key === "demographics/overview")![0])!.target;
  p.partnerEvidence.proof = rebuildProof([{ id: "p1", level: "context", target, sentence: "", factIds: [f.id] }], [d], about);
  assert.equal(p.partnerEvidence.proof.length, 1);
  const beside = (x: any) => planCallouts(x, "client").get("demographics/overview")?.proofs.map((y) => y.proof.figures[0].statement) ?? [];
  assert.deepEqual(beside(p), []);
  const context = decide(p, d, { "chart-income": "context" });
  assert.ok(beside(context).length >= 1);
  assert.deepEqual(values(context), values(p));
  assert.deepEqual(beside(decide(context, d, { "chart-income": "leave_out" })), []);
});

test("context a planner chose is shown even where the section already cites the partner", () => {
  const { p, d } = disagreeing();
  p.partnerEvidence.figures.push({ ...p.partnerEvidence.figures[0], id: "other", statement: "62% of fiber intenders are parents.", figure: "62%" });
  p.demographics.overview = "62% of fiber intenders are parents (Acme Panel).";
  const here = (x: any) => planCallouts(x, "client").get("demographics/overview")!;
  const chosen = decide(p, d, { "chart-income": "context" });
  assert.equal(here(chosen).based.length, 1);
  assert.equal(here(chosen).proofs.length, 1);
  // The share page works this out again from what it was sent.
  assert.equal(here(withoutInternalResearch(chosen)).proofs.length, 1);
});

test("a figure that argues against the plan is no highlight until the text accounts for it", () => {
  const f = fact("67% of fiber intenders do not plan to switch provider.", "67%");
  const d = dataset([f]);
  const p = plan([d]);
  p.partnerEvidence.highlights = [{ id: "h", headline: "", meaning: "", statement: f.statement, caption: "", shownIds: [f.id], factIds: [f.id], visual: { kind: "number", display: "67%" } }];
  p.partnerEvidence.conflicts = rebuildStoryConflicts([{ kind: "story", target: { section: "personas", item: "broadband switcher" }, factIds: [f.id], note: "Most do not plan to switch." }], p, [d], about);
  const id = p.partnerEvidence.conflicts[0].id;
  assert.equal(clientHighlights(p).length, 0);
  assert.equal(clientHighlights(decide(p, d, { [id]: "keep" })).length, 0);
  const text = { path: "personas[0].narrative", before: p.personas[0].narrative, after: "Most are not looking to switch, so they need a reason first." };
  const adjusted = decide(p, d, { [id]: "adjust" }, [text]);
  assert.equal(clientHighlights(adjusted).length, 1);
  assert.equal(unreviewedConflicts(adjusted), 0);
  // And taking it back puts the words back.
  assert.equal(decide(adjusted, d, { [id]: "keep" }).personas[0].narrative, p.personas[0].narrative);
});

// ---- The story ----

test("a story conflict needs words that could be changed, and at most three are kept", () => {
  const facts = Array.from({ length: 5 }, (_, i) => fact(`6${i}% of fiber intenders do not plan to switch for reason ${i}.`, `6${i}%`));
  const d = dataset(facts);
  const p = plan([d], { geoTargeting: { scope: "dma", entries: [{ id: "505", name: "Detroit, MI", states: ["MI"] }], unresolved: [], inputMethod: "select" } });
  const ask = planHighlightsInput(p, [d], { planAdvertiser: "Northwind", plan: "", places: proofInput(p) })!;
  const ref = (key: string) => [...ask.places].find(([, x]) => x.key === key)![0];
  const get = (items: any[]) => normalizeStoryConflicts({ conflicts: items }, ask, p, [d], about);
  assert.equal(get([{ place: ref("geo/505"), figure: "F1", note: "x" }, { place: ref("demographics/overview"), figure: "F1", note: "x" }]).length, 0);
  assert.equal(get(["intro/intro", "personas/broadband switcher", "insights/takeaway/0", "insights/takeaway/1"].map((k, i) => ({ place: ref(k), figure: `F${i + 1}`, note: "It argues against it." }))).length, 3);
});

test("finding them again keeps what someone decided, and does not ask twice", () => {
  const base = { kind: "story", factIds: ["a"], target: { section: "intro", item: "intro", label: "" }, credit: "", statement: "", caption: "", note: "" } as any;
  const decided = { ...base, id: "1", choice: "keep", reviewedAt: "x" };
  assert.deepEqual(mergeStoryConflicts([decided, { ...base, id: "2", factIds: ["b"], choice: null }], [{ ...base, id: "3", choice: null }, { ...base, id: "4", factIds: ["c"], choice: null }]).map((c) => c.id), ["1", "4"]);
});

test("updating the research keeps a decision while its figures are the same", () => {
  const { p, d, f } = disagreeing();
  const kept = decide(p, d, { "chart-income": "leave_out" }).partnerEvidence.conflicts;
  const again = found(p, d, matched([f, LOW]));
  assert.equal(mergeNumberConflicts(kept, again, [d])[0].choice, "leave_out");
  const changed = dataset([{ ...f, figure: "40%", statement: f.statement.replace("31%", "40%") }], { id: d.id });
  assert.equal(mergeNumberConflicts(kept, found(p, changed, matched([f, LOW])), [changed])[0].choice, null);
});

// ---- The text ----

test("the text that states an old value is rewritten with the section, and nothing else is offered", () => {
  const { p, d } = disagreeing();
  const after = structuredClone(p);
  const { write } = chooseCharts(after, readChoices(after, { "chart-income": "partner" }));
  const ask = conflictTextAsk(p, after, write)!;
  assert.deepEqual([...ask.fields.keys()], ["demographics.overview", "takeaways[0]"]);
  assert.match(ask.input, /Credit Acme Panel/);
  const dropped: string[] = [];
  const texts = (value: string, path = "demographics.overview") => normalizeConflictText({ fields: [{ path, value }] }, ask, after, (r) => dropped.push(r));
  assert.equal(texts("31% earn under $50k (Acme Panel), so price matters.").length, 1);
  assert.equal(texts("31% live in households earning under $50,000 (Acme Panel).").length, 1, "the partner's own way of writing the bracket");
  assert.equal(texts("31% earn under $50k, which differs from our earlier estimate.").length, 0);
  assert.equal(texts("44% earn under $50k.").length, 0);
  assert.equal(texts("x", "intro").length, 0);
  assert.equal(dropped.length, 2);
  void d;
});

test("text that still gives the old figure is shown to the planner, never saved without a word", () => {
  const { p } = disagreeing();
  const after = structuredClone(p);
  const { write } = chooseCharts(after, readChoices(after, { "chart-income": "partner" }));
  const ask = conflictTextAsk(p, after, write)!;
  assert.deepEqual(textsToCheck(after, ask).map((c) => [c.path, c.figures]), [["demographics.overview", ["18%"]], ["takeaways[0]", ["18%"]]]);
  after.demographics.overview = "31% earn under $50k.";
  assert.deepEqual(textsToCheck(after, ask).map((c) => c.path), ["takeaways[0]"]);
});

test("switching between the two ways of keeping ours rewrites nothing", () => {
  const { p, d } = disagreeing();
  const kept = decide(p, d, { "chart-income": "context" });
  assert.deepEqual(chooseCharts(structuredClone(kept), readChoices(kept, { "chart-income": "leave_out" })).write, []);
});

test("accepting what is already in the plan rewrites nothing", () => {
  const { p, d } = disagreeing();
  const used = decide(p, d, { "chart-income": "partner" });
  used.partnerEvidence.conflicts[0].reviewedAt = undefined;
  assert.deepEqual(chooseCharts(structuredClone(used), readChoices(used, { "chart-income": "partner" })).write, []);
});

test("text edited since it was shown is left alone, and text that admits a conflict is refused", () => {
  const p = plan([]);
  const r = applyConflictTexts(p, [{ path: "intro", before: "something else", after: "New." }, { path: "takeaways[1]", before: p.takeaways[1], after: "This contradicts our estimate." }, { path: "channelStrategy.mediaPlan.channels[0].allocationPercent", before: 100, after: "50" }]);
  assert.equal(r.applied.length, 0);
  assert.deepEqual(r.refused, ["takeaways[1]"]);
});

test("a writer told to keep our chart is told which figures not to state", () => {
  const { p, d } = disagreeing();
  assert.match(conflictNote(decide(p, d, { "chart-income": "leave_out" }).partnerEvidence.conflicts), /31% of fiber intenders/);
  assert.equal(conflictNote(decide(p, d, { "chart-income": "partner" }).partnerEvidence.conflicts), "");
});

// ---- Rules and settings ----

test("no conflict rule names a partner", () => {
  for (const p of PARTNER_PROVIDERS) if (p.id !== "other") assert.doesNotMatch(STORY_CONFLICT_INSTRUCTION + CONFLICT_TEXT_INSTRUCTION + MATCH_SYSTEM_INSTRUCTION, new RegExp(`\\b${p.name.split(" ").pop()}\\b`, "i"));
});

test("settings saved before this existed use the partner's figure, and an unknown choice is refused", () => {
  const { partnerConflictChoice: _new, ...old } = clonePlanningSettings(DEFAULT_PLANNING_SETTINGS);
  assert.equal(validatePlanningSettings(old).settings?.partnerConflictChoice, "partner");
  assert.equal(validatePlanningSettings({ ...old, partnerConflictChoice: "ask" }).valid, false);
  assert.equal(validatePlanningSettings({ ...old, partnerConflictChoice: "context" }).settings?.partnerConflictChoice, "context");
});
