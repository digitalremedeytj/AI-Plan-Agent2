import test from "node:test";
import assert from "node:assert/strict";
import { applyDatasetEdit, toDatasetSummary, type DatasetHighlight, type ResearchDataset, type ResearchFact } from "./partnerData";
import { MAX_HIGHLIGHTS, captionBeside, headlineProblem, highlightsInput, mergeHighlights, normalizeHighlights, pairFigures, starredHighlight, strengthOf, viewHighlight, viewHighlights, HIGHLIGHTS_SYSTEM_INSTRUCTION } from "./partnerHighlights";
import { PARTNER_PROVIDERS } from "./partnerData";
import { buildResearchDatasetRecord } from "../storage/types";

let n = 0;
const fact = (statement: string, figure: string, o: Partial<ResearchFact> = {}): ResearchFact => ({
  id: `f${++n}`, statement, figure, measure: "share", population: "Detroit residents; baseline: online adult population", geography: "Detroit DMA", period: "2026",
  location: "", fileName: "a.pdf", fromSummary: false, status: "approved", ...o,
});
const dataset = (facts: ResearchFact[], o: Partial<ResearchDataset> = {}): ResearchDataset => ({
  id: `d${++n}`, revision: 1, title: "T", provider: "other", providerLabel: "", advertiserName: "", advertiserKey: "", category: "", markets: [], period: "2026", description: "",
  fileCount: 1, fileHashes: [], factCounts: { pending: 0, approved: facts.length, rejected: 0 }, extraction: { status: "done", at: "" }, createdAt: "", createdBy: "", updatedAt: "", updatedBy: "",
  archived: false, files: [], facts, ...o,
});

/** Picks figures the way the model would answer: each item is a headline and the figures it rests on. */
function find(d: ResearchDataset, items: Array<{ headline: string; facts: ResearchFact[]; compare?: string; labels?: string[] }>): DatasetHighlight[] {
  const { refs } = highlightsInput(d)!;
  const refOf = (f: ResearchFact) => [...refs].find(([, x]) => x.id === f.id)?.[0] ?? "F999";
  let id = 0;
  return normalizeHighlights({ highlights: items.map((i) => ({ headline: i.headline, compare: i.compare ?? "none", figures: i.facts.map((f, k) => ({ figure: refOf(f), label: i.labels?.[k] ?? "" })) })) }, refs, d, () => `h${++id}`);
}
const one = (f: ResearchFact, headline = "", others: ResearchFact[] = []) => viewHighlight({ id: "h", factIds: [f.id], headline, source: "ai" }, dataset([f, ...others]))!;

const roofing = (share: string, index: string, o: Partial<ResearchFact> = {}) => [
  fact(`${share} of Detroit DMA residents planned an exterior roofing renovation in the next 12 months.`, share, o),
  fact(`Detroit DMA residents planning an exterior roofing renovation in the next 12 months indexed at ${index} against the online adult population baseline.`, `${index} index`, { measure: "index", ...o }),
];

test("every kind of figure ends in a visual, whatever the partner sent", () => {
  const kinds: Array<[string, ResearchFact, string]> = [
    ["a share", fact("45% of Detroit residents cite cost.", "45%"), "share"],
    ["an index alone", fact("Detroit residents who stream daily indexed at 140.", "140 index", { measure: "index" }), "average"],
    ["a share and index in one figure", fact("Streaming on a TV set reached 86.8% (125.1 index).", "86.8% reach, 125.1 index"), "average"],
    ["ad spend", fact("Spend on AVOD was $4,986,715.", "$4,986,715", { measure: "spend" }), "number"],
    ["a count", fact("1.3M targetable IDs.", "1.3M", { measure: "count" }), "number"],
    ["a score", fact("Trust was rated 4.2 out of 5.", "4.2 out of 5", { measure: "other" }), "number"],
    ["a range", fact("Between 25-34% of homes stream.", "25-34%"), "number"],
    ["a rank", fact("The brand ranked #3.", "#3", { measure: "rank" }), "number"],
    ["a fall", fact("Viewing changed by -12%.", "-12%", { measure: "rate" }), "number"],
    ["a date", fact("Broadband arrived in Q3 2024.", "Q3 2024", { measure: "other" }), "number"],
    ["no measure, group, place or period", fact("Gaming revenue was 15,798.3 million USD.", "15,798.3 million USD", { measure: "other", population: "", geography: "", period: "" }), "number"],
  ];
  for (const [name, f, kind] of kinds) {
    const view = one(f);
    assert.equal(view.visual.kind, kind, name);
    assert.equal(view.headline, f.statement, name);
    if (view.visual.kind === "number") assert.equal(view.visual.display, f.figure, `${name}: shown as the partner wrote it`);
  }
});

test("the prompt names no partner, so research from a new one is treated the same", () => {
  for (const p of PARTNER_PROVIDERS) if (p.id !== "other") assert.doesNotMatch(HIGHLIGHTS_SYSTEM_INSTRUCTION, new RegExp(`\\b${p.name.split(" ").pop()}\\b`, "i"));
});

test("a share and an index of one finding are shown together", () => {
  const [share, index] = roofing("27%", "305");
  for (const lead of [share, index]) {
    const view = one(lead, "", [share, index].filter((f) => f !== lead));
    assert.deepEqual(view.visual, { kind: "average", index: 305, shareText: "27%" });
    assert.equal(view.sizeUnknown, false);
    assert.equal(view.factIds.length, 2);
  }
});

test("a share is never paired with an index it might not belong to", () => {
  const [share, index] = roofing("27%", "305");
  const pairs = (facts: ResearchFact[]) => pairFigures(facts).size;
  assert.equal(pairs([share, index]), 2);
  assert.equal(pairs([share, { ...share, id: "twin", figure: "29%", statement: share.statement.replace("27%", "29%") }, index]), 0, "two shares fit equally well");
  assert.equal(pairs([{ ...share, geography: "Boston DMA" }, index]), 0, "another place");
  assert.equal(pairs([{ ...share, period: "2024" }, index]), 0, "another period");
  assert.equal(pairs([{ ...share, population: "Homeowners" }, index]), 0, "another group");
  assert.equal(pairs([{ ...share, statement: share.statement.replace("12 months", "24 months") }, index]), 0, "another question");
  assert.equal(pairs([{ ...share, statement: share.statement.replace("planned", "had not planned") }, index]), 0, "the opposite answer");
});

test("a striking index about very few people cannot lead, but is offered with a warning", () => {
  const [share, index] = roofing("7%", "305");
  const d = dataset([share, index]);
  assert.match(highlightsInput(d)!.input, /small group/);
  assert.deepEqual(find(d, [{ headline: "Detroit residents are planning new roofs", facts: [index] }, { headline: "Detroit residents are planning new roofs", facts: [share] }]), []);
});

test("an index about average is not presented as a difference", () => {
  const [share, index] = roofing("45%", "103");
  const d = dataset([share, index]);
  const [h] = find(d, [{ headline: "Detroit residents are more likely to plan roofs", facts: [share] }]);
  assert.equal(h.headline, "", "the claim is dropped");
  assert.deepEqual(viewHighlight(h, d)!.visual, { kind: "share", value: 45, display: "45%" });
  const alone = fact("Detroit residents who garden indexed at 98.", "98 index", { measure: "index" });
  assert.deepEqual(find(dataset([alone]), [{ headline: "Detroit residents enjoy gardening", facts: [alone] }]), []);
});

test("words that say more than the figure give way to the partner's own sentence", () => {
  const cost = fact("45% of Detroit residents under 35 cite cost as a top factor.", "45%");
  const staying = fact("49% of Detroit residents were not considering switching.", "49%");
  const problem = (headline: string, cited: ResearchFact[]) => headlineProblem(headline, cited, strengthOf(cited[0], new Map()));
  assert.equal(problem("Cost matters to Detroit residents under 35", [cost]), null);
  assert.equal(problem("What matters most to them is cost", [cost]), null);
  for (const [why, headline, f] of [
    ["repeats the value", "45% cite cost as a top factor", cost],
    ["an amount in words", "Nearly half of residents cite cost", cost],
    ["a majority that is not one", "Most residents cite cost as a factor", cost],
    ["a comparison with no index", "Residents are more likely to cite cost", cost],
    ["a ranking nothing shows", "Cost is the largest concern in Detroit", cost],
    ["a comparison that is not shown", "Cost exceeds speed for residents under 35", cost],
    ["a trend that is not shown", "Concern about cost drops among residents", cost],
    ["a dropped not", "Detroit residents are considering switching", staying],
    ["an added not", "Cost does not matter in Detroit", cost],
  ] as Array<[string, string, ResearchFact]>) assert.ok(problem(headline, [f]), why);
  const [h] = find(dataset([cost]), [{ headline: "Most residents cite cost as a factor", facts: [cost] }]);
  assert.equal(viewHighlight(h, dataset([cost]))!.headline, cost.statement);
});

test("a ranking stands only when the figures it cites show it", () => {
  const spend = (name: string, figure: string) => fact(`Competitors spent ${figure} on ${name}.`, figure, { measure: "spend", population: "Competitors" });
  const [avod, app, display] = [spend("AVOD", "$4,986,715"), spend("mobile apps", "$2,107,838"), spend("display", "$2,985,395")];
  const d = dataset([avod, app, display]);
  assert.equal(find(d, [{ headline: "AVOD takes the largest share of competitor spend", facts: [avod, app, display] }])[0].headline.length > 0, true);
  assert.equal(find(d, [{ headline: "Mobile apps take the largest share of spend", facts: [app, avod, display] }])[0].headline, "");
  assert.equal(find(d, [{ headline: "AVOD takes the largest share of spend", facts: [avod] }])[0].headline, "", "nothing to rank it against");
});

const reasons = () => ["cost", "speed", "reliability"].map((what, i) => fact(`${53 - i * 10}% of residents of the Detroit DMA listed ${what} as a factor when selecting an internet provider.`, `${53 - i * 10}%`));

test("a comparison that stops being fair becomes its lead figure, not an empty space", () => {
  const facts = reasons();
  const d = dataset(facts);
  const [h] = find(d, [{ headline: "Cost leads the reasons to choose a provider", facts, compare: "shares", labels: ["Cost", "Speed", "Reliability"] }]);
  const drawn = viewHighlight(h, d)!;
  assert.equal(drawn.visual.kind, "compare");
  const reject = (i: number) => ({ ...d, facts: facts.map((f, k) => (k === i ? { ...f, status: "rejected" as const } : f)) });
  assert.deepEqual(viewHighlight(h, reject(2))!.visual, { kind: "share", value: 53, display: "53%" });
  assert.equal(viewHighlight(h, reject(0)), null, "the figure it was about is gone");
});

test("unreviewed figures are drawn in the library and marked", () => {
  const facts = reasons().map((f) => ({ ...f, status: "pending" as const }));
  const d = dataset(facts);
  const [h] = find(d, [{ headline: "Cost leads the reasons to choose a provider", facts, compare: "shares", labels: ["Cost", "Speed", "Reliability"] }]);
  const view = viewHighlight(h, d)!;
  assert.equal(view.visual.kind, "compare");
  assert.equal(view.reviewed, false);
  assert.equal(viewHighlight(h, { ...d, facts: facts.map((f) => ({ ...f, status: "approved" })) })!.reviewed, true);
});

test("a corrected figure changes what is shown", () => {
  const f = fact("45% of Detroit residents cite cost.", "45%");
  const h = starredHighlight(f, "h");
  const fixed = { ...f, figure: "54%", statement: "54% of Detroit residents cite cost." };
  const view = viewHighlight(h, dataset([fixed]))!;
  assert.deepEqual(view.visual, { kind: "share", value: 54, display: "54%" });
  assert.equal(view.headline, fixed.statement);
});

test("one finding gives one highlight, and there are never more than the limit", () => {
  const [share, index] = roofing("27%", "305");
  const d = dataset([share, index]);
  assert.equal(find(d, [{ headline: "Detroit residents are planning new roofs", facts: [share] }, { headline: "Roofing stands out in Detroit", facts: [index] }]).length, 1);
  const many = Array.from({ length: 9 }, (_, i) => fact(`${30 + i}% of Detroit residents chose option ${"abcdefghi"[i]}.`, `${30 + i}%`));
  assert.equal(find(dataset(many), many.map((f) => ({ headline: "", facts: [f] }))).length, MAX_HIGHLIGHTS);
});

test("a headline about one place is not stretched to several", () => {
  const says = (headline: string, o: Partial<ResearchFact>) => headlineProblem(headline, [fact("74% of Boston households hold a contract.", "74%", o)], { share: 74 });
  assert.match(says("Most households in target markets hold a contract", { geography: "Boston DMA" })!, /more places/);
  assert.match(says("Most households nationwide hold a contract", { geography: "Boston DMA" })!, /more places/);
  assert.equal(says("Most households nationwide hold a contract", { geography: "United States" }), null);
  assert.equal(says("Most Boston households hold a contract", { geography: "Boston DMA" }), null);
  assert.equal(headlineProblem("Rivals invest in streaming across these markets", [fact("AVOD spend across the seven-market portfolio was $4.9M.", "$4.9M", { measure: "spend" as any })], {}), null);
});

test("a caption says only what the sentence above it does not", () => {
  const said = "53% of Fargo DMA residents cited cost as their primary internet-provider concern.";
  assert.equal(captionBeside("Residents citing cost as their primary internet-provider concern · Fargo DMA · 2026", said), "2026");
  assert.equal(captionBeside("Online adults · United States · Q3 2025", said), "Online adults · United States · Q3 2025");
});

test("a malformed or empty answer gives no highlights", () => {
  const d = dataset(reasons());
  const { refs } = highlightsInput(d)!;
  for (const raw of [null, {}, { highlights: "x" }, { highlights: [null, {}, { figures: [{ figure: "F99" }] }] }]) assert.deepEqual(normalizeHighlights(raw, refs, d, () => "h"), []);
  assert.equal(highlightsInput(dataset([])), null);
});

test("finding highlights again keeps what people chose or reworded", () => {
  const [a, b, c] = ["chess", "golf", "tennis"].map((w, i) => fact(`${40 + i}% of Detroit residents play ${w}.`, `${40 + i}%`));
  const ai = (id: string, f: ResearchFact): DatasetHighlight => ({ id, factIds: [f.id], headline: "", source: "ai" });
  const d = dataset([a, b, c], { highlights: [ai("old", a), { ...ai("mine", b), headline: "Golf is popular here", source: "person" }] });
  assert.deepEqual(mergeHighlights(d, [ai("n1", b), ai("n2", c)]).map((h) => h.id), ["mine", "n2"]);
});

test("a reviewer can reword, reorder, remove and star, but not change what a highlight rests on", () => {
  const [a, b, c] = ["chess", "golf", "tennis"].map((w, i) => fact(`${40 + i}% of Detroit residents play ${w}.`, `${40 + i}%`));
  const d = dataset([a, b, c], { highlights: [{ id: "1", factIds: [a.id], headline: "Chess", source: "ai" }, { id: "2", factIds: [b.id], headline: "Golf", source: "ai" }] });
  const edit = (highlights: unknown) => applyDatasetEdit(d, { highlights }, "Ana", "now").highlights;
  assert.deepEqual(edit([{ id: "2", factIds: [c.id], headline: "Golf" }, { id: "1", headline: "Chess is played here" }]), [
    { id: "2", factIds: [b.id], headline: "Golf", source: "ai" },
    { id: "1", factIds: [a.id], headline: "Chess is played here", source: "person" },
  ]);
  assert.deepEqual(edit([starredHighlight(c, "3"), { id: "4", factIds: ["nope"] }]), [{ id: "3", factIds: [c.id], headline: "", source: "person" }]);
  assert.deepEqual(applyDatasetEdit(d, { title: "New" }, "Ana", "now").highlights, d.highlights, "an edit that does not mention them keeps them");
});

test("highlights survive a save, and stay out of the library list", () => {
  const f = fact("45% of Detroit residents cite cost.", "45%");
  const highlights = [starredHighlight(f, "h")];
  const record = buildResearchDatasetRecord("x", { ...dataset([f]), highlights, actor: "Ana" }, null, "now");
  assert.deepEqual(record.highlights, highlights);
  assert.equal("highlights" in toDatasetSummary(record), false);
  assert.equal(viewHighlights(record).length, 1);
});
