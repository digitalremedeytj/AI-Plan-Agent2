import assert from "node:assert/strict";
import test from "node:test";
import { indexPeople, withCanonicalActors, type Person } from "../people/people";
import { DEFAULT_DASHBOARD_CONFIG, SHARE_VIEWER_ACTOR, type UsageEvent } from "../storage/types";
import { buildDashboard } from "./dashboard";
import { buildDailyExport, datesBetween, denverDate, parseExportDate } from "./dailyExport";

let seq = 0;
const ev = (at: string, actor: string, action: string, extra: Partial<UsageEvent> = {}): UsageEvent => ({ id: `e${++seq}`, at, actor, action, ...extra });
const gen = (at: string, actor: string, extra: Partial<UsageEvent> = {}) => ev(at, actor, "plan_generate", { ok: true, ...extra });

const PEOPLE: Person[] = [
  { email: "Ana.Lopez@digitalremedy.com", displayName: "Ana Lopez", aliases: ["ana", "AL"] },
  { email: "ben@digitalremedy.com", displayName: "Ben", aliases: [] },
  { email: "qa@digitalremedy.com", displayName: "QA Bot", aliases: ["tester"] },
];
const people = indexPeople(PEOPLE);
const NOW = new Date("2026-12-04T15:00:00.000Z");
const exportOf = (events: UsageEvent[], from: string, to: string, config = DEFAULT_DASHBOARD_CONFIG) => buildDailyExport(events, from, to, config, people, NOW);

test("every day in the range is present, with zeros on days nobody used it", () => {
  const out = exportOf([gen("2026-11-11T18:00:00.000Z", "Ana Lopez")], "2026-11-10", "2026-11-12");
  assert.deepEqual(out.days.map((d) => d.date), ["2026-11-10", "2026-11-11", "2026-11-12"]);
  assert.deepEqual(out.days[0], {
    date: "2026-11-10", people: [], units: 0, hoursSaved: 0, uses: 0, successes: 0, failures: 0,
    extra: { budgetPlanned: 0, clientViews: 0, shareLinksCreated: 0, advertisers: 0 },
  });
  assert.equal(out.days[1].units, 1);
});

test("the envelope states the standard, product, timezone, unit and the configured hours per plan", () => {
  const out = exportOf([gen("2026-11-11T18:00:00.000Z", "Ana Lopez"), gen("2026-11-11T19:00:00.000Z", "Ben")], "2026-11-11", "2026-11-11", { hoursPerPlan: 1.5, excludedNames: [] });
  assert.equal(out.standard, 1);
  assert.equal(out.product, "ai-plan-agent");
  assert.equal(out.timezone, "America/Denver");
  assert.equal(out.generatedAt, "2026-12-04T15:00:00.000Z");
  assert.deepEqual(out.unit, { name: "plans", label: "Plans generated" });
  assert.equal(out.hoursMethod, "1.5 h per plan generated");
  assert.equal(out.days[0].hoursSaved, 3);
});

test("days are Denver days: 11pm Mountain lands on that date, not the next UTC one, on both sides of DST", () => {
  // 2026-03-08 is the spring-forward day; 2026-11-01 the fall-back day.
  assert.equal(denverDate("2026-11-12T06:30:00.000Z"), "2026-11-11"); // MST, 11:30pm
  assert.equal(denverDate("2026-11-12T07:00:00.000Z"), "2026-11-12"); // MST midnight
  assert.equal(denverDate("2026-07-15T05:59:00.000Z"), "2026-07-14"); // MDT, 11:59pm
  assert.equal(denverDate("2026-07-15T06:00:00.000Z"), "2026-07-15"); // MDT midnight
  assert.deepEqual(datesBetween("2026-03-07", "2026-03-09"), ["2026-03-07", "2026-03-08", "2026-03-09"]);
  assert.deepEqual(datesBetween("2026-10-31", "2026-11-02"), ["2026-10-31", "2026-11-01", "2026-11-02"]);

  const out = exportOf([gen("2026-11-12T06:30:00.000Z", "Ana Lopez"), gen("2026-11-12T07:00:00.000Z", "Ana Lopez")], "2026-11-11", "2026-11-12");
  assert.deepEqual(out.days.map((d) => d.units), [1, 1]);
});

test("old typed names map to the person's lowercase work email, and names nobody claims count but are not people", () => {
  const out = exportOf([
    gen("2026-11-11T18:00:00.000Z", "ana"),
    ev("2026-11-11T18:10:00.000Z", "AL", "export", { detail: "pdf" }),
    ev("2026-11-11T18:20:00.000Z", "ben", "scout_chat"),
    gen("2026-11-11T18:30:00.000Z", "Legacy Typed Name"),
  ], "2026-11-11", "2026-11-11");
  const [day] = out.days;
  assert.deepEqual(day.people, ["ana.lopez@digitalremedy.com", "ben@digitalremedy.com"]);
  assert.equal(day.units, 2);
  assert.equal(day.uses, 4);
});

test("excluded names are dropped from every number, by any of the person's names", () => {
  const out = exportOf([
    gen("2026-11-11T18:00:00.000Z", "tester", { budget: 10_000, advertiserName: "Test Co" }),
    ev("2026-11-11T18:10:00.000Z", "QA Bot", "share_create", { planId: "p9" }),
    gen("2026-11-11T19:00:00.000Z", "Ben"),
  ], "2026-11-11", "2026-11-11", { hoursPerPlan: 1, excludedNames: ["QA bot"] });
  const [day] = out.days;
  assert.deepEqual(day.people, ["ben@digitalremedy.com"]);
  assert.equal(day.units, 1);
  assert.equal(day.uses, 1);
  assert.equal(day.extra.budgetPlanned, 0);
  assert.equal(day.extra.shareLinksCreated, 0);
  assert.equal(day.extra.advertisers, 0);
});

test("sign-ins, settings, plan opens and client views are not uses, and do not make someone active", () => {
  const out = exportOf([
    ev("2026-11-11T18:00:00.000Z", "Ben", "login"),
    ev("2026-11-11T18:01:00.000Z", "Ben", "settings_save"),
    ev("2026-11-11T18:02:00.000Z", "Ben", "plan_open"),
    ev("2026-11-11T18:03:00.000Z", "Ben", "share_view", { detail: "staff_preview", planId: "p1" }),
    ev("2026-11-11T18:04:00.000Z", SHARE_VIEWER_ACTOR, "share_view", { planId: "p1" }),
  ], "2026-11-11", "2026-11-11");
  const [day] = out.days;
  assert.equal(day.uses, 0);
  assert.deepEqual(day.people, []);
  assert.equal(day.extra.clientViews, 1, "a planner previewing their own link is not a client view");
});

test("failed runs are uses and failures, never plans", () => {
  const out = exportOf([
    gen("2026-11-11T18:00:00.000Z", "Ben"),
    gen("2026-11-11T18:30:00.000Z", "Ben", { ok: false }),
  ], "2026-11-11", "2026-11-11");
  const [day] = out.days;
  assert.deepEqual({ units: day.units, successes: day.successes, failures: day.failures, uses: day.uses }, { units: 1, successes: 1, failures: 1, uses: 2 });
});

test("over a fixture, the days add up to the dashboard's own totals for the same Denver period", () => {
  const events = [
    // A re-run before the range keeps the first morning's run from adding budget again.
    gen("2026-11-09T22:00:00.000Z", "Ana Lopez", { advertiserName: "Acme", budget: 50_000 }),
    gen("2026-11-10T09:00:00.000Z", "ana", { advertiserName: "acme", budget: 50_000 }),
    gen("2026-11-10T20:00:00.000Z", "Ben", { advertiserName: "Acme", budget: 50_000, planId: "p1" }),
    gen("2026-11-11T05:00:00.000Z", "Ben", { advertiserName: "Acme", budget: 50_000 }), // same brief, 9h later
    gen("2026-11-11T21:00:00.000Z", "Ben", { advertiserName: "Globex", budget: 120_000 }),
    gen("2026-11-12T16:00:00.000Z", "Ben", { advertiserName: "Acme", budget: 50_000 }), // > 24h since Ben's last Acme run
    gen("2026-11-12T17:00:00.000Z", "Ana Lopez", { ok: false }),
    gen("2026-11-12T18:00:00.000Z", "tester", { advertiserName: "Acme", budget: 999 }),
    ev("2026-11-11T10:00:00.000Z", "Ben", "share_create", { planId: "p1" }),
    ev("2026-11-12T10:00:00.000Z", SHARE_VIEWER_ACTOR, "share_view", { planId: "p1" }),
  ];
  const config = { hoursPerPlan: 1, excludedNames: ["tester"] };
  const out = exportOf(events, "2026-11-10", "2026-11-12", config);
  // Denver is UTC-7 in November: 2026-11-10 00:00 MST to 2026-11-12 23:59:59.999 MST.
  const dashboardConfig = { ...config, excludedNames: config.excludedNames.map((n) => people.byName.get(n)?.displayName ?? n) };
  const dashboard = buildDashboard(withCanonicalActors(events, people), "2026-11-10T07:00:00.000Z", "2026-11-13T06:59:59.999Z", dashboardConfig);
  const sum = (pick: (d: (typeof out.days)[number]) => number) => out.days.reduce((n, d) => n + pick(d), 0);

  assert.equal(sum((d) => d.units), dashboard.kpis.plans.value);
  assert.equal(sum((d) => d.extra.budgetPlanned), dashboard.kpis.budget.value);
  assert.equal(sum((d) => d.extra.shareLinksCreated), dashboard.kpis.shareLinks.value);
  assert.equal(sum((d) => d.extra.clientViews), dashboard.kpis.shareViews.value);
  assert.equal(sum((d) => d.successes + d.failures), dashboard.reliability.runs);
  assert.equal(sum((d) => d.failures), dashboard.reliability.failed);
  assert.deepEqual(out.days.map((d) => d.extra.budgetPlanned), [50_000, 120_000, 50_000]);
});

test("only real calendar dates are accepted", () => {
  assert.equal(parseExportDate("2026-11-10"), "2026-11-10");
  assert.equal(parseExportDate("2026-02-30"), null);
  assert.equal(parseExportDate("2026-1-5"), null);
  assert.equal(parseExportDate("2026-11-10T00:00:00Z"), null);
  assert.equal(parseExportDate(undefined), null);
});
