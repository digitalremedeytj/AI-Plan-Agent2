import test from "node:test";
import assert from "node:assert/strict";
import { buildPartnerDossier, condensePartnerDossier, PARTNER_PROVIDERS, type ResearchDataset, type ResearchFact } from "./partnerData";
import { cleanMatch, linesHelping, onlyMatched, type ResearchMatch } from "./partnerMatch";
import { findingRows, MATCH_SYSTEM_INSTRUCTION, matchInput, normalizeMatch } from "./partnerMatchAsk";
import { buildChart } from "./partnerCharts";
import { withoutInternalResearch } from "./partnerShare";

let n = 0;
const fact = (statement: string, figure: string, o: Partial<ResearchFact> = {}): ResearchFact => ({
  id: `f${++n}`, statement, figure, measure: "share", population: "Residents", geography: "Detroit (DMA)", period: "2026",
  location: "", fileName: "a.pdf", fromSummary: false, status: "approved", ...o,
});
const dataset = (facts: ResearchFact[], o: Partial<ResearchDataset> = {}): ResearchDataset => ({
  id: `d${++n}`, revision: 1, title: "T", provider: "other", providerLabel: "Acme Panel", advertiserName: "", advertiserKey: "", category: "Life stages", markets: [], period: "2026", description: "Life stages",
  fileCount: 1, fileHashes: [], factCounts: { pending: 0, approved: facts.length, rejected: 0 }, extraction: { status: "done", at: "" }, createdAt: "", createdBy: "", updatedAt: "", updatedBy: "",
  archived: false, files: [], facts, ...o,
});
const PLACES = ["Detroit (DMA)", "Boston - Manchester (DMA)", "Fargo - Valley City (DMA)"];
/** One finding as a partner exports it: a share and an index in each market. */
const finding = (what: string) => PLACES.flatMap((geography, i) => [
  fact(`${10 + i}% of ${geography} residents ${what}.`, `${10 + i}%`, { geography }),
  fact(`${geography} residents who ${what} had an index of ${120 + i} against the online adult population baseline.`, `${120 + i}`, { geography, measure: "index" }),
]);
const about = { planAdvertiser: "Northwind", campaign: "Northwind sells home internet." };

test("one finding across markets, as a share and an index, is read as one row", () => {
  const d = dataset([...finding("expected to change residences"), ...finding("preferred webinars for career training")]);
  assert.deepEqual(findingRows([d]).map((r) => r.facts.length), [6, 6]);
});

test("the same question about two age groups stays two rows", () => {
  const d = dataset([fact("30% of Detroit (DMA) residents under 35 stream daily.", "30%"), fact("20% of Detroit (DMA) residents under 55 stream daily.", "20%")]);
  assert.equal(findingRows([d]).length, 2);
});

test("only approved figures are shown to the model, and no other client is named", () => {
  const d = dataset([fact("12% of Acme Fiber customers moved.", "12%"), fact("99% secret.", "99%", { status: "pending" })], { advertiserName: "Acme Fiber" });
  const { input } = matchInput([d], about)!;
  assert.doesNotMatch(input, /Acme Fiber|secret/);
});

test("the matching rules name no partner, so research from a new one is treated the same", () => {
  for (const p of PARTNER_PROVIDERS) if (p.id !== "other") assert.doesNotMatch(MATCH_SYSTEM_INSTRUCTION, new RegExp(`\\b${p.name.split(" ").pop()}\\b`, "i"));
});

const moving = () => dataset([...finding("preferred webinars for career training"), ...finding("expected to change residences")]);
const answer = (o: Record<string, unknown> = {}) => ({
  matches: [{ finding: "[r2]", why: "Moving is when internet is chosen", sections: [{ section: "geo", how: "support" }, { section: "nonsense", how: "support" }] }],
  unused: [{ findings: ["R1"], why: "About career training" }], ...o,
});

test("a matched finding brings all its figures, and the rest are explained to the planner", () => {
  const d = moving();
  const match = normalizeMatch(answer(), matchInput([d], about)!, [d], "Northwind")!;
  assert.deepEqual(match.matches.map((m) => [m.factIds.length, m.uses]), [[6, [{ section: "geo", how: "support" }]]]);
  assert.deepEqual(match.unmatched.map((u) => [u.count, u.why]), [[6, "About career training"]]);
});

test("a finding the model forgot is listed as unmatched, not lost", () => {
  const d = moving();
  const match = normalizeMatch(answer({ unused: [] }), matchInput([d], about)!, [d], "Northwind")!;
  assert.equal(match.unmatched[0].count, 6);
});

test("nothing matched is an answer, but a blank reply falls back to word matching", () => {
  const d = moving();
  const ask = matchInput([d], about)!;
  assert.deepEqual(normalizeMatch({ matches: [], unused: [{ findings: ["R1", "R2"], why: "Other subject" }] }, ask, [d], "Northwind")?.matches, []);
  assert.equal(normalizeMatch({ matches: [], unused: [] }, ask, [d], "Northwind"), null);
  assert.equal(normalizeMatch(null, ask, [d], "Northwind"), null);
});

const matchOf = (d: ResearchDataset, ids: string[], section: "geo" | "channels" | "demographics" = "geo", how: "support" | "context" = "support"): ResearchMatch => ({ matches: [{ factIds: ids, uses: [{ section, how }], why: "" }], unmatched: [] });

test("the writers get only matched figures, even with room for more", () => {
  const d = moving();
  const ids = d.facts.slice(6).map((f) => f.id);
  const built = buildPartnerDossier([d], { advertiserName: "Northwind", match: matchOf(d, ids) })!;
  assert.deepEqual(built.evidence.figures!.map((f) => f.id).sort(), [...ids].sort());
  assert.doesNotMatch(built.dossier.text, /career training/);
  assert.equal(built.leftOut.length, 0);
});

test("a pinned figure goes in whether or not it matched", () => {
  const d = moving();
  const built = buildPartnerDossier([d], { advertiserName: "Northwind", match: matchOf(d, [d.facts[6].id]), pinned: [d.facts[0].id] })!;
  assert.deepEqual(built.evidence.figures!.map((f) => f.id), [d.facts[0].id, d.facts[6].id]);
});

test("research that matches nothing leaves the plan without partner data", () => {
  assert.equal(buildPartnerDossier([moving()], { advertiserName: "Northwind", match: { matches: [], unmatched: [] } }), null);
});

test("without a match every approved figure is still used, as before", () => {
  const d = moving();
  assert.equal(buildPartnerDossier([d], { advertiserName: "Northwind", match: null })!.evidence.figures!.length, 12);
});

test("each step can find the figures matched to the section it writes", () => {
  const d = moving();
  const match: ResearchMatch = { matches: [...matchOf(d, [d.facts[0].id], "demographics", "context").matches, ...matchOf(d, [d.facts[6].id], "channels").matches], unmatched: [] };
  const { text } = buildPartnerDossier([d], { advertiserName: "Northwind", match })!.dossier;
  assert.match(linesHelping(text, ["demographics"]), /career training.*helps: Demographics \(context\)/);
  assert.doesNotMatch(linesHelping(text, ["demographics"]), /change residences/);
  const short = condensePartnerDossier(text, text.length - 100, ["channels"]);
  assert.match(short, /change residences/);
  assert.doesNotMatch(short, /career training/);
});

test("a match from the browser cannot bring in a figure nobody approved", () => {
  const d = dataset([fact("12% moved.", "12%"), fact("13% moved.", "13%", { status: "rejected" })]);
  const sent = { matches: [{ factIds: [d.facts[0].id, d.facts[1].id, "made-up"], uses: [{ section: "geo", how: "support" }], why: "x".repeat(900) }], unmatched: [{ datasetId: "other", count: 3 }] };
  const match = cleanMatch(sent, [d])!;
  assert.deepEqual(match.matches[0].factIds, [d.facts[0].id]);
  assert.ok(match.matches[0].why.length <= 160);
  assert.equal(match.unmatched.length, 0);
  assert.equal(cleanMatch(undefined, [d]), null);
});

test("charts are drawn from matched and pinned figures only", () => {
  const d = moving();
  const kept = onlyMatched([d, moving()], matchOf(d, [d.facts[6].id]), [d.facts[0].id]);
  assert.deepEqual(kept.map((k) => k.facts.map((f) => f.id)), [[d.facts[0].id, d.facts[6].id]]);
});

test("a share link never carries what figures were matched to, or the ones left out", () => {
  const d = moving();
  const { evidence } = buildPartnerDossier([d], { advertiserName: "Northwind", match: { ...matchOf(d, [d.facts[6].id]), unmatched: [{ datasetId: d.id, credit: "Acme Panel", count: 6, example: "SECRET", why: "SECRET" }] } })!;
  const shared = withoutInternalResearch({ partnerEvidence: evidence });
  assert.doesNotMatch(JSON.stringify(shared), /SECRET|matches|helps/);
});

test("a market written with DMA in brackets is labeled without them", () => {
  const d = moving();
  const chart = buildChart("markets", "", [6, 8, 10].map((i) => ({ fact: d.facts[i], dataset: d, label: "" })), { planAdvertiser: "Northwind", id: "c" });
  assert.deepEqual(chart!.points.map((p) => p.label).sort(), ["Boston - Manchester", "Detroit", "Fargo - Valley City"]);
});
