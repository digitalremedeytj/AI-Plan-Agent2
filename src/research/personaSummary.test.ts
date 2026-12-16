import test from "node:test";
import assert from "node:assert/strict";
import { applyPersonaSummaries, clientReach, hasTwoPartSummary, reachProblem, summariesNeedUpdate } from "./personaSummary";
import { personasForShare } from "./personaVisibility";

const channel = (channelId: string, channelName: string, o: Record<string, any> = {}) => ({ channelId, channelName, allocationPercent: 50, ...o });
const plan = (o: Record<string, any> = {}) => ({
  personas: [{ name: "Busy Parent", narrative: "Old paragraph." }, { name: "Trail Driver", narrative: "Old paragraph." }],
  ctvPublishers: [{ publisher: "Hulu" }, { publisher: "Fox News" }],
  channelStrategy: { mediaPlan: { workingMediaBudget: 100, channels: [channel("channel.ctv", "CTV / OTT"), channel("channel.display", "Programmatic Display", { targetingTactics: [{ displayName: "Site Retargeting" }] })] } },
  ...o,
}) as any;
const drives = "They want to protect a car they plan to keep, but mats that never fit have made them wary.";
const reach = "CTV introduces the brand during family evenings on Hulu, then Display brings them back while they compare.";

test("each persona gets both parts, and the first stays where the rest of the plan reads it", () => {
  const p = plan();
  assert.equal(applyPersonaSummaries(p, { summaries: [{ persona: 0, drives, reach }, { persona: 1, drives, reach: "" }] }), 2);
  assert.equal(p.personas[0].narrative, drives);
  assert.equal(p.personas[0].reach, reach);
  assert.equal(hasTwoPartSummary(p.personas[1]), true, "nothing to say about the plan is still the new form");
});

test("a persona the writer skipped or left blank keeps what it had", () => {
  const p = plan();
  assert.equal(applyPersonaSummaries(p, { summaries: [{ persona: 0, drives: " ", reach }, { persona: 9, drives, reach }] }), 0);
  assert.deepEqual(p.personas, plan().personas);
  assert.equal(applyPersonaSummaries(p, null), 0);
});

test("a sentence about media the plan does not buy, or with an amount in it, is never written", () => {
  for (const bad of ["Online video shows the fit while they compare.", "TikTok clips reach them at lunch.", "Ads on Peacock reach them at night.", "CTV takes 35% of the budget to reach them."]) {
    const p = plan();
    applyPersonaSummaries(p, { summaries: [{ persona: 0, drives, reach: bad }] });
    assert.equal(p.personas[0].reach, "", bad);
    assert.equal(p.personas[0].narrative, drives, "the part about them is still sound");
  }
});

test("removing a media type or publisher hides the sentence that names it, and adding it back returns it", () => {
  const p = plan();
  assert.equal(clientReach({ reach }, p), reach);
  const noDisplay = plan({ channelStrategy: { mediaPlan: { channels: [channel("channel.ctv", "CTV / OTT"), channel("channel.display", "Programmatic Display", { allocationPercent: 0 })] } } });
  assert.match(reachProblem(reach, noDisplay)!, /Display/);
  assert.equal(clientReach({ reach }, noDisplay), "");
  assert.match(reachProblem(reach, plan({ ctvPublishers: [] }))!, /Hulu/);
});

test("ordinary words are not mistaken for media the plan lacks", () => {
  for (const fine of [
    "CTV supports product discovery in the evening while they search for ideas.",
    "Site retargeting brings them back to the mats they viewed.",
    "CTV beside Fox News reaches them over breakfast.",
  ]) assert.equal(reachProblem(fine, plan()), null, fine);
  assert.match(reachProblem("CTV on Fox reaches them.", plan())!, /Fox/, "a publisher is not another whose name contains it");
});

test("a CTV publisher is not a way to reach anyone on a plan that buys no CTV", () => {
  const audioOnly = plan({ channelStrategy: { mediaPlan: { channels: [channel("channel.audio", "Digital Audio")] } } });
  assert.match(reachProblem("Digital audio reaches them at work, and Hulu in the evening.", audioOnly)!, /Hulu/);
});

test("what was removed is gone, whatever other lists in the plan still name it", () => {
  const ctv = channel("channel.ctv", "CTV / OTT", { publishers: [{ displayName: "Hulu" }] });
  assert.match(reachProblem("CTV on Hulu reaches them.", plan({ ctvPublishers: [], channelStrategy: { mediaPlan: { channels: [ctv] } } }))!, /Hulu/);
  const retargeting = channel("channel.display_retargeting", "Display Retargeting", { targetingTactics: [{ displayName: "Sequential Retargeting off CTV / OTT" }] });
  assert.match(reachProblem("CTV introduces the brand.", plan({ channelStrategy: { mediaPlan: { channels: [retargeting] } } }))!, /CTV/);
});

test("display ads that bring people back are retargeting, not a media type the plan lacks", () => {
  const p = plan({ channelStrategy: { mediaPlan: { channels: [channel("channel.display_retargeting", "Display Retargeting")] } } });
  assert.equal(reachProblem("Retargeting uses display ads to bring them back.", p), null);
  assert.match(reachProblem("Display ads introduce the brand.", p)!, /Display/);
});

test("a persona left without its second part is offered new summaries", () => {
  assert.equal(summariesNeedUpdate(plan({ personas: [{ name: "A", narrative: "They want value.", reach: "" }] })), true);
});

test("a budget change alone leaves the summaries as they are", () => {
  const p = plan({ personas: [{ name: "A", narrative: drives, reach }] });
  p.channelStrategy.mediaPlan.channels[0].allocationPercent = 80;
  assert.equal(summariesNeedUpdate(p), false);
});

test("new summaries are offered for an older plan, and when one no longer matches the plan", () => {
  assert.equal(summariesNeedUpdate(plan()), true);
  assert.equal(summariesNeedUpdate(plan({ personas: [{ name: "A", narrative: drives, reach }], ctvPublishers: [] })), true);
  assert.equal(summariesNeedUpdate({ personas: [] }), false);
});

test("a share link does not carry a sentence the plan no longer supports", () => {
  const p = plan({ personas: [{ name: "A", narrative: drives, reach }], ctvPublishers: [] });
  assert.equal(personasForShare(p.personas, p)[0].reach, "");
  assert.equal(personasForShare<any>([{ name: "Old", narrative: "Old paragraph." }], p)[0].reach, undefined, "an older persona is not turned into the new form");
});
