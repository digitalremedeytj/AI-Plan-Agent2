import test from "node:test";
import assert from "node:assert/strict";
import { PARTNER_PROVIDERS, toPlanFigure, type ResearchDataset, type ResearchFact } from "./partnerData";
import { PLAN_HIGHLIGHTS_SYSTEM_INSTRUCTION, clientHighlights, highlightFigures, leadVisual, meaningProblem, mergePlanHighlights, normalizePlanHighlights, planHighlightsInput, rebuildHighlights, supportProblem, supportTargets, withPlanHighlights, withoutHiddenRepeats, type PartnerHighlight } from "./planHighlights";
import { figureUse } from "./citedFigures";
import { withoutInternalResearch } from "./partnerShare";
import type { PartnerChart } from "./partnerCharts";

let n = 0;
const fact = (statement: string, figure: string, o: Partial<ResearchFact> = {}): ResearchFact => ({
  id: `f${++n}`, statement, figure, measure: "share", population: "Detroit residents; baseline: online adults", geography: "Detroit DMA", period: "2026",
  location: "", fileName: "a.pdf", fromSummary: false, status: "approved", ...o,
});
const dataset = (facts: ResearchFact[], o: Partial<ResearchDataset> = {}): ResearchDataset => ({
  id: `d${++n}`, revision: 1, title: "T", provider: "other", providerLabel: "Acme Panel", advertiserName: "", advertiserKey: "", category: "", markets: [], period: "2026", description: "",
  fileCount: 1, fileHashes: [], factCounts: { pending: 0, approved: facts.length, rejected: 0 }, extraction: { status: "done", at: "" }, createdAt: "", createdBy: "", updatedAt: "", updatedBy: "",
  archived: false, files: [], facts, ...o,
});
const ADVERTISER = "Northwind";
const plan = (datasets: ResearchDataset[], o: Record<string, any> = {}, given = datasets.flatMap((d) => d.facts.filter((f) => f.status === "approved").map((f) => toPlanFigure(f, d, ADVERTISER)))): any => ({
  personas: [{ name: "Movers" }, { name: "Private", hiddenFromShare: true }],
  channelStrategy: { mediaPlan: { channels: [{ channelId: "olv", channelName: "Online Video", allocationPercent: 30 }, { channelId: "ctv", channelName: "CTV", allocationPercent: 70 }, { channelId: "audio", channelName: "Audio", allocationPercent: 0 }] } },
  ...o,
  partnerEvidence: { capturedAt: "", providers: [], datasets: datasets.map((d) => ({ id: d.id, provider: d.provider, providerLabel: d.providerLabel, description: "", markets: [], period: "2026", factCount: 1 })), factCount: given.length, figures: given, ...o.partnerEvidence },
});

interface Pick { headline: string; meaning?: string; supports?: string; facts: ResearchFact[]; compare?: string; labels?: string[] }
/** Answers as the model would, naming a decision by its label. */
function find(p: any, datasets: ResearchDataset[], items: Pick[], context: { charts?: PartnerChart[]; absentChannels?: string[]; onReworded?: (r: string) => void } = {}): PartnerHighlight[] {
  const ask = planHighlightsInput(p, datasets, { planAdvertiser: ADVERTISER, plan: "" })!;
  const refFor = (map: Map<string, any>, is: (v: any) => boolean) => [...map].find(([, v]) => is(v))?.[0] ?? "X99";
  let id = 0;
  return normalizePlanHighlights({
    highlights: items.map((i) => ({
      headline: i.headline, meaning: i.meaning ?? "", compare: i.compare ?? "none",
      supports: i.supports ? refFor(ask.decisions, (d) => d.label === i.supports) : "",
      figures: i.facts.map((f, k) => ({ figure: refFor(ask.figures, (x) => x === f.id), label: i.labels?.[k] ?? "" })),
    })),
  }, ask, p, datasets, { planAdvertiser: ADVERTISER, newId: () => `h${++id}`, ...context });
}

const streaming = () => [
  fact("68% of Detroit residents stream TV on a television every day.", "68%"),
  fact("Detroit residents who stream TV on a television every day indexed at 140 against online adults.", "140 index", { measure: "index" }),
];
const onCtv: Pick = { headline: "Detroit residents stream TV on the big screen", meaning: "Supports leading with CTV, where this audience already watches.", supports: "CTV", facts: [] };

test("the prompt names no partner, so research from a new one is treated the same", () => {
  for (const p of PARTNER_PROVIDERS) if (p.id !== "other") assert.doesNotMatch(PLAN_HIGHLIGHTS_SYSTEM_INSTRUCTION, new RegExp(`\\b${p.name.split(" ").pop()}\\b`, "i"));
});

test("a highlight carries the partner's figure, what it means and what it supports", () => {
  const d = dataset(streaming());
  const [h] = find(plan([d]), [d], [{ ...onCtv, facts: [d.facts[0]] }].map((x) => x));
  assert.deepEqual(h.visual, { kind: "average", index: 140, shareText: "68%" });
  assert.equal(h.meaning, onCtv.meaning);
  assert.deepEqual(h.supports, { section: "channels", item: "ctv", label: "CTV" });
  assert.equal(h.credit, "Acme Panel");
  assert.equal(h.statement, d.facts[0].statement);
});

test("a plan with one usable figure still gets one complete highlight", () => {
  const d = dataset([fact("Trust in local brands was rated 4.2 out of 5 in Detroit.", "4.2 out of 5", { measure: "other" })]);
  const [h] = find(plan([d]), [d], [{ headline: "Detroit residents trust local brands", facts: d.facts }]);
  assert.deepEqual(h.visual, { kind: "number", display: "4.2 out of 5" });
});

test("only approved figures the plan was given, and that the library still states the same, are offered", () => {
  const [a, b, c, e] = ["golf", "chess", "tennis", "darts"].map((w, i) => fact(`${40 + i}% of Detroit residents play ${w}.`, `${40 + i}%`));
  const d = dataset([a, b, c, e]);
  const p = plan([d], {}, [a, b, c].map((f) => toPlanFigure(f, d, ADVERTISER)));
  const now = { ...d, facts: [a, { ...b, status: "rejected" as const }, { ...c, figure: "99%" }, e] };
  assert.deepEqual([...planHighlightsInput(p, [now], { planAdvertiser: ADVERTISER, plan: "" })!.figures.values()], [a.id]);
  assert.equal(planHighlightsInput(plan([d], {}, []), [d], { planAdvertiser: ADVERTISER, plan: "" }), null);
});

test("a figure about the client the research was made for never reaches another client's plan", () => {
  const about = fact("45% of Detroit residents know Gateway Fiber.", "45%");
  const fine = fact("51% of Detroit residents rent.", "51%", { population: "Gateway Fiber service area residents" });
  const d = dataset([about, fine], { advertiserName: "Gateway Fiber", providerLabel: "Gateway Fiber study" });
  const p = plan([d]);
  const ask = planHighlightsInput(p, [d], { planAdvertiser: ADVERTISER, plan: "" })!;
  assert.doesNotMatch(ask.input, /Gateway/);
  const found = find(p, [d], [{ headline: "Gateway Fiber's neighbors rent", meaning: "Gateway Fiber shows the appeal of local messages.", facts: [fine] }]);
  assert.equal(found.length, 1);
  assert.doesNotMatch(JSON.stringify(found), /Gateway/);
});

test("a meaning that overreaches is left out, and the finding stays", () => {
  const d = dataset(streaming());
  for (const [why, meaning] of [
    ["a budget share that will go stale", "Supports putting 70 percent of spend into CTV."],
    ["the figure again", "With 68% streaming, CTV reaches this audience."],
    ["a cause", "We chose CTV because this audience streams daily."],
    ["proof", "Shows heavy rival spend, confirming the need for CTV."],
    ["a promise", "CTV will increase sign-ups across the market."],
    ["a channel that is not in the plan", "Supports pairing CTV with Podcasts in this market."],
  ]) {
    const [h] = find(plan([d]), [d], [{ ...onCtv, meaning, facts: [d.facts[0]] }], { absentChannels: ["Podcasts"] });
    assert.equal(h.meaning, "", why);
    assert.equal(h.supports, undefined, why);
    assert.ok(h.headline, why);
  }
  assert.equal(meaningProblem("Supports reaching adults under 35 on CTV.", fact("52% of adults under 35 stream daily.", "52%")), null, "a number naming the group is fine");
});

test("a channel is said to lead only when it is the largest", () => {
  const d = dataset(streaming());
  const leadWithVideo = { ...onCtv, meaning: "Supports leading with Online Video for this audience.", supports: "Online Video", facts: [d.facts[0]] };
  assert.equal(find(plan([d]), [d], [leadWithVideo])[0].meaning, "");
  assert.equal(find(plan([d]), [d], [{ ...leadWithVideo, meaning: "Supports using Online Video to reach this audience." }])[0].supports?.item, "olv");
  assert.equal(find(plan([d]), [d], [{ ...onCtv, supports: undefined, facts: [d.facts[0]] }])[0].meaning, "", "nothing to check the claim against");
});

test("only parts of the plan the client can see are offered as decisions", () => {
  const labels = (p: any) => supportTargets(p).map((t) => t.label);
  const p = plan([dataset([])]);
  assert.deepEqual(labels(p), ["CTV", "Online Video", "Movers"]);
  assert.deepEqual(labels({ ...p, hiddenSections: ["channels"] }), ["Movers"]);
});

test("a meaning stops showing when the plan no longer bears it out, and comes back if it does again", () => {
  const d = dataset(streaming());
  const p = plan([d]);
  p.partnerEvidence.highlights = find(p, [d], [{ ...onCtv, facts: [d.facts[0]] }]);
  assert.equal(clientHighlights(p)[0].meaning, onCtv.meaning);
  const mix = (ctv: number, olv: number) => ({ ...p, channelStrategy: { mediaPlan: { channels: [{ channelId: "ctv", channelName: "CTV", allocationPercent: ctv }, { channelId: "olv", channelName: "Online Video", allocationPercent: olv }] } } });
  for (const changed of [mix(40, 60), mix(0, 100), { ...p, hiddenSections: ["channels"] }]) {
    const [h] = clientHighlights(changed);
    assert.equal(h.meaning, "");
    assert.equal(h.supports, undefined);
    assert.ok(h.headline);
    assert.ok(supportProblem(p.partnerEvidence.highlights[0], changed));
  }
  assert.equal(clientHighlights(mix(60, 40))[0].meaning, onCtv.meaning);
});

const reasons = () => ["cost", "speed", "reliability"].map((what, i) => fact(`${53 - i * 10}% of residents of the Detroit DMA listed ${what} as a factor when selecting an internet provider.`, `${53 - i * 10}%`));
const compared = (facts: ResearchFact[]): Pick => ({ headline: "Cost leads the reasons to choose a provider", facts, compare: "shares", labels: ["Cost", "Speed", "Reliability"] });

test("a comparison a chart already draws is not drawn twice", () => {
  const d = dataset(reasons());
  const drawn = find(plan([d]), [d], [compared(d.facts)])[0];
  assert.equal(drawn.visual.kind, "compare");
  assert.deepEqual(leadVisual(drawn), { kind: "number", display: "53%" });
  const chart = { ...(drawn.visual as any).chart, id: "chart" } as PartnerChart;
  const [h] = find(plan([d]), [d], [compared(d.facts)], { charts: [chart] });
  assert.deepEqual(h.visual, { kind: "share", value: 53, display: "53%" });
  assert.equal(h.chartId, "chart");
});

test("figures from two sources are never put under one credit", () => {
  const [a, b] = [dataset([fact("51% of Detroit residents rent.", "51%")]), dataset([fact("61% of Detroit residents own a car.", "61%")], { providerLabel: "Other Panel" })];
  const [h] = find(plan([a, b]), [a, b], [{ headline: "Detroit residents rent and drive", facts: [a.facts[0], b.facts[0]] }]);
  assert.deepEqual(h.factIds, [a.facts[0].id]);
});

test("rebuilding reads every value from the library, whatever the browser sent", () => {
  const d = dataset(streaming());
  const [h] = find(plan([d]), [d], [{ ...onCtv, facts: [d.facts[0]] }]);
  const tampered = { ...h, statement: "FAKE", caption: "FAKE", credit: "FAKE", visual: { kind: "number", display: "99%" }, shownIds: ["x"] };
  assert.deepEqual(rebuildHighlights([tampered], [d], { planAdvertiser: ADVERTISER }), [h]);
  const corrected = { ...d, facts: [{ ...d.facts[0], figure: "58%", statement: d.facts[0].statement.replace("68%", "58%") }, d.facts[1]] };
  assert.deepEqual(rebuildHighlights([h], [corrected], { planAdvertiser: ADVERTISER })[0].visual, { kind: "average", index: 140, shareText: "58%" });
  assert.deepEqual(rebuildHighlights([h], [{ ...d, facts: [{ ...d.facts[0], status: "rejected" }, d.facts[1]] }], { planAdvertiser: ADVERTISER }), []);
  assert.deepEqual(rebuildHighlights([h], [], { planAdvertiser: ADVERTISER }), [], "its research is no longer used");
});

test("a planner's own words are kept when highlights are found or rebuilt", () => {
  const d = dataset(["golf", "chess", "tennis"].map((w, i) => fact(`${40 + i}% of Detroit residents play ${w}.`, `${40 + i}%`)));
  const [a, b, c] = find(plan([d]), [d], d.facts.map((f) => ({ headline: "Detroit residents play a game", facts: [f] })));
  const mine = { ...a, headline: "Four in ten play golf", edited: true };
  const hidden = { ...b, hidden: true };
  assert.deepEqual(mergePlanHighlights([mine, hidden, c], [{ ...a, id: "n1" }, { ...c, id: "n2" }]).map((h) => h.id), [mine.id, hidden.id, "n2"]);
  const ticked = [{ ...b, id: "n3" }];
  assert.deepEqual(mergePlanHighlights(withoutHiddenRepeats([mine, hidden], ticked), ticked).map((h) => [h.id, Boolean(h.hidden)]), [[mine.id, false], ["n3", false]], "ticking a hidden finding shows it");
  const [kept, keptHidden] = rebuildHighlights([mine, hidden], [d], { planAdvertiser: ADVERTISER });
  assert.equal(kept.headline, mine.headline);
  assert.equal(keptHidden.hidden, true);
});

test("a hidden highlight, and any figure only it used, is absent from a share link", () => {
  const [shown, secret] = [fact("51% of Detroit residents rent.", "51%"), fact("37% of Detroit residents own a boat.", "37%")];
  const d = dataset([shown, secret]);
  const p = plan([d]);
  const found = find(p, [d], [{ headline: "Detroit residents rent", facts: [shown] }, { headline: "Detroit residents go boating", facts: [secret] }]);
  p.partnerEvidence.highlights = [{ ...found[0], edited: true, sizeUnknown: true }, { ...found[1], hidden: true }];
  const shared = withoutInternalResearch(p);
  assert.equal(shared.partnerEvidence.highlights.length, 1);
  assert.doesNotMatch(JSON.stringify(shared), /37%|boat|edited|sizeUnknown/i);
  assert.equal("highlights" in (withoutInternalResearch({ ...p, hiddenSections: ["dataPartners"] }).partnerEvidence as object), false);
  assert.equal(p.partnerEvidence.highlights.length, 2, "the saved plan is untouched");
});

test("the figures a ranking was checked against stay off a share link", () => {
  const facts = ["AVOD", "display", "mobile apps"].map((name, i) => fact(`Competitors spent $${9 - i}00,000 on ${name}.`, `$${9 - i}00,000`, { measure: "spend" }));
  const d = dataset(facts);
  const p = plan([d]);
  p.partnerEvidence.highlights = find(p, [d], [{ headline: "AVOD takes the largest share of competitor spend", facts }]);
  assert.ok(p.partnerEvidence.highlights[0].headline);
  const shared = JSON.stringify(withoutInternalResearch(p));
  assert.match(shared, /\$900,000/);
  assert.doesNotMatch(shared, /\$800,000|\$700,000/);
});

test("a visible highlight cites its figures, and one the plan was not given is added to them", () => {
  const [share, index] = streaming();
  const d = dataset([share, index]);
  const p = plan([d], {}, [toPlanFigure(index, d, ADVERTISER)]);
  const found = find(p, [d], [{ ...onCtv, facts: [index] }]);
  const withThem = { ...p, partnerEvidence: withPlanHighlights(p.partnerEvidence, found, highlightFigures(found, p.partnerEvidence, [d], ADVERTISER)) };
  assert.deepEqual(figureUse(withThem)!.cited.map((c) => c.figure.id).sort(), [share.id, index.id].sort());
  assert.equal(figureUse({ ...withThem, partnerEvidence: { ...withThem.partnerEvidence, highlights: found.map((h) => ({ ...h, hidden: true })) } })!.cited.length, 0);
});

test("a malformed answer gives no highlights", () => {
  const d = dataset(streaming());
  const p = plan([d]);
  const ask = planHighlightsInput(p, [d], { planAdvertiser: ADVERTISER, plan: "" })!;
  for (const raw of [null, {}, { highlights: "x" }, { highlights: [null, {}, { figures: [{ figure: "F99" }] }] }]) assert.deepEqual(normalizePlanHighlights(raw, ask, p, [d], { planAdvertiser: ADVERTISER, newId: () => "h" }), []);
  assert.deepEqual(rebuildHighlights([null, {}, { id: "x", factIds: "no" }], [d], { planAdvertiser: ADVERTISER }), []);
});
