import { SHARE_VIEWER_ACTOR, type DashboardConfig, type UsageEvent } from "../storage/types";
import { normalizeEmail, withCanonicalActors, type PeopleIndex } from "../people/people";
import { budgetCountingRuns, isClientView, isGenerated } from "./dashboard";
import { toPersonKey } from "./usageSummary";

/**
 * The daily summary Product Analytics pulls from this app (GET /api/analytics/daily), per the
 * hub's Product Metrics Standard, level 2: one row per day, every day in the range.
 *
 * Pure, and built on the leadership dashboard's own rules (dashboard.ts) so a day here and the
 * same day on /dashboard never disagree: a plan is a successful generation run, budget is counted
 * with the same 24-hour dedupe, excluded names are dropped before anything is counted, and old
 * typed names resolve through the people directory first. The hub never re-derives any of this.
 *
 * Two differences from the dashboard, both required by the standard:
 *  - Days are America/Denver days for every viewer, not the viewer's own timezone.
 *  - `people` lists work emails. A name nobody in the directory claims (a team-password sign-in
 *    that was never merged) still counts toward units and uses, but is not a person here.
 */

export const EXPORT_STANDARD = 1;
export const EXPORT_PRODUCT = "ai-plan-agent";
export const EXPORT_TIMEZONE = "America/Denver";
export const EXPORT_MAX_DAYS = 400;

/**
 * Days before `from` the server loads, so a brief re-run on the first morning of the range is
 * recognised as a re-run. The dedupe only looks back 24 hours per step; a month covers any
 * realistic chain of re-runs without reading the whole log on every hourly fetch.
 */
export const BUDGET_LOOKBACK_DAYS = 30;

/**
 * What counts as using the product: things a planner chose to do. Left out on purpose: sign-ins,
 * settings saves, opening or saving a plan, the plan record a run creates (plan_create, already
 * counted as the run), deleting a plan, revoking a link, a planner previewing their own share link,
 * clients' views, and the admins' ScoutAI review questions (about the product, not using it).
 */
export const USE_ACTIONS: ReadonlySet<string> = new Set([
  "plan_generate", // every run, failed ones included: the planner still asked for a plan
  "export",
  "slide_generate",
  "share_create",
  "scout_chat",
  "scout_apply",
  "exec_brief",
  "segments_generate",
  "campaign_recap",
  "qa_audit",
  "media_plan_upload",
  "content_refresh",
  "performance_upload",
  "research_upload",
  "partner_research",
  "partner_conflicts",
]);

export interface DailyExportDay {
  date: string;
  people: string[];
  units: number;
  hoursSaved: number;
  uses: number;
  successes: number;
  failures: number;
  extra: { budgetPlanned: number; clientViews: number; shareLinksCreated: number; advertisers: number };
}

export interface DailyExport {
  standard: number;
  product: string;
  generatedAt: string;
  timezone: string;
  unit: { name: string; label: string };
  hoursMethod: string;
  days: DailyExportDay[];
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar date as YYYY-MM-DD, or null ("2026-02-30" is not one). */
export function parseExportDate(value: unknown): string | null {
  const match = typeof value === "string" ? DATE_RE.exec(value.trim()) : null;
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? match[0] : null;
}

/** Every calendar date from `from` to `to`, inclusive. Plain date arithmetic, so DST cannot skip or repeat a day. */
export function datesBetween(from: string, to: string): string[] {
  const dates: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) dates.push(new Date(t).toISOString().slice(0, 10));
  return dates;
}

const denverFormat = new Intl.DateTimeFormat("en-CA", { timeZone: EXPORT_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" });

/** The America/Denver calendar day an instant falls on; the tz database handles DST. */
export function denverDate(iso: string): string {
  const parts = Object.fromEntries(denverFormat.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** "1 h per plan generated", "0.5 h per plan generated". */
export function hoursMethodText(hoursPerPlan: number): string {
  return `${Number(hoursPerPlan.toFixed(2))} h per plan generated`;
}

export function buildDailyExport(
  rawEvents: UsageEvent[],
  from: string,
  to: string,
  config: DashboardConfig,
  people: PeopleIndex,
  now: Date = new Date(),
): DailyExport {
  // Exactly as the dashboard route prepares its input: actors resolved to the person's current
  // name, and excluding any of a person's names excludes the person.
  const excluded = new Set(config.excludedNames.map((name) => toPersonKey(people.byName.get(toPersonKey(name))?.displayName ?? name)));
  const events = withCanonicalActors(rawEvents, people)
    .filter((e) => !excluded.has(toPersonKey(e.actor)))
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const countedForBudget = budgetCountingRuns(events.filter(isGenerated));
  const hoursPerPlan = Number.isFinite(config.hoursPerPlan) && config.hoursPerPlan >= 0 ? config.hoursPerPlan : 1;

  const days = new Map<string, DailyExportDay & { emails: Set<string>; advertiserKeys: Set<string> }>();
  for (const date of datesBetween(from, to)) {
    days.set(date, {
      date, people: [], units: 0, hoursSaved: 0, uses: 0, successes: 0, failures: 0,
      extra: { budgetPlanned: 0, clientViews: 0, shareLinksCreated: 0, advertisers: 0 },
      emails: new Set(), advertiserKeys: new Set(),
    });
  }

  for (const e of events) {
    const day = days.get(denverDate(e.at));
    if (!day) continue;
    const isStaff = e.actor !== SHARE_VIEWER_ACTOR;
    if (isStaff && USE_ACTIONS.has(e.action)) {
      day.uses += 1;
      const email = people.byName.get(toPersonKey(e.actor))?.email;
      if (email) day.emails.add(normalizeEmail(email));
    }
    if (e.action === "plan_generate") {
      if (e.ok === false) day.failures += 1;
      else day.successes += 1;
    }
    if (isGenerated(e)) {
      day.units += 1;
      if (e.advertiserName?.trim()) day.advertiserKeys.add(toPersonKey(e.advertiserName));
      if (countedForBudget.has(e.id)) day.extra.budgetPlanned += e.budget || 0;
    }
    if (e.action === "share_create") day.extra.shareLinksCreated += 1;
    if (isClientView(e)) day.extra.clientViews += 1;
  }

  return {
    standard: EXPORT_STANDARD,
    product: EXPORT_PRODUCT,
    generatedAt: now.toISOString(),
    timezone: EXPORT_TIMEZONE,
    unit: { name: "plans", label: "Plans generated" },
    hoursMethod: hoursMethodText(hoursPerPlan),
    days: [...days.values()].map(({ emails, advertiserKeys, ...day }) => ({
      ...day,
      people: [...emails].sort(),
      hoursSaved: Math.round(day.units * hoursPerPlan * 100) / 100,
      extra: { ...day.extra, advertisers: advertiserKeys.size },
    })),
  };
}
