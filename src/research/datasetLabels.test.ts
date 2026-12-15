import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_VERTICALS,
  NO_FILTER,
  audienceOf,
  filterLibrary,
  filterOptions,
  labelProblem,
  normalizeBriefLabels,
  normalizeLabelSuggestions,
  normalizeLabels,
  normalizeTags,
  normalizeVerticalList,
  suggestResearch,
  tagsInUse,
  type ResearchBrief,
} from "./datasetLabels";
import { applyDatasetEdit, extractionInstructions, normalizeExtraction, type ResearchDataset, type ResearchDatasetSummary } from "./partnerData";

function summary(overrides: Partial<ResearchDatasetSummary> = {}): ResearchDatasetSummary {
  return {
    id: "d", revision: 1, title: "Research", provider: "gwi", providerLabel: "", advertiserName: "", advertiserKey: "", category: "", markets: [], period: "2026",
    description: "", fileCount: 1, fileHashes: [], factCounts: { pending: 0, approved: 5, rejected: 0 }, extraction: { status: "done", at: "" },
    createdAt: "", createdBy: "", updatedAt: "", updatedBy: "", archived: false, labelsConfirmedAt: "2026-12-15", ...overrides,
  };
}

const fiber = (overrides: Partial<ResearchDatasetSummary> = {}) => summary({
  id: "fiber", title: "Fiber competitor spend", advertiserName: "Gateway Fiber", advertiserKey: "gateway fiber", category: "Home internet / fiber", markets: ["Boston, MA", "Detroit, MI"],
  audience: "vertical", verticals: ["telecommunications"], tags: ["competitive spend", "home internet"], ...overrides,
});
const casino = () => summary({ id: "casino", title: "Gaming revenue", category: "Commercial gaming", markets: ["Nevada"], audience: "vertical", verticals: ["media-entertainment"], tags: ["gambling", "market size"] });
const census = () => summary({ id: "census", title: "Households", category: "Households", markets: ["Boston - Manchester DMA"], audience: "any", tags: ["demographics"] });

const brief = (overrides: Partial<ResearchBrief>): ResearchBrief => ({ advertiserName: "New Brand", text: "", geography: "National", verticals: [], tags: [], ...overrides });
const offered = (b: Partial<ResearchBrief>, library = [fiber(), casino()]) => suggestResearch(library, brief(b), DEFAULT_VERTICALS);
const ids = (b: Partial<ResearchBrief>, library?: ResearchDatasetSummary[]) => offered(b, library).suggested.map((s) => s.id);

test("sharing only a market or a loose word does not suggest another vertical's research", () => {
  assert.deepEqual(ids({ advertiserName: "Sephora", text: "Beauty shoppers", geography: "Boston, MA; Detroit, MI", verticals: ["retail"] }), []);
  assert.deepEqual(ids({ advertiserName: "Razer", text: "Gamers, gaming laptops, commercial launch", verticals: ["technology-software"] }), []);
  assert.deepEqual(ids({ advertiserName: "Peloton", text: "Internet connected fitness at home", verticals: ["fitness-wellness"] }), []);
});

test("research in the brief's vertical and about its subject is suggested, with the reason", () => {
  const result = offered({ text: "Regional fiber internet provider", geography: "Boston, MA", verticals: ["telecommunications"] });
  assert.deepEqual(result.suggested.map((s) => s.id), ["fiber"]);
  assert.match(result.suggested[0].reason, /Telecommunications · about home internet · covers Boston/);
});

test("a subject tag matches a brief that uses other words for it", () => {
  assert.deepEqual(ids({ text: "Casino resort guests", verticals: ["media-entertainment"], tags: ["gambling"] }), ["casino"]);
});

test("a shared vertical about something else is listed, not suggested", () => {
  const result = offered({ text: "Streaming subscribers", verticals: ["media-entertainment"] });
  assert.deepEqual(result.suggested, []);
  assert.deepEqual(result.sameVertical, ["casino"]);
});

test("a video game brand sharing the casino's vertical and the word gaming is still not offered it", () => {
  const result = offered({ advertiserName: "Razer", text: "Gaming laptops for gamers", verticals: ["technology-software", "media-entertainment"] });
  assert.deepEqual([result.suggested, result.sameVertical], [[], ["casino"]]);
});

test("research without subject tags is matched on its topic", () => {
  assert.deepEqual(ids({ text: "Regional fiber provider", verticals: ["telecommunications"] }, [fiber({ tags: ["competitive spend"] })]), ["fiber"]);
});

test("a kind of data every brief wants does not earn a suggestion", () => {
  assert.deepEqual(ids({ text: "Competitive spend and market size", verticals: ["media-entertainment"], tags: ["market size"] }), []);
});

test("research for one advertiser, unconfirmed, unapproved or the brief's own is never suggested", () => {
  const fits = { text: "Fiber internet", geography: "Boston, MA", verticals: ["telecommunications"] };
  assert.deepEqual(ids(fits, [fiber({ audience: "advertiser" })]), []);
  assert.deepEqual(ids(fits, [fiber({ audience: undefined })]), [], "made for someone and never widened");
  assert.deepEqual(ids(fits, [fiber({ labelsConfirmedAt: undefined })]), []);
  assert.deepEqual(ids(fits, [fiber({ factCounts: { pending: 9, approved: 0, rejected: 0 } })]), []);
  assert.deepEqual(ids({ ...fits, advertiserName: "Gateway Fiber" }), []);
});

test("research for any advertiser is suggested where it covers the brief's market, and not for a national one", () => {
  assert.deepEqual(ids({ text: "Beauty", geography: "Boston, MA", verticals: ["retail"] }, [census()]), ["census"]);
  assert.deepEqual(ids({ text: "Beauty", verticals: ["retail"] }, [census()]), []);
  assert.deepEqual(ids({ text: "Beauty", geography: "United States", verticals: ["retail"] }, [summary({ audience: "any", markets: ["United States"] })]), []);
});

test("two leftovers labelled Other are not a match", () => {
  const result = offered({ text: "Fiber internet", verticals: ["other"] }, [fiber({ verticals: ["other"] })]);
  assert.deepEqual(result, { suggested: [], sameVertical: [] });
});

test("research made for someone is theirs alone until a person widens it", () => {
  assert.equal(audienceOf(summary({ advertiserName: "Acme" })), "advertiser");
  assert.equal(audienceOf(summary()), undefined);
  assert.equal(normalizeLabels({ audience: "advertiser" }, { advertiserName: "", verticals: DEFAULT_VERTICALS }).audience, undefined);
  assert.match(labelProblem(summary({ audience: "vertical", verticals: [] }))!, /vertical/);
});

test("tags differing only in case or spacing are one tag", () => {
  assert.deepEqual(normalizeTags(["Media Habits", " media  habits", "#Gambling", "", 5]), ["media habits", "gambling"]);
  assert.equal(tagsInUse([{ tags: ["b"] }, { tags: ["a", "b"] }])[0], "b");
});

test("editing the list renames in place, retires what is missing and always keeps Other", () => {
  const edited = normalizeVerticalList([{ id: "qsr", name: "Restaurants", hint: "" }, { id: "", name: "Pets", hint: "Food and vets" }, { id: "", name: "pets" }, { id: "other", name: "Other", retired: true }], DEFAULT_VERTICALS);
  assert.equal(edited.find((v) => v.id === "qsr")?.name, "Restaurants");
  assert.equal(edited.filter((v) => v.name.toLowerCase() === "pets").length, 1);
  assert.equal(edited.find((v) => v.id === "automotive")?.retired, true);
  assert.equal(edited.find((v) => v.id === "other")?.retired, undefined);
  assert.equal(normalizeVerticalList([{ id: "", name: "QSR" }], [{ id: "qsr", name: "Restaurants", hint: "" }])[0].id, "qsr-2", "a new vertical never takes a renamed one's id");
});

test("filters combine, and each choice counts what it would show", () => {
  const library = [fiber(), casino(), census(), fiber({ id: "new", labelsConfirmedAt: undefined })];
  assert.deepEqual(filterLibrary(library, { ...NO_FILTER, vertical: "telecommunications", status: "labels" }).map((d) => d.id), ["new"]);
  assert.deepEqual(filterLibrary(library, { ...NO_FILTER, market: "boston" }).map((d) => d.id), ["fiber", "census", "new"], "a market is one market however the file names it");
  assert.deepEqual(filterLibrary(library, { ...NO_FILTER, query: "telecomm" }, DEFAULT_VERTICALS).length, 2);
  const options = filterOptions(library, { ...NO_FILTER, vertical: "telecommunications" }, DEFAULT_VERTICALS);
  assert.deepEqual(options.tag.map((o) => [o.value, o.count]), [["competitive spend", 2], ["home internet", 2]]);
  assert.equal(options.vertical.length, 2, "the other verticals stay available to switch to");
});

test("AI labels keep only what the library knows", () => {
  const [proposal] = normalizeLabelSuggestions({ datasets: [{ ref: "[D1]", audience: "vertical", verticals: ["telecommunications", "made-up"], tags: ["Fiber"] }] }, [fiber()], DEFAULT_VERTICALS);
  assert.deepEqual(proposal, { id: "fiber", audience: "vertical", verticals: ["telecommunications"], tags: ["fiber"] });
  assert.deepEqual(normalizeBriefLabels({ verticals: ["retail", "ecommerce", "cpg"], tags: ["gambling", "invented"] }, DEFAULT_VERTICALS, ["gambling"]), { verticals: ["retail", "ecommerce"], tags: ["gambling"] });
});

test("an upload's proposed labels are read, and the reader is given the verticals", () => {
  const read = normalizeExtraction({ title: "x", audience: "any", verticals: ["retail"], tags: ["Demographics"], facts: [] }, [{ fileName: "a.pdf", role: "source" }], () => "1");
  assert.deepEqual(read.labels, { audience: "any", verticals: ["retail"], tags: ["demographics"] });
  assert.match(extractionInstructions([], null), /- retail: Retail/);
});

test("labels are confirmed only by a save that says so, and other edits keep them", () => {
  const existing = { ...fiber({ labelsConfirmedAt: undefined }), files: [], facts: [] } as ResearchDataset;
  assert.equal(applyDatasetEdit(existing, { title: "New" }, "Ana", "now").labelsConfirmedAt, undefined);
  const confirmed = applyDatasetEdit(existing, { confirmLabels: true, tags: ["Fiber"] }, "Ana", "now");
  assert.deepEqual([confirmed.labelsConfirmedBy, confirmed.tags, confirmed.verticals], ["Ana", ["fiber"], ["telecommunications"]]);
  const later = applyDatasetEdit({ ...existing, ...confirmed }, { title: "Later" }, "Ben", "later");
  assert.deepEqual([later.labelsConfirmedBy, later.audience], ["Ana", "vertical"]);
  assert.equal(applyDatasetEdit({ ...existing, ...confirmed }, { verticals: [] }, "Ben", "later").labelsConfirmedAt, undefined, "incomplete labels are unconfirmed again");
  assert.equal(applyDatasetEdit(existing, { confirmLabels: true, verticals: [] }, "Ana", "now").labelsConfirmedAt, undefined);
});
