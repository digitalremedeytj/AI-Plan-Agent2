// "What the data shows": up to three client-ready charts drawn from partner figures.
//
// The same bargain as the competitive landscape: the model chooses which approved figures belong
// together and names them, and code supplies every number. A chart makes a comparison, so code also
// checks the comparison is fair: one upload, one measure, one period, one group of people, one
// question. Points that fail are dropped, and a chart left with fewer than three is not drawn.
// Having no charts is a normal result. Pure: shared by the server and the browser.

import {
  creditForPlan,
  factPeriod,
  scrubForAdvertiser,
  toPlanFigure,
  type PartnerEvidence,
  type PartnerProvider,
  type PartnerProviderId,
  type PlanFigure,
  type ResearchDataset,
  type ResearchFact,
} from "./partnerData";
import { isNationalPlace, placeName, topicWords, type PartnerBrief } from "./factRelevance";
import { competitiveSource, factRefs, formatSpend, refLines } from "./partnerReinforcement";
import { PARTNER_CHARTS_SECTION } from "./partnerSections";

export type PartnerChartKind = "index" | "markets" | "shares";

export interface PartnerChartPoint {
  factId: string;
  label: string;
  value: number;
  /** The figure as shown: "53%", "190", "$15.8B". */
  display: string;
  /** The figure's own sentence, shown on hover and in the table. */
  statement: string;
}

export interface PartnerChart {
  id: string;
  kind: PartnerChartKind;
  title: string;
  datasetId: string;
  provider: PartnerProviderId;
  providerLabel: string;
  /** Who was measured and where, read from the figures. */
  scope: string;
  period: string;
  points: PartnerChartPoint[];
  /** Kept on the plan but not shown to the client. */
  hidden?: boolean;
}

export const MAX_CHARTS = 3;
const MIN_POINTS = 3;
const MAX_POINTS = 8;

export const CHART_KIND_LABELS: Record<PartnerChartKind, string> = {
  index: "Your audience vs. average",
  markets: "Market by market",
  shares: "What matters to them",
};

/** The charts a client sees, in the planner's order. */
export function clientCharts(profile: any): PartnerChart[] {
  if (Array.isArray(profile?.hiddenSections) && profile.hiddenSections.includes(PARTNER_CHARTS_SECTION)) return [];
  return (profile?.partnerEvidence?.charts || []).filter((c: PartnerChart) => !c.hidden);
}

// ---- What the model is asked ----

export const CHARTS_SYSTEM_INSTRUCTION = `You choose which of a data partner's figures belong together in a chart for a client's media plan. You never write a number: you point at the numbered figures (F1, F2, ...), and code reads the values from them.

Chart kinds:
- index: index figures for ONE group of people in ONE place against the same baseline. Shows what sets this audience apart from average.
- markets: the SAME measure about the same people, reported for three or more of the plan's markets. One figure per market.
- shares: three or more percentages that are different answers to the SAME question, from ONE group in ONE place. Shows what they care about or do most.

Rules:
1. At most 3 charts, the most useful to this campaign first. An empty list is a good answer: never chart figures only because they exist, and leave out topics that say nothing about this campaign.
2. Each chart has 3 to 8 figures from the same source, measure, period and group. Never put two markets in an index or shares chart.
3. title: 3 to 8 plain words naming the topic, e.g. "What they look for in a provider". No numbers, no claims, no partner names.
4. label: 1 to 5 words naming what that figure measures, using the figure's own words. If the figure says people do NOT do something, the label must say so too. For a markets chart, the label is the market.
5. No two charts may tell the same story.`;

export const chartsSchema = {
  type: "object",
  properties: {
    charts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["index", "markets", "shares"] },
          title: { type: "string" },
          points: { type: "array", items: { type: "object", properties: { figure: { type: "string", description: "A ref like F3." }, label: { type: "string" } }, required: ["figure", "label"] } },
        },
        required: ["kind", "title", "points"],
      },
    },
  },
  required: ["charts"],
};

interface ChartFact {
  fact: ResearchFact;
  dataset: ResearchDataset;
}

/** The figures a chart may use, or null when there are too few to be worth asking about. */
export function chartsInput(datasets: ResearchDataset[], options: { planAdvertiser: string; campaign: string; brief?: PartnerBrief; providers?: PartnerProvider[] }): { input: string; refs: Map<string, ChartFact> } | null {
  // Competitor spend already has its own panel.
  const landscape = competitiveSource(datasets)?.id;
  const refs = factRefs(datasets.filter((d) => d.id !== landscape), options.providers, (f) => f.measure !== "spend" && figureValue(f) !== null, 160, options.brief, options.planAdvertiser);
  if (refs.length < MIN_POINTS) return null;
  return {
    refs: new Map(refs.map((r) => [r.ref, r])),
    input: `${options.campaign}\n\nFIGURES:\n${refLines(refs, options.planAdvertiser)}`,
  };
}

// ---- Reading a figure ----

/** The one number a figure states. Null for a range, a negative or no number: none can be drawn as one bar. */
export function figureValue(fact: Pick<ResearchFact, "figure" | "measure">): number | null {
  const text = fact.figure.trim();
  const numbers = text.match(/\d[\d,]*(?:\.\d+)?/g) ?? [];
  if (numbers.length !== 1 || /[-–−]\s*\$?\s*\d/.test(text)) return null;
  const n = Number(numbers[0].replace(/,/g, ""));
  if (!Number.isFinite(n) || (fact.measure === "share" && n > 100)) return null;
  const unit = text.slice(text.indexOf(numbers[0]) + numbers[0].length).trim().toLowerCase();
  const scale = /^(?:trillion|tn)\b/.test(unit) ? 1e12 : /^(?:billion|bn|b)\b/.test(unit) ? 1e9 : /^(?:million|mm|m)\b/.test(unit) ? 1e6 : /^(?:thousand|k)\b/.test(unit) ? 1e3 : 1;
  return n * scale;
}

const isMoney = (figure: string) => /\$|\busd\b|dollars?\b/i.test(figure);
/** What the number counts, so "$" is never charted beside "%". */
export const unitOf = (figure: string) => isMoney(figure) ? "$" : /%|percent/i.test(figure) ? "%" : figure.toLowerCase().replace(/[\d,.]+/g, "").replace(/\b(?:trillion|billion|million|thousand|tn|bn|mm|[bmk])\b/g, "").replace(/index/g, "").trim();
const displayOf = (fact: ResearchFact, value: number) =>
  fact.measure === "index" ? String(value) : isMoney(fact.figure) ? value >= 1e10 ? `$${(value / 1e9).toFixed(1)}B` : formatSpend(value) : fact.figure.trim();

// ---- Words ----

/** "renovating" and "renovations" are one word here; "cost" and "cosmetics" are not. */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  let p = 0;
  while (p < a.length && a[p] === b[p]) p++;
  const shorter = Math.min(a.length, b.length);
  return p >= Math.max(3, shorter - 2) && (p >= 4 || shorter >= 5);
}
const has = (words: Iterable<string>, word: string) => [...words].some((w) => sameWord(w, word));

const FILLER = new Set(["the", "and", "for", "with", "who", "are", "was", "were", "their", "than", "that", "from", "any", "all"]);
const tokens = (text: string) => ({
  words: (text.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !FILLER.has(w)),
  numbers: (text.toLowerCase().match(/\d[\d,.]*k?/g) ?? []).map((n) => n.replace(/[,.]+$/, "").replace(/,/g, "")),
});

export const isNegative = (text: string) => /\b(?:not|no|never|without|none|neither|unlikely|unsure|undecided|unaware)\b|n['’]t\b/i.test(text);

/** A statement without its place and its own figure: what was asked and answered. */
function asked(fact: ResearchFact): string {
  let text = fact.statement.replace(fact.figure, " ");
  if (fact.geography) text = text.split(fact.geography).join(" ");
  const place = placeName(fact.geography);
  return place ? text.replace(new RegExp(`(?<!\\w)${place.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\w)`, "gi"), " ") : text;
}
/** The numbers in a figure's sentence other than its own value: "under 35", "next 12 months". */
export function numbersAsked(fact: ResearchFact): string {
  const left = tokens(fact.statement).numbers;
  for (const own of tokens(fact.figure).numbers) if (left.includes(own)) left.splice(left.indexOf(own), 1);
  return left.sort().join("|");
}
const statementWords = (fact: ResearchFact) => {
  const places = topicWords(fact.geography);
  return [...topicWords(asked(fact))].filter((w) => !places.has(w) && w !== "index" && w !== "dma");
};

/** "Residents planning to move; baseline: online adults" -> who, what narrows them, and against whom. */
function groupOf(fact: ResearchFact): { head: string; qualifier: string; baseline: string } {
  const [who = "", ...rest] = fact.population.split(";").map((s) => s.trim());
  const baseline = rest.find((s) => /^baseline/i.test(s))?.replace(/^baseline:?\s*/i, "") ?? "";
  const head = who.split(/\s+(?=(?:who|whose|with|that|of|in|for|from|not|aged?|\w+ing)\b|[$\d])/i)[0].replace(fact.geography, "").trim();
  const places = topicWords(fact.geography);
  const tail = tokens(who.slice(who.indexOf(head) + head.length));
  return { head, qualifier: [...tail.words.filter((w) => ![...places].some((p) => sameWord(p, w)) && w !== "dma"), ...tail.numbers].join(" "), baseline };
}

// ---- The checks ----

interface Candidate extends ChartFact {
  label: string;
  value: number;
}

/** Whether a label names its own figure, and no other figure in the chart better. */
function labelFits(c: Candidate, all: Candidate[]): boolean {
  const label = tokens(c.label);
  if (label.words.length + label.numbers.length === 0) return false;
  const score = (fact: ResearchFact) => {
    const about = tokens(fact.statement);
    const numbers = label.numbers.filter((n) => about.numbers.includes(n)).length;
    return { words: label.words.filter((w) => has(about.words, w)).length, numbers };
  };
  const own = score(c.fact);
  if (own.numbers < label.numbers.length || own.words * 2 < label.words.length) return false;
  // "Switching" on "not considering switching" would say the opposite of the figure.
  if (isNegative(c.fact.statement) !== isNegative(c.label)) return false;
  return all.every((o) => o === c || score(o.fact).words + score(o.fact).numbers <= own.words + own.numbers);
}

/** Answers to one question share most of their wording once the answer itself is set aside. */
function sameQuestion(a: Candidate, b: Candidate): boolean {
  const rest = (c: Candidate) => statementWords(c.fact).filter((w) => !has(tokens(c.label).words, w));
  const [x, y] = [rest(a), rest(b)];
  const shared = x.filter((w) => has(y, w)).length;
  return shared >= 2 && shared * 2 >= x.length && shared * 2 >= y.length;
}

/** The same measure in two markets reads the same but for the place and the number. */
function sameMeasure(a: Candidate, b: Candidate): boolean {
  const [x, y] = [statementWords(a.fact), statementWords(b.fact)];
  const odd = x.filter((w) => !has(y, w)).length + y.filter((w) => !has(x, w)).length;
  const limits = (c: Candidate) => tokens(asked(c.fact)).numbers.sort().join("|");
  return odd <= 1 && limits(a) === limits(b) && isNegative(a.fact.statement) === isNegative(b.fact.statement);
}

const largest = <T,>(groups: T[][]): T[] => groups.reduce((best, g) => (g.length > best.length ? g : best), [] as T[]);

// "Detroit (DMA)" and "Detroit DMA" are both "Detroit"; without the first pattern the brackets stayed.
const placeLabel = (geography: string) => geography.replace(/\s*\(\s*DMA\s*\)|\s*\bDMA\b/i, "").trim();
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * One chart from figures someone chose, or null when they do not make a fair comparison. Unreviewed
 * figures are drawn only in the library (includePending), never on a plan.
 */
export function buildChart(kind: PartnerChartKind, title: string, chosen: Array<ChartFact & { label: string }>, options: { planAdvertiser: string; providers?: PartnerProvider[]; id: string; includePending?: boolean }): PartnerChart | null {
  const seen = new Set<string>();
  let points: Candidate[] = [];
  for (const { fact, dataset, label } of chosen) {
    const value = figureValue(fact);
    const name = kind === "markets" ? placeLabel(fact.geography) : scrubForAdvertiser(label.trim(), dataset.advertiserName, options.planAdvertiser).slice(0, 48);
    // A point about the client this research was made for has no place in another client's plan.
    const aboutOther = scrubForAdvertiser(fact.statement, dataset.advertiserName, options.planAdvertiser) !== fact.statement;
    if (value === null || !name || aboutOther || !(fact.status === "approved" || (options.includePending && fact.status === "pending")) || fact.measure === "spend") continue;
    if (kind === "index" ? fact.measure !== "index" : kind === "shares" ? fact.measure !== "share" : fact.measure === "rank") continue;
    if (kind === "markets" && (isNationalPlace(placeName(fact.geography)) || /portfolio|\ball\b|\btotal\b|combined/i.test(fact.geography))) continue;
    if (seen.has(fact.id) || seen.has(name.toLowerCase())) continue;
    seen.add(fact.id).add(name.toLowerCase());
    points.push({ fact, dataset, label: name, value });
  }
  if (kind !== "markets") points = points.filter((p) => labelFits(p, points));

  const groups = new Map<string, Candidate[]>();
  for (const p of points) {
    const { head, qualifier, baseline } = groupOf(p.fact);
    // "Residents citing cost" with the label "Cost" restates the answer; it is not a narrower group.
    const label = tokens(p.label);
    const q = tokens(qualifier);
    const restates = kind !== "markets" && (q.words.some((w) => has(label.words, w)) || q.numbers.some((n) => label.numbers.includes(n)));
    const key = [p.dataset.id, p.fact.measure, unitOf(p.fact.figure), factPeriod(p.fact, p.dataset), head, restates ? "" : qualifier, baseline, kind === "markets" ? "" : p.fact.geography].join("\u0000").toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  points = largest([...groups.values()]);
  if (kind !== "index") points = largest(points.map((a) => points.filter((b) => a === b || (kind === "shares" ? sameQuestion(a, b) : sameMeasure(a, b)))));
  if (points.length < MIN_POINTS) return null;
  points = points.sort((a, b) => b.value - a.value).slice(0, MAX_POINTS);

  const { fact, dataset } = points[0];
  const scrub = (s: string) => scrubForAdvertiser(s, dataset.advertiserName, options.planAdvertiser);
  const { head, qualifier, baseline } = groupOf(fact);
  const narrowed = qualifier && points.every((p) => groupOf(p.fact).qualifier === qualifier);
  const who = capital(narrowed ? fact.population.split(";")[0].replace(new RegExp(`\\s+(?:of|in) the ${fact.geography.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`), "").trim() : head);
  return {
    id: options.id,
    kind,
    title: chartTitle(kind, scrub(title.trim()), points),
    datasetId: dataset.id,
    provider: dataset.provider,
    providerLabel: creditForPlan(dataset, options.planAdvertiser, options.providers),
    scope: scrub([[who, kind === "markets" ? "" : placeLabel(fact.geography)].filter(Boolean).join(", "), baseline && kind === "index" ? `compared with the ${baseline.replace(/^the /i, "")}` : ""].filter(Boolean).join(", ")),
    period: scrub(factPeriod(fact, dataset)),
    points: points.map((p) => ({ factId: p.fact.id, label: p.label, value: p.value, display: displayOf(p.fact, p.value), statement: scrub(p.fact.statement) })),
  };
}

/** The model's title, unless it states a number or drops a "not" the figures carry. */
function chartTitle(kind: PartnerChartKind, title: string, points: Candidate[]): string {
  const { numbers, words } = tokens(title);
  const backed = numbers.every((n) => points.every((p) => tokens(asked(p.fact)).numbers.includes(n)));
  const reversed = kind === "markets" && isNegative(points[0].fact.statement) !== isNegative(title);
  // A markets chart's title is the only place its measure is named, so it must name it.
  const offTopic = kind === "markets" && !words.some((w) => has(statementWords(points[0].fact), w));
  return title && title.length <= 80 && backed && !reversed && !offTopic ? title : CHART_KIND_LABELS[kind];
}

/** At most three charts, none mostly repeating another. */
function distinct(charts: Array<PartnerChart | null>): PartnerChart[] {
  const out: PartnerChart[] = [];
  for (const chart of charts) {
    if (!chart || out.length >= MAX_CHARTS) continue;
    const used = new Set(out.flatMap((c) => c.points.map((p) => p.factId)));
    if (chart.points.filter((p) => used.has(p.factId)).length * 2 < chart.points.length) out.push(chart);
  }
  return out;
}

const KINDS = new Set(["index", "markets", "shares"]);
const listOf = (value: unknown): any[] => (Array.isArray(value) ? value : []);

/** Turns the model's choices into charts. */
export function normalizeCharts(raw: unknown, refs: Map<string, ChartFact>, options: { planAdvertiser: string; providers?: PartnerProvider[]; newId: () => string }): PartnerChart[] {
  return distinct(listOf((raw as any)?.charts).slice(0, 6).map((c) => KINDS.has(c?.kind) ? buildChart(c.kind, String(c?.title ?? ""), listOf(c?.points).flatMap((p) => {
    const ref = refs.get(String(p?.figure ?? "").trim().toUpperCase());
    return ref ? [{ fact: ref.fact, dataset: ref.dataset, label: String(p?.label ?? "") }] : [];
  }), { ...options, id: options.newId() }) : null));
}

/**
 * Charts sent back to be saved, built again from the figures as they stand now: the browser only says
 * which figures and labels, never a value. A figure rejected since is dropped.
 */
export function verifyCharts(raw: unknown, datasets: ResearchDataset[], planAdvertiser: string, providers?: PartnerProvider[]): PartnerChart[] {
  const facts = new Map<string, ChartFact>(datasets.flatMap((dataset) => dataset.facts.map((fact): [string, ChartFact] => [fact.id, { fact, dataset }])));
  return distinct(listOf(raw).slice(0, MAX_CHARTS).map((c) => KINDS.has(c?.kind) && typeof c?.id === "string" ? buildChart(c.kind, String(c?.title ?? ""), listOf(c?.points).flatMap((p) => {
    const found = facts.get(String(p?.factId ?? ""));
    return found ? [{ ...found, label: String(p?.label ?? "") }] : [];
  }), { planAdvertiser, providers, id: c.id.slice(0, 64) }) : null));
}

/**
 * A plan's own charts after its research is updated. The planner's titles, order and hiding stay, but
 * the values follow the library: a figure rejected since leaves the chart, a corrected one is redrawn.
 */
export function refreshCharts(charts: PartnerChart[], datasets: ResearchDataset[]): PartnerChart[] {
  return charts.flatMap((chart) => {
    const facts = new Map((datasets.find((d) => d.id === chart.datasetId)?.facts ?? []).map((f) => [f.id, f]));
    const points = chart.points.flatMap((p) => {
      const fact = facts.get(p.factId);
      const value = fact?.status === "approved" ? figureValue(fact) : null;
      return fact && value !== null ? [{ ...p, value, display: displayOf(fact, value) }] : [];
    });
    return points.length >= MIN_POINTS ? [{ ...chart, points: points.sort((a, b) => b.value - a.value) }] : [];
  });
}

/** The figures charts show, added to the plan's own list so they are counted as cited like any other. */
export function withChartFigures(evidence: PartnerEvidence, charts: PartnerChart[], datasets: ResearchDataset[], planAdvertiser: string, providers?: PartnerProvider[]): PartnerEvidence {
  if (charts.length === 0) return evidence;
  const have = new Set((evidence.figures || []).map((f) => f.id));
  const wanted = new Set(charts.flatMap((c) => c.points.map((p) => p.factId)).filter((id) => !have.has(id)));
  const added: PlanFigure[] = datasets.flatMap((d) => d.facts.filter((f) => wanted.has(f.id)).map((f) => toPlanFigure(f, d, planAdvertiser, providers)));
  return { ...evidence, charts, figures: [...(evidence.figures || []), ...added] };
}

/** An index as a comparison people read at once: 190 -> "1.9x average". */
export const timesAverage = (index: number) => `${(index / 100).toFixed(index % 10 ? 2 : 1)}x average`;

/** A chart's caption: who, where, when. */
export const chartCaption = (c: PartnerChart) => [c.scope, c.period].filter(Boolean).join(" · ");

/**
 * Where a bar sits, in percent of the plot. An index bar starts at the average (100) and runs left or
 * right from it; every other bar starts at zero, so its length is in proportion to its value.
 */
export function chartGeometry(c: PartnerChart): { average: number | null; bars: Array<{ left: number; width: number; below: boolean }> } {
  const values = c.points.map((p) => p.value);
  if (c.kind !== "index") {
    const max = Math.max(...values, 1e-9);
    return { average: null, bars: values.map((v) => ({ left: 0, width: (v / max) * 100, below: false })) };
  }
  const low = Math.min(100, ...values);
  const high = Math.max(100, ...values);
  const at = (v: number) => ((v - low) / (high - low || 1)) * 100;
  return { average: at(100), bars: values.map((v) => ({ left: Math.min(at(v), at(100)), width: Math.abs(at(v) - at(100)), below: v < 100 })) };
}
