import test from "node:test";
import assert from "node:assert/strict";
import { PARTNER_PROVIDERS, toPlanFigure, type ResearchDataset, type ResearchFact } from "./partnerData";
import { highlightFigures, planHighlightsInput, supportProblem, withPlanHighlights } from "./planHighlights";
import { PROOF_INSTRUCTION, clientProof, keepProof, measuredIn, mergeProof, namesPublisher, normalizeProof, placeProof, proofInput, proofPlaces, rebuildProof, withoutHiddenProof, type PartnerProof } from "./partnerProof";
import { figureUse } from "./citedFigures";
import { withoutInternalResearch } from "./partnerShare";
import { applyOps } from "../assistant/operations";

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
const persona = (name: string, o: Record<string, any> = {}) => ({ name, age: "25-34", gender: "All", income: "$60k", watch: "Streams TV nightly", browse: "Reddit", buy: "Compares prices", narrative: "Moves often.", ...o });
const plan = (datasets: ResearchDataset[], o: Record<string, any> = {}): any => {
  const figures = datasets.flatMap((d) => d.facts.filter((f) => f.status === "approved").map((f) => toPlanFigure(f, d, ADVERTISER)));
  return {
    intro: "Northwind sells home internet to movers.",
    takeaways: ["Price decides which internet provider movers choose.", "Movers want service on day one."],
    recommendations: [{ title: "Lead with price", action: "Put the monthly price first in every ad.", why: "Movers compare offers.", channels: "CTV" }],
    personas: [persona("Movers"), persona("Private", { hiddenFromShare: true })],
    segmentRecommendations: [{ id: "s1", name: "New Movers", dimension: "Demographics", justification: "", personaIndices: [0], source: "ScoutAI" }],
    ctvPublishers: [{ publisher: "FOX", category: "", why: "Broad reach." }],
    geoTargeting: { scope: "dma", entries: [{ id: "505", name: "Detroit, MI", states: ["MI"] }], unresolved: [], inputMethod: "select" },
    channelStrategy: { mediaPlan: { channels: [{ channelId: "ctv", channelName: "CTV", allocationPercent: 70 }, { channelId: "olv", channelName: "Online Video", allocationPercent: 30 }] } },
    ...o,
    partnerEvidence: { capturedAt: "", providers: [], datasets: datasets.map((d) => ({ id: d.id, provider: d.provider, providerLabel: d.providerLabel, description: "", markets: [], period: "2026", factCount: 1 })), factCount: figures.length, figures, ...o.partnerEvidence },
  };
};

interface Pick { place: string; sentence?: string; facts: ResearchFact[]; fit?: string }
/** Answers as the model would, naming a place by its key. */
function find(p: any, datasets: ResearchDataset[], items: Pick[], dropped: string[] = []): PartnerProof[] {
  const ask = planHighlightsInput(p, datasets, { planAdvertiser: ADVERTISER, plan: "", places: proofInput(p) })!;
  const ref = (map: Map<string, any>, is: (v: any) => boolean) => [...map].find(([, v]) => is(v))?.[0] ?? "X99";
  return normalizeProof({
    proof: items.map((i) => ({ place: ref(ask.places, (x) => x.key === i.place), because: "", sentence: i.sentence ?? "", fit: i.fit ?? "direct", figures: i.facts.map((f) => ref(ask.figures, (id) => id === f.id)) })),
  }, ask, datasets, { planAdvertiser: ADVERTISER, newId: () => `p${++n}`, onDropped: (r) => dropped.push(r) });
}
const withProof = (p: any, proof: PartnerProof[]) => ({ ...p, partnerEvidence: { ...p.partnerEvidence, proof } });
const shownAt = (p: any) => [...placeProof(p, "client").keys()];

const streams = () => fact("68% of Detroit residents stream TV on a television every day.", "68%");
const cost = () => fact("53% of Detroit residents listed cost as a factor when selecting an internet provider.", "53%");

test("the prompt names no partner, so research from a new one is treated the same", () => {
  for (const p of PARTNER_PROVIDERS) if (p.id !== "other") assert.doesNotMatch(PROOF_INSTRUCTION, new RegExp(`\\b${p.name.split(" ").pop()}\\b`, "i"));
});

test("proof carries the partner's figure to the part of the plan it backs up", () => {
  const d = dataset([streams(), fact("Detroit residents who stream TV on a television every day indexed at 140 against online adults.", "140 index", { measure: "index" })]);
  const p = plan([d]);
  const [proof] = find(p, [d], [{ place: "channels/ctv", sentence: "Detroit residents stream TV on a television every day", facts: [d.facts[1]] }]);
  assert.deepEqual([proof.figures[0].display, proof.figures[0].note], ["68%", "1.4x average"]);
  assert.equal(proof.credit, "Acme Panel");
  assert.equal(proof.shownIds.length, 2, "the share it was paired with is shown too");
  assert.deepEqual(shownAt(withProof(p, [proof])), ["channels/ctv"]);
});

test("only a figure that directly backs up the place is used", () => {
  const d = dataset([streams()]);
  const dropped: string[] = [];
  assert.deepEqual(find(plan([d]), [d], [{ place: "channels/ctv", facts: d.facts, fit: "related" }], dropped), []);
  assert.match(dropped[0], /only related/);
});

test("a general fact about the audience is not proof for a media type, but can back a recommendation", () => {
  const d = dataset([cost()]);
  const found = find(plan([d]), [d], [{ place: "channels/ctv", facts: d.facts }, { place: "insights/recommendation/0", sentence: "Detroit residents weigh cost when choosing a provider", facts: d.facts }]);
  assert.deepEqual(found.map((p) => p.target.label), ["Recommendation 1"]);
});

test("competitor spend can back a media type from a partner with its own wording", () => {
  const d = dataset([fact("Competitors put $4,986,715 into AVOD.", "$4,986,715", { measure: "spend", geography: "Seven markets", population: "" })]);
  const [p] = find(plan([d]), [d], [{ place: "channels/ctv", sentence: "Competitors invest in ad-supported streaming", facts: d.facts }]);
  assert.equal(p.figures[0].display, "$4,986,715");
});

test("a figure backs a publisher only when it names that publisher", () => {
  assert.ok(namesPublisher({ statement: "31% of residents watch FOX weekly." }, "FOX"));
  assert.equal(namesPublisher({ statement: "31% of residents watch FOX News weekly." }, "FOX", ["FOX", "FOX News"]), false);
  assert.ok(namesPublisher({ statement: "31% watch FOX and FOX News." }, "FOX", ["FOX", "FOX News"]));
  assert.equal(namesPublisher({ statement: "The max spend was $5." }, "Max"), false);
  assert.ok(namesPublisher({ statement: "22% stream Paramount Plus." }, "Paramount+"));
  assert.equal(namesPublisher({ statement: "22% stream Paramount+." }, "Paramount"), false);
  const d = dataset([streams()]);
  assert.deepEqual(find(plan([d]), [d], [{ place: "domainAffinity/fox", facts: d.facts }]), []);
});

test("a figure backs a market only when it was measured there", () => {
  const detroit = { id: "505", name: "Detroit, MI", states: ["MI"] };
  const albany = { id: "532", name: "Albany-Schenectady-Troy, NY", states: ["NY", "VT", "MA"] };
  assert.ok(measuredIn("Detroit DMA", detroit));
  assert.ok(measuredIn("Detroit, MI", detroit));
  assert.ok(measuredIn("Albany - Schenectady - Troy DMA", albany));
  for (const [geography, market] of [["Troy, MI", albany], ["Troy, MI (48085)", detroit], ["Detroit; Grand Rapids", detroit], ["United States", detroit], ["", detroit], ["Michigan", detroit]] as const) assert.equal(measuredIn(geography, market), false, geography);
  const ny = { id: "501", name: "New York, NY", states: ["NY", "NJ"] };
  assert.equal(measuredIn("New York", ny), false, "as likely the state");
  assert.ok(measuredIn("New York DMA", ny));
  assert.ok(measuredIn("New York", { id: "NY", name: "New York" }));
  assert.equal(measuredIn("New York, NY", { id: "NY", name: "New York" }), false);
});

test("proof is not shown where the text already gives the figure", () => {
  const d = dataset([cost()]);
  for (const said of ["Cost matters to 53% of residents.", "Cost matters to 53 percent of residents."]) assert.deepEqual(find(plan([d], { takeaways: [said] }), [d], [{ place: "insights/takeaway/0", facts: d.facts }]), []);
});

test("a sentence that repeats the number gives way to the partner's, and one that changes the finding loses the proof", () => {
  const d = dataset([cost()]);
  const at = (sentence: string) => find(plan([d]), [d], [{ place: "insights/takeaway/0", sentence, facts: d.facts }]);
  const [p] = at("Cost is a factor for 53% of residents");
  assert.equal(p.sentence, "");
  assert.equal(p.figures[0].statement, d.facts[0].statement);
  for (const sentence of ["Residents do not consider cost when choosing a provider", "Residents are more likely to weigh cost", "We chose CTV because residents weigh cost"]) assert.deepEqual(at(sentence), [], sentence);
});

test("a sentence that makes a smaller share sound like everyone gives way to the partner's", () => {
  const d = dataset([fact("18% of Boston residents prioritized speed for working from home.", "18%", { geography: "Boston DMA", population: "" }), cost()]);
  const at = (sentence: string, i = 0) => find(plan([d]), [d], [{ place: "insights/takeaway/1", sentence, facts: [d.facts[i]] }])[0].sentence;
  assert.equal(at("Boston residents prioritize speed for working from home"), "");
  assert.equal(at("Some Boston residents prioritize speed for working from home"), "Some Boston residents prioritize speed for working from home");
  assert.equal(at("Detroit residents weigh cost when choosing a provider", 1), "Detroit residents weigh cost when choosing a provider", "about half is fair to state plainly");
});

test("a figure for several markets is not said to be about the plan's own", () => {
  const d = dataset([fact("Competitors put $4,986,715 into AVOD across seven markets.", "$4,986,715", { measure: "spend", geography: "Seven markets", population: "" })]);
  const at = (sentence: string) => find(plan([d]), [d], [{ place: "channels/ctv", sentence, facts: d.facts }])[0].sentence;
  assert.equal(at("Competitors invest in video on demand across the target regional markets"), "");
  assert.notEqual(at("Competitors invest in video on demand across seven markets"), "");
});

test("a figure about too few people, or about average, is not proof", () => {
  const small = [fact("7% of Detroit residents plan to switch internet provider.", "7%"), fact("Detroit residents who plan to switch internet provider indexed at 305.", "305 index", { measure: "index" })];
  const average = [fact("Detroit residents who stream sports indexed at 101.", "101 index", { measure: "index" })];
  for (const facts of [small, average]) {
    const d = dataset(facts);
    assert.deepEqual(find(plan([d]), [d], facts.map((f) => ({ place: "insights/takeaway/0", facts: [f] }))), []);
  }
});

test("one strong figure backs at most two parts of the plan, and a part has at most two", () => {
  const d = dataset([cost(), ...["speed", "reliability"].map((w, i) => fact(`${40 + i}% of Detroit residents listed ${w} as a factor when selecting an internet provider.`, `${40 + i}%`))]);
  const p = plan([d]);
  const everywhere = find(p, [d], ["insights/takeaway/0", "insights/takeaway/1", "insights/recommendation/0"].map((place) => ({ place, facts: [d.facts[0]] })));
  assert.equal(everywhere.length, 2);
  assert.equal(find(p, [d], d.facts.map((f) => ({ place: "insights/takeaway/0", facts: [f] }))).length, 2);
});

test("a plan whose research backs up nothing has no proof, and a malformed answer gives none", () => {
  const d = dataset([cost()]);
  const p = plan([d]);
  const ask = planHighlightsInput(p, [d], { planAdvertiser: ADVERTISER, plan: "", places: proofInput(p) })!;
  for (const raw of [null, {}, { proof: "x" }, { proof: [null, {}, { place: "P1", fit: "direct" }, { place: "P1", fit: "direct", figures: ["F99"] }] }]) assert.deepEqual(normalizeProof(raw, ask, [d], { planAdvertiser: ADVERTISER, newId: () => "p" }), []);
  assert.deepEqual(rebuildProof([null, {}, { id: "x", factIds: ["a"] }], [d], { planAdvertiser: ADVERTISER }), []);
  assert.deepEqual([...placeProof({}, "client")], []);
});

test("budget changes keep proof, and removing or hiding the item takes it away until it is back", () => {
  const d = dataset([streams()]);
  const p = withProof(plan([d]), find(plan([d]), [d], [{ place: "channels/ctv", facts: d.facts }]));
  const mix = (ctv: number) => ({ ...p, channelStrategy: { mediaPlan: { channels: [{ channelId: "ctv", channelName: "CTV", allocationPercent: ctv }, { channelId: "olv", channelName: "Online Video", allocationPercent: 100 - ctv }] } } });
  assert.deepEqual(shownAt(mix(20)), ["channels/ctv"]);
  assert.deepEqual(shownAt(mix(0)), []);
  assert.deepEqual(shownAt({ ...p, hiddenSections: ["channels"] }), []);
  assert.equal(placeProof({ ...p, hiddenSections: ["channels"] }, "team").size, 1, "a planner still sees it on the dimmed section");
  assert.deepEqual(shownAt({ ...p, hiddenSections: ["partnerProof"] }), [], "all proof off at once");
});

test("proof for text that was reworded waits for a planner, and moves with text that only moved", () => {
  const d = dataset([cost()]);
  const p = withProof(plan([d]), find(plan([d]), [d], [{ place: "insights/takeaway/0", facts: d.facts }]));
  const [first, second] = p.takeaways;
  assert.deepEqual(shownAt({ ...p, takeaways: [second, first] }), ["insights/takeaway/1"]);
  const reworded = { ...p, takeaways: ["Price is what decides the internet provider that movers choose first.", second] };
  assert.deepEqual(shownAt(reworded), []);
  const [placed] = placeProof(reworded, "team").get("insights/takeaway/0")!;
  assert.equal(placed.changed, "The text changed");
  assert.deepEqual(shownAt(withProof(reworded, [keepProof(placed)])), ["insights/takeaway/0"]);
  assert.equal(placeProof({ ...p, takeaways: [second] }, "team").size, 0, "its takeaway was removed, and it is not pinned on another");
});

test("ScoutAI renaming a persona takes its proof along, changing who it is holds the proof back, and undo restores both", () => {
  const d = dataset([streams()]);
  const base = plan([d]);
  const p = withProof(base, find(base, [d], [{ place: "personas/movers", facts: d.facts }]));
  p.partnerEvidence.highlights = [{ id: "h", meaning: "Fits Movers.", supports: { section: "personas", item: "Movers", label: "Movers" } }];
  const edit = (payload: any, fields: any, persona = "Movers") => applyOps(payload, [{ type: "update_persona", persona, fields }]);
  const renamed = edit({ profile: p }, { name: "Relocators" });
  assert.deepEqual(shownAt(renamed.payload.profile), ["personas/relocators"]);
  assert.equal(supportProblem(renamed.payload.profile.partnerEvidence.highlights[0], renamed.payload.profile), null);
  assert.deepEqual(shownAt(applyOps(renamed.payload, renamed.revertOps).payload.profile), ["personas/movers"]);
  const older = edit({ profile: p }, { age: "55+" });
  assert.deepEqual(shownAt(older.payload.profile), []);
  assert.equal(placeProof(older.payload.profile, "team").get("personas/movers")![0].changed, "This persona changed");
  assert.deepEqual(shownAt(applyOps(older.payload, older.revertOps).payload.profile), ["personas/movers"]);
});

test("rebuilding reads every value from the library, whatever the browser sent", () => {
  const d = dataset([cost()]);
  const [p] = find(plan([d]), [d], [{ place: "insights/takeaway/0", facts: d.facts }]);
  const tampered = { ...p, credit: "FAKE", figures: [{ display: "99%", statement: "FAKE", caption: "" }], shownIds: ["x"] };
  assert.deepEqual(rebuildProof([tampered], [d], { planAdvertiser: ADVERTISER }), [p]);
  assert.deepEqual(rebuildProof([p], [{ ...d, facts: [{ ...d.facts[0], status: "rejected" }] }], { planAdvertiser: ADVERTISER }), []);
});

test("what a planner reworded or hid stays when proof is found again, and ticking a hidden one shows it", () => {
  const d = dataset([cost(), streams()]);
  const p = plan([d]);
  const [a, b] = find(p, [d], [{ place: "insights/takeaway/0", facts: [d.facts[0]] }, { place: "channels/ctv", facts: [d.facts[1]] }]);
  const mine = { ...a, sentence: "Mine", edited: true };
  const hidden = { ...b, hidden: true };
  assert.deepEqual(mergeProof([mine, hidden], [{ ...a, id: "n1" }, { ...b, id: "n2" }]), [mine, hidden]);
  assert.deepEqual(mergeProof([a, b], []), []);
  assert.deepEqual(mergeProof(withoutHiddenProof([mine, hidden], [{ ...b, id: "n2" }]), [{ ...b, id: "n2" }]).map((x) => x.id), [mine.id, "n2"]);
});

test("hidden proof, proof for a hidden persona, and any figure only they used are absent from a share link", () => {
  const facts = [cost(), streams(), fact("37% of Detroit residents own a boat.", "37%")];
  const d = dataset(facts);
  const p = plan([d]);
  // The team's places, since a hidden persona is never offered to the model.
  const target = proofPlaces(p, "team").find((x) => x.key === "personas/private")!.target;
  const [a, b, c] = find(p, [d], [{ place: "insights/takeaway/0", facts: [facts[0]] }, { place: "channels/ctv", facts: [facts[1]] }, { place: "insights/takeaway/1", facts: [facts[2]] }]);
  const saved = withProof(p, [{ ...a, edited: true, sizeUnknown: true }, { ...b, hidden: true }, { ...c, target }]);
  const shared = withoutInternalResearch(saved);
  assert.equal(shared.partnerEvidence.proof.length, 1);
  assert.doesNotMatch(JSON.stringify(shared.partnerEvidence), /68%|37%|edited|sizeUnknown|excerpt/);
  assert.equal(clientProof(shared).length, 1, "the page that opens the link still finds its place");
  assert.equal("proof" in (withoutInternalResearch({ ...saved, hiddenSections: ["partnerProof"] }).partnerEvidence as object), false);
});

test("another client's name never reaches a proof", () => {
  const f = fact("51% of Detroit residents rent.", "51%", { population: "Gateway Fiber service area residents" });
  const d = dataset([f], { advertiserName: "Gateway Fiber", providerLabel: "Gateway Fiber study" });
  assert.doesNotMatch(JSON.stringify(find(plan([d]), [d], [{ place: "insights/takeaway/1", facts: [f] }])), /Gateway/);
});

test("visible proof cites its figures, where it is shown", () => {
  const d = dataset([cost()]);
  const p = plan([d]);
  const proof = find(p, [d], [{ place: "insights/takeaway/0", facts: d.facts }]);
  const cited = { ...p, partnerEvidence: withPlanHighlights(p.partnerEvidence, [], highlightFigures(proof, p.partnerEvidence, [d], ADVERTISER), proof) };
  assert.deepEqual(figureUse(cited)!.cited[0].places, [{ section: "insights", label: "Proof: Takeaway 1" }]);
  assert.equal(figureUse(withProof(p, proof.map((x) => ({ ...x, hidden: true }))))!.cited.length, 0);
});
