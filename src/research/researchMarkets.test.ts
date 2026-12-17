import test from "node:test";
import assert from "node:assert/strict";
import { marketNamed, marketsQuestion, withMarkets } from "./researchMarkets";
import { geoTargetingFromBrief } from "../planning/reach/briefGeography";
import { NIELSEN_DMAS, US_STATES, parseGeoTextInput } from "../utils/geoReference";
import { clonePlanningSettings, DEFAULT_PLANNING_SETTINGS, displaySettingsOf, validatePlanningSettings } from "../planning/settings";

const SPEND = ["Albany, NY", "Boston, MA", "Detroit, MI", "Fargo, ND", "Milwaukee, WI", "Minot, ND", "Springfield, MA"];
const SURVEY = ["Albany - Schenectady - Troy DMA", "Boston - Manchester DMA", "Detroit DMA", "Fargo - Valley City DMA", "Milwaukee DMA", "Minot - Bismarck - Dickinson DMA", "Springfield - Holyoke DMA"];
const research = (id: string, markets: string[], o: { advertiserKey?: string; approved?: number } = {}) => ({ id, markets, advertiserKey: o.advertiserKey ?? "gateway fiber", factCounts: { approved: o.approved ?? 5, pending: 0, rejected: 0 } });
const NATIONAL = { type: "National" as const, targets: [] };
const ask = (datasets: ReturnType<typeof research>[], geography: any = NATIONAL, answered: string | null = null, advertiserName = "Gateway Fiber") =>
  marketsQuestion(datasets, { advertiserName, researchIds: datasets.map((d) => d.id), geography, answered });
const target = (name: string) => marketNamed(name)?.market.target ?? null;

test("two datasets that write the same seven markets differently give seven choices", () => {
  const q = ask([research("a", SPEND), research("b", SURVEY)])!;
  assert.equal(q.kind, "national");
  assert.deepEqual(q.markets.map((m) => m.target), ["Albany-Schenectady-Troy, NY", "Boston (Manchester), MA", "Detroit, MI", "Fargo-Valley City, ND", "Milwaukee, WI", "Minot-Bismarck-Dickinson, ND", "Springfield-Holyoke, MA"]);
});

test("every market and state in the plan's own list is found by its own name", () => {
  for (const d of NIELSEN_DMAS) assert.equal(target(d.name), d.name);
  for (const s of US_STATES) assert.equal(marketNamed(s.name)?.market.id, s.code);
});

test("a state or a second city settles a name two markets share, and nothing is guessed", () => {
  assert.equal(target("Springfield, MO"), "Springfield, MO");
  assert.equal(target("Portland, ME"), "Portland-Auburn, ME");
  assert.equal(target("Portland, Oregon"), "Portland, OR");
  assert.equal(target("Detroit (DMA)"), "Detroit, MI");
  assert.equal(target("Manchester, NH"), "Boston (Manchester), MA");
  assert.equal(target("New York City"), "New York, NY");
  assert.equal(target("New York DMA"), "New York, NY");
  assert.equal(target("New York"), "New York (NY)");
  for (const unclear of ["Portland", "Albany", "Springfield", "63101", "ZIP 63101", "Boston and Detroit", "Seven-market portfolio", "United States", "Boston, TX", ""]) assert.equal(target(unclear), null, unclear);
});

test("choosing markets sets exactly what picking them by hand would", () => {
  const q = ask([research("a", SPEND)])!;
  const geo = withMarkets(q, [], q.markets.filter((m) => /Boston|Fargo/.test(m.target)).map((m) => m.id));
  assert.deepEqual(geo, { type: "DMA", targets: parseGeoTextInput("506\n724", "DMA").valid });
  assert.deepEqual(geoTargetingFromBrief(geo)!.entries.map((e) => e.id), ["506", "724"]);
  const states = ask([research("a", ["Nevada", "Ohio"])])!;
  assert.deepEqual(withMarkets(states, [], ["NV"]), { type: "State", targets: parseGeoTextInput("Nevada", "State").valid });
  assert.equal(ask([research("a", SPEND)], geo), null, "and it is not asked about them again");
});

test("a plan in other markets is asked whether to add the research's", () => {
  const geography = { type: "DMA", targets: ["Chicago, IL"] };
  const q = ask([research("a", SPEND)], geography)!;
  assert.deepEqual([q.kind, q.adds], ["apart", true]);
  assert.deepEqual(withMarkets(q, geography.targets, ["506"]).targets, ["Chicago, IL", "Boston (Manchester), MA"]);
  assert.equal(ask([research("a", SPEND)], { type: "DMA", targets: ["Chicago, IL", "Detroit, MI"] }), null, "one in common is enough");
});

test("a state plan overlaps research on a market inside it, and never mixes states with markets", () => {
  assert.equal(ask([research("a", ["Detroit DMA"])], { type: "State", targets: ["Michigan (MI)"] }), null);
  const q = ask([research("a", ["Detroit DMA"])], { type: "State", targets: ["Texas (TX)"] })!;
  assert.equal(q.adds, false);
  assert.deepEqual(withMarkets(q, ["Texas (TX)"], ["505"]), { type: "DMA", targets: ["Detroit, MI"] });
});

test("another client's markets do not steer this plan, and nor does research that is not used", () => {
  assert.equal(ask([research("a", SPEND, { advertiserKey: "someone else" })]), null);
  assert.equal(ask([research("a", SPEND)], NATIONAL, null, ""), null);
  assert.ok(ask([research("a", SPEND, { advertiserKey: "" })]), "made for nobody in particular");
  assert.equal(ask([research("a", SPEND, { approved: 0 })]), null);
  assert.equal(marketsQuestion([research("a", SPEND)], { advertiserName: "Gateway Fiber", researchIds: [], geography: NATIONAL }), null);
});

test("a figure for every state is a breakdown of the country, not a set of markets", () => {
  assert.equal(ask([research("a", US_STATES.slice(0, 30).map((s) => s.name), { advertiserKey: "" })]), null);
});

test("it is asked once, until the research or the plan's markets change", () => {
  const { key } = ask([research("a", SPEND)])!;
  assert.equal(ask([research("a", SPEND)], NATIONAL, key), null);
  assert.equal(ask([research("b", [...SURVEY].reverse())], NATIONAL, key), null, "the same markets in another file");
  assert.ok(ask([research("a", [...SPEND, "Chicago, IL"])], NATIONAL, key));
  assert.ok(ask([research("a", SPEND)], { type: "DMA", targets: ["Chicago, IL"] }, key));
});

test("settings saved before this existed ask, and the team's setting today is the one followed", () => {
  const { askResearchMarkets: _new, ...old } = clonePlanningSettings(DEFAULT_PLANNING_SETTINGS);
  assert.equal(validatePlanningSettings(old).settings?.askResearchMarkets, true);
  assert.equal(validatePlanningSettings({ ...old, askResearchMarkets: false }).settings?.askResearchMarkets, false);
  assert.equal(displaySettingsOf({ ...old, askResearchMarkets: false }).askResearchMarkets, false);
  assert.equal(displaySettingsOf(old).askResearchMarkets, true);
});
