// When partner research disagrees with the plan: what a conflict is, what each choice does to a chart,
// and what is held back from a client until a planner has looked.
//
// Two kinds. A chart and a partner measured the same thing and got different values, which code finds
// by comparing them. Or a figure argues against something the plan says, which only a reader can see, so
// the model points at it (partnerConflictFind.ts).
//
// A client must never learn that there was a conflict, reviewed or not. So the record is dropped whole
// in partnerShare.ts, and what is held back here is simply absent.
//
// Pure, and imports no other research module when it runs, so highlights and proof can both use it.

import { PROFILE_CHARTS } from "../qa/generationIntegrity";
import type { ProofTarget } from "./partnerProof";

/** What to do when a partner's numbers and a chart disagree. */
export type NumberChoice = "partner" | "context" | "leave_out";
/** What to do when a figure argues against the plan's words. */
export type StoryChoice = "adjust" | "keep";

export const NUMBER_CHOICES: Array<{ value: NumberChoice; label: string; description: string }> = [
  { value: "partner", label: "Use the partner's figure", description: "The chart shows it, and the text is written to match." },
  { value: "context", label: "Keep ours, show theirs as context", description: "The chart stays as it is. The partner's figure is shown beside it in a lighter note." },
  { value: "leave_out", label: "Keep ours, leave theirs out", description: "The chart stays as it is, and the partner's figure is not used in that section." },
];
export const DEFAULT_CONFLICT_CHOICE: NumberChoice = "partner";
export const conflictChoiceOf = (value: unknown): NumberChoice => NUMBER_CHOICES.find((c) => c.value === value)?.value ?? DEFAULT_CONFLICT_CHOICE;

export interface ChartFigure {
  factId: string;
  /** The brackets it covers. "Under $50k" covers two. */
  labels: string[];
  value: number;
}

export interface TextChange {
  path: string;
  before: string;
  after: string;
}

/** Planners only, every field. */
export interface PartnerConflict {
  id: string;
  kind: "number" | "story";
  /** What decides it, the most telling first. */
  factIds: string[];
  /** The part of the plan it disagrees with, found again the way proof is. */
  target: ProofTarget;
  credit: string;
  /** The partner's own sentence, and who, where and when. */
  statement: string;
  caption: string;
  chart?: {
    id: string;
    /** Every figure the partner has for this chart, not only the ones that differ: they are used together or not at all. */
    figures: ChartFigure[];
    /** The chart before the partner's figures, so a planner can switch back. */
    before: { points: any[]; source?: string };
    /** They cannot be drawn in this chart (they leave no room for the rest), so that choice is not offered. */
    fixed?: boolean;
    /** Using them changes a value from a published source. A planner may; nothing does it for them. */
    published?: boolean;
  };
  /** Why it disagrees. */
  note: string;
  /** What the plan shows now. Null: nothing has been done, and the figure is held back. */
  choice: NumberChoice | StoryChoice | null;
  /** Text rewritten because of it, so a choice can be taken back. */
  texts?: TextChange[];
  reviewedBy?: string;
  reviewedAt?: string;
}

export const choiceFits = (c: PartnerConflict, choice: unknown): choice is NumberChoice | StoryChoice =>
  c.kind === "story" ? choice === "adjust" || choice === "keep" : NUMBER_CHOICES.some((n) => n.value === choice) && !(choice === "partner" && c.chart?.fixed);

// ---- What is held back ----

const conflictsOf = (profile: any): PartnerConflict[] => (Array.isArray(profile?.partnerEvidence?.conflicts) ? profile.partnerEvidence.conflicts : []);

/** Figures that argue against the plan. Until its text takes them into account, nothing sets one in front of a client. */
export function heldEverywhere(profile: any): Set<string> {
  return new Set(conflictsOf(profile).filter((c) => c.kind === "story" && !(c.choice === "adjust" && c.reviewedAt)).flatMap((c) => c.factIds));
}

/** Figures not shown beside a chart they disagree with, by section. Once someone chose to show them as context, they are. */
export function heldBeside(profile: any): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const c of conflictsOf(profile)) {
    if (c.kind !== "number" || (c.choice === "context" && c.reviewedAt)) continue;
    out.set(c.target.section, new Set([...(out.get(c.target.section) ?? []), ...c.factIds, ...(c.chart?.figures ?? []).map((f) => f.factId)]));
  }
  return out;
}

// ---- The chart ----

export const chartSpec = (id: string) => PROFILE_CHARTS.find((c) => c.id === id);
export const pointLabel = (p: any): string => String(p?.range ?? p?.gender ?? p?.bracket ?? p?.domain ?? p?.device ?? "");
const valueOf = (p: any) => Number(p?.value);
const round1 = (n: number) => Math.round(n * 10) / 10;
const sumOf = (points: any[]) => points.reduce((sum, p) => sum + (valueOf(p) || 0), 0);

export const chartPoints = (profile: any, chartId: string): any[] => {
  const spec = chartSpec(chartId);
  const points = spec && profile?.[spec.section]?.[spec.key];
  return Array.isArray(points) ? points : [];
};

/** What our chart says for the brackets a figure covers. */
export const ourValue = (points: any[], labels: string[]) => round1(sumOf(points.filter((p) => labels.includes(pointLabel(p)))));

/** Charts whose values are shares of one whole. The only other one compared is top domains, an index for each site. */
export const SHARE_CHARTS = new Set(["age", "gender", "income", "device"]);

/**
 * The chart with the partner's figures in it, or null when it cannot honestly be drawn. A chart of shares
 * still has to add up, so the rest is scaled to fit. A published value that is moved is no longer what its
 * source said, so it becomes our estimate and loses that credit.
 */
export function withPartnerFigures(chartId: string, points: any[], figures: ChartFigure[], credit: string): any[] | null {
  const covered = figures.flatMap((f) => f.labels);
  if (figures.length === 0 || new Set(covered).size !== covered.length || covered.some((l) => !points.some((p) => pointLabel(p) === l))) return null;
  const shares = SHARE_CHARTS.has(chartId);
  if (!shares && figures.some((f) => f.labels.length > 1)) return null;
  const next = points.map((p) => ({ ...p }));

  for (const f of figures) {
    const own = next.filter((p) => f.labels.includes(pointLabel(p)));
    if (own.length === 1) {
      Object.assign(own[0], { value: f.value, isModeled: false, source: credit, partnerFigureId: f.factId });
      continue;
    }
    // One figure for several brackets: they keep their own shape and add up to it.
    const total = sumOf(own);
    if (total <= 0) return null;
    fit(own, f.value);
    for (const p of own) Object.assign(p, { isModeled: true, source: `ScoutAI estimate, fitted to ${credit}`, partnerFigureId: f.factId });
  }
  if (!shares) return next;

  const rest = next.filter((p) => !covered.includes(pointLabel(p)));
  const left = 100 - figures.reduce((sum, f) => sum + f.value, 0);
  // Everything came from the partner, whose rounding may leave it a little off 100.
  if (rest.length === 0) return Math.abs(left) <= 1 ? next : null;
  if (left < -0.05) return null;
  const total = sumOf(rest);
  if (Math.abs(total - left) <= 0.05) return next;
  if (total <= 0) return null;
  fit(rest, Math.max(0, left));
  for (const p of rest) Object.assign(p, { isModeled: true, source: `ScoutAI estimate, fitted around ${credit}` });
  return next;
}

/** Whether putting these figures in the chart changes a value someone published. */
export const movesPublished = (points: any[], next: any[]): boolean =>
  points.some((p, i) => p?.isModeled !== true && Math.abs(valueOf(p) - valueOf(next[i])) > 0.051);

/** What a conflict starts with: the Settings choice, except that only a person replaces a published figure. */
export const startingChoice = (chart: PartnerConflict["chart"], setting: NumberChoice): NumberChoice =>
  setting === "partner" && (chart?.fixed || chart?.published) ? "context" : setting;

/** Scales points in proportion so they add up exactly. The largest takes the rounding, where it shows least. */
function fit(points: any[], total: number): void {
  const factor = total / sumOf(points);
  for (const p of points) p.value = round1(valueOf(p) * factor);
  const largest = points.reduce((a, b) => (valueOf(b) > valueOf(a) ? b : a));
  largest.value = round1(valueOf(largest) + total - sumOf(points));
}

const sameValues = (a: any[], b: any[]) => a.length === b.length && a.every((p, i) => pointLabel(p) === pointLabel(b[i]) && Math.abs(valueOf(p) - valueOf(b[i])) <= 0.051);

/** The line under a chart that mixes a partner's figures with estimates, or "" for any other. */
export function mixedSource(points: any[]): string {
  const credits = [...new Set(points.filter((p) => p?.partnerFigureId && p.isModeled !== true).map((p) => String(p.source)))];
  const fitted = points.some((p) => p?.partnerFigureId);
  if (!fitted || !points.some((p) => p?.isModeled === true)) return "";
  return credits.length ? `${credits.join(" and ")}; other values are ScoutAI estimates` : String(points.find((p) => p?.partnerFigureId)?.source ?? "");
}

/**
 * Puts the partner's figures in the chart, or takes them out. Returns the conflict with what is needed to
 * go back, or null when the chart can no longer take them. A chart someone has changed since is theirs:
 * going back leaves it alone.
 */
export function applyChartChoice(profile: any, conflict: PartnerConflict, usePartner: boolean): PartnerConflict | null {
  const chart = conflict.chart;
  const spec = chart && chartSpec(chart.id);
  if (!chart || !spec) return null;
  const section = profile[spec.section];
  const current = chartPoints(profile, chart.id);
  const theirs = withPartnerFigures(chart.id, chart.before.points, chart.figures, conflict.credit);
  const inPlace = theirs !== null && sameValues(current, theirs) && current.some((p) => p?.partnerFigureId);
  const hasSource = "chartSource" in (section ?? {});
  if (usePartner) {
    if (inPlace) return conflict;
    const next = withPartnerFigures(chart.id, current, chart.figures, conflict.credit);
    if (!next) return null;
    const before = { points: current, ...(hasSource ? { source: section.chartSource } : {}) };
    section[spec.key] = next;
    if (hasSource) section.chartSource = mixedSource(next) || conflict.credit;
    return { ...conflict, chart: { ...chart, before } };
  }
  if (inPlace) {
    section[spec.key] = chart.before.points;
    if (hasSource && chart.before.source !== undefined) section.chartSource = chart.before.source;
  }
  return conflict;
}

/** For whoever writes the plan's text: figures that must not be stated where the chart says otherwise. */
export function conflictNote(conflicts: PartnerConflict[] | undefined): string {
  const kept = (conflicts ?? []).filter((c) => c.kind === "number" && c.choice !== "partner" && c.chart);
  if (kept.length === 0) return "";
  return `PARTNER FIGURES NOT TO STATE: these measure what a chart in the plan shows and give another value. The plan keeps its chart. Use the chart's values, do not state these figures, and do not mention that they differ.\n${kept.map((c) => `- ${chartSpec(c.chart!.id)!.label}: ${c.statement}`).join("\n")}`;
}
