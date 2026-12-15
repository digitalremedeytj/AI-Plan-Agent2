// How old partner research is, and what the library lacks. Age never blocks use: an older survey
// beats no survey, so it is shown, ranks behind newer research, and the planner decides.
//
// Internal only, and pure: shared by the server and the library screens.

import { OTHER_VERTICAL, audienceOf, needsLabels, type Vertical } from "./datasetLabels";
import { clientPeriod, type PartnerProviderId, type ResearchDatasetSummary } from "./partnerData";

// --- freshness ------------------------------------------------------------------------

/** Months after its period ends that a partner's data is worth replacing. Our own starting points, not the partners' rules. */
export const STALE_AFTER_MONTHS: Record<PartnerProviderId, number> = { mediaradar: 12, gwi: 18, resonate: 18, statista: 24, census: 36, other: 24 };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_NAME = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const YEAR = "(?:19|20)\\d\\d";
const SEASONS: Record<string, number> = { spring: 5, summer: 8, fall: 11, autumn: 11, winter: 12 };

const monthKey = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}`;
export const isPeriodEnd = (value: unknown): value is string => typeof value === "string" && /^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(value);

/**
 * The month a period ends ("2026-07" from "Sep 2025 - Jul 2026"), or null when it does not say. A
 * bare year ends in December. The latest date named wins, except years still to come: "2025, with
 * forecasts to 2030" was measured in 2025.
 */
export function parsePeriodEnd(period: string | undefined, now = new Date()): string | null {
  let rest = clientPeriod(period).toLowerCase();
  const found: Array<[number, number]> = [];
  // Each form is taken out as it is read, so "Jul 2026" is not read again as all of 2026.
  const take = (pattern: string, read: (m: string[]) => [number, number]) => {
    rest = rest.replace(new RegExp(pattern, "g"), (...args) => {
      found.push(read(args.filter((a) => typeof a === "string" || a === undefined) as string[]));
      return " ";
    });
  };
  take(`\\b(${YEAR})-(0[1-9]|1[0-2])(?:-\\d\\d)?\\b`, (m) => [Number(m[1]), Number(m[2])]);
  take(`\\b(0?[1-9]|1[0-2])/(?:\\d{1,2}/)?(${YEAR})\\b`, (m) => [Number(m[2]), Number(m[1])]);
  take(`\\b(${MONTH_NAME})\\b\\.?,?\\s*(?:\\d{1,2}(?:st|nd|rd|th)?,?\\s+)?(${YEAR})\\b`, (m) => [Number(m[2]), MONTHS.indexOf(m[1].slice(0, 3)) + 1]);
  take(`\\bq([1-4])\\s*,?\\s*(?:fy\\s*)?(${YEAR})\\b`, (m) => [Number(m[2]), Number(m[1]) * 3]);
  take(`\\b(${YEAR})\\s*q([1-4])\\b`, (m) => [Number(m[1]), Number(m[2]) * 3]);
  take(`\\bh([12])\\s*,?\\s*(${YEAR})\\b`, (m) => [Number(m[2]), Number(m[1]) * 6]);
  take(`\\b(spring|summer|fall|autumn|winter)\\s+(?:of\\s+)?(${YEAR})\\b`, (m) => [Number(m[2]), SEASONS[m[1]]]);
  // "2023-24" and "2023/24": the short second year.
  take(`\\b(20)(\\d\\d)\\s*[-–/]\\s*(\\d\\d)\\b(?!\\d)`, (m) => [Number(m[3]) > Number(m[2]) ? 2000 + Number(m[3]) : 2000 + Number(m[2]), 12]);
  take(`(?:\\b|fy|cy)(${YEAR})\\b`, (m) => [Number(m[1]), 12]);
  const past = found.filter(([year]) => year <= now.getFullYear());
  if (past.length === 0) return null;
  return past.map(([y, m]) => monthKey(y, m)).sort().pop()!;
}

export type FreshnessState = "current" | "old" | "unknown";
export interface Freshness {
  state: FreshnessState;
  /** The month the data ends, e.g. "2026-07". */
  end: string | null;
}

type Dated = Pick<ResearchDatasetSummary, "provider" | "period" | "periodEnd">;

/** The month its data ends: what a reviewer set, else what its period says. */
export const periodEndOf = (dataset: Dated, now = new Date()) => (isPeriodEnd(dataset.periodEnd) ? dataset.periodEnd : parsePeriodEnd(dataset.period, now));

export function freshnessOf(dataset: Dated, now = new Date()): Freshness {
  const end = periodEndOf(dataset, now);
  if (!end) return { state: "unknown", end: null };
  const [year, month] = end.split("-").map(Number);
  const age = (now.getFullYear() - year) * 12 + now.getMonth() + 1 - month;
  return { state: age > STALE_AFTER_MONTHS[dataset.provider] ? "old" : "current", end };
}

export const FRESHNESS_LABELS: Record<Exclude<FreshnessState, "current">, string> = { old: "May be out of date", unknown: "Date unknown" };

/** "Jul 2026" from "2026-07". */
export function monthLabel(key: string): string {
  const [year, month] = key.split("-").map(Number);
  const name = MONTHS[month - 1] ?? "";
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${year}`;
}

/** Newer data first; undated last. Stable, so equals keep the order they came in. */
export function newestFirst<T extends Dated>(datasets: T[], now = new Date()): T[] {
  return [...datasets].sort((a, b) => (periodEndOf(b, now) ?? "").localeCompare(periodEndOf(a, now) ?? ""));
}

// --- coverage -------------------------------------------------------------------------

export type CoverageKind = "spend" | "audience" | "market";
export const COVERAGE_KINDS: Array<{ id: CoverageKind; label: string; tags: string[] }> = [
  { id: "spend", label: "Competitive spend", tags: ["competitive spend"] },
  { id: "audience", label: "Audience", tags: ["demographics", "media habits", "purchase behavior", "life stage", "values & motivations", "internet & devices"] },
  { id: "market", label: "Market size", tags: ["market size"] },
];

/** "single": the only research is for one advertiser, so it helps nobody else. */
export type CoverageState = FreshnessState | "single" | "none";
export interface CoverageCell {
  state: CoverageState;
  /** The research behind it, best first. */
  datasets: Array<{ id: string; title: string }>;
}
export interface CoverageRow {
  /** Empty for research useful to any advertiser. */
  vertical: string;
  name: string;
  plans: number;
  cells: Record<CoverageKind, CoverageCell>;
}

/** Research that can back other advertisers' plans: reviewed, labelled, and not one client's alone. */
const isShared = (d: ResearchDatasetSummary) => isReady(d) && audienceOf(d) !== "advertiser";
const isReady = (d: ResearchDatasetSummary) => !d.archived && !needsLabels(d) && d.factCounts.approved > 0;

const STATE_RANK: Record<CoverageState, number> = { current: 0, unknown: 1, old: 2, single: 3, none: 4 };

function cellFor(datasets: ResearchDatasetSummary[], now: Date): CoverageCell {
  const stateOf = (d: ResearchDatasetSummary): CoverageState => (audienceOf(d) === "advertiser" ? "single" : freshnessOf(d, now).state);
  const ranked = newestFirst(datasets, now).map((d) => ({ d, state: stateOf(d) })).sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state]);
  return { state: ranked[0]?.state ?? "none", datasets: ranked.map(({ d }) => ({ id: d.id, title: d.title })) };
}

/** What the library holds for each vertical, the verticals planned for most first. */
export function coverage(datasets: ResearchDatasetSummary[], verticals: Vertical[], plans: Record<string, number>, now = new Date()): CoverageRow[] {
  const ready = datasets.filter(isReady);
  const row = (vertical: string, name: string, members: ResearchDatasetSummary[]): CoverageRow => ({
    vertical,
    name,
    plans: plans[vertical] ?? 0,
    cells: Object.fromEntries(COVERAGE_KINDS.map((kind) => [kind.id, cellFor(members.filter((d) => (d.tags ?? []).some((t) => kind.tags.includes(t))), now)])) as CoverageRow["cells"],
  });
  const rows = verticals
    .filter((v) => v.id !== OTHER_VERTICAL && (!v.retired || (plans[v.id] ?? 0) > 0))
    .map((v) => row(v.id, v.name, ready.filter((d) => audienceOf(d) !== "any" && (d.verticals ?? []).includes(v.id))))
    .sort((a, b) => b.plans - a.plans || a.name.localeCompare(b.name));
  const general = ready.filter((d) => audienceOf(d) === "any");
  return general.length > 0 ? [row("", "Any advertiser", general), ...rows] : rows;
}

export const COVERAGE_DAYS = 90;

/** Plans made in the last 90 days, by vertical. A plan in two verticals counts for both. */
export function plansByVertical(plans: Array<{ createdAt: string; verticals?: string[] }>, now = new Date()): { plans: Record<string, number>; noVertical: number } {
  const since = new Date(now.getTime() - COVERAGE_DAYS * 86_400_000).toISOString();
  const counts: Record<string, number> = {};
  let noVertical = 0;
  for (const plan of plans) {
    if (plan.createdAt < since) continue;
    const ids = new Set(plan.verticals ?? []);
    if (ids.size === 0) noVertical++;
    for (const id of ids) counts[id] = (counts[id] ?? 0) + 1;
  }
  return { plans: counts, noVertical };
}

export interface BriefGap {
  /** Verticals with no research other advertisers may use. */
  verticals: string[];
  /** Some exists, but for one other advertiser only. */
  single: boolean;
}

/** What to tell a planner when the library has nothing for the brief's verticals, or null. */
export function briefGap(datasets: ResearchDatasetSummary[], verticals: string[]): BriefGap | null {
  const asked = verticals.filter((id) => id !== OTHER_VERTICAL);
  const inVertical = (id: string) => datasets.filter((d) => isReady(d) && (d.verticals ?? []).includes(id));
  if (asked.length === 0 || asked.some((id) => inVertical(id).some(isShared))) return null;
  return { verticals: asked, single: asked.some((id) => inVertical(id).length > 0) };
}
