import assert from "node:assert/strict";
import test from "node:test";
import { personaSlideFileName, personaSlides, personasOnSlide, segmentsForPersona, slidePersonas } from "./personaSlides";
import { proofPlaces } from "./partnerProof";

const persona = (name: string, extra: Record<string, unknown> = {}) => ({
  name, age: "30-39", income: "$80k", gender: "Balanced", watch: "Hulu", browse: "Reddit", buy: "Target",
  narrative: `${name} want value.`, reach: "CTV reaches them.", avatarUrl: `/api/images/${name}`, sourceType: "ScoutAI", ...extra,
});
const segment = (name: string, personaIndices: number[], tier?: string) => ({ id: name, name, dimension: "Behavioral", justification: "Fits.", personaIndices, tier, source: "ScoutAI" });
const plan = (extra: Record<string, unknown> = {}): any => ({
  personas: [persona("Ava"), persona("Ben"), persona("Cal")],
  segmentRecommendations: [segment("Later", [0], "Experimental"), segment("Middle", [0, 1]), segment("First", [0], "Core")],
  channelStrategy: { mediaPlan: { channels: [{ channelId: "channel.ctv", channelName: "CTV / OTT", allocationPercent: 100 }] } },
  ...extra,
});
const withProof = (profile: any, extra: Record<string, unknown> = {}) => {
  const target = proofPlaces(profile, "team").find((p) => p.kind === "persona")!.target;
  profile.partnerEvidence = { datasets: [], proof: [{ id: "p", target, sentence: "They look for value more than most.", figures: [{ display: "1.4x average", note: "index 140", statement: "S.", caption: "US adults · 2026" }], datasetId: "d", provider: "x", credit: "Partner", factIds: [], shownIds: [], ...extra }] };
  return profile;
};

test("a persona hidden from the client is on no slide, and segments still follow the right personas", () => {
  const p = plan();
  p.personas[0].hiddenFromShare = true;
  const shown = slidePersonas(p);
  assert.deepEqual(shown.map((x) => x.name), ["Ben", "Cal"]);
  assert.deepEqual(shown[0].segments, ["Middle"]);
});

test("a hidden photo is left out rather than replaced with another face", () => {
  const p = plan();
  p.personas[1].avatarHiddenFromShare = true;
  assert.deepEqual(slidePersonas(p).map((x) => Boolean(x.photo)), [true, false, true]);
});

test("sections the planner hid from clients are not exported", () => {
  assert.deepEqual(slidePersonas(plan({ hiddenSections: ["personas"] })), []);
  assert.deepEqual(slidePersonas(plan({ hiddenSections: ["segments"] }))[0].segments, []);
});

test("the strongest segments come first, so they are the ones a small card keeps", () => {
  assert.deepEqual(segmentsForPersona(plan().segmentRecommendations, 0).map((s) => s.name), ["First", "Middle", "Later"]);
});

test("words about media the plan no longer buys stay off the slide", () => {
  const p = plan();
  p.personas[0].reach = "Digital audio reaches them.";
  const [ava] = slidePersonas(p);
  assert.equal(ava.reach, null);
  assert.equal(ava.drives, "Ava want value.");
});

test("an older plan keeps its own paragraph, with nothing invented beside it", () => {
  const p = plan();
  delete p.personas[0].reach;
  const [ava] = slidePersonas(p);
  assert.deepEqual([ava.about, ava.drives, ava.reach], ["Ava want value.", null, null]);
});

test("only partner proof a client would see is on a slide", () => {
  assert.equal(slidePersonas(withProof(plan()))[0].proof[0].sentence, "They look for value more than most.");
  assert.deepEqual(slidePersonas(withProof(plan(), { hidden: true }))[0].proof, []);
  const reworded = withProof(plan());
  reworded.personas[0].buy = "Costco";
  assert.deepEqual(slidePersonas(reworded)[0].proof, []);
});

test("personas are tagged as they are on the plan: expansion only beside an uploaded plan's own", () => {
  const p = plan();
  p.personas[1].sourceType = "User";
  assert.deepEqual(slidePersonas(p).map((x) => x.tag), [null, "Target audience", null]);
  assert.deepEqual(slidePersonas(p, { uploadedPlan: true }).map((x) => x.tag), ["Expansion audience", "Target audience", "Expansion audience"]);
});

test("every persona is on a slide, however many there are", () => {
  const p = plan({ personas: ["A", "B", "C", "D", "E"].map((n) => persona(n)) });
  const shown = slidePersonas(p);
  const specs = personaSlides(shown);
  assert.deepEqual(specs.map((s) => s.kind), ["all-0", "all-1", "persona-0", "persona-1", "persona-2", "persona-3", "persona-4"]);
  assert.deepEqual(personasOnSlide(shown, "all-1").map((x) => x.name), ["E"]);
  assert.deepEqual(personaSlides(shown.slice(0, 1)).map((s) => s.kind), ["persona-0"]);
});

test("slide files are named for the advertiser and the persona", () => {
  const shown = slidePersonas(plan());
  assert.equal(personaSlideFileName("Jinx, Inc.", shown, "persona-1", "png"), "jinx_inc_persona_2_ben_16x9.png");
  assert.equal(personaSlideFileName("", shown, "all", "pdf"), "plan_personas_16x9.pdf");
});
