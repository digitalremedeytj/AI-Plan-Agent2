// Finding where partner research disagrees with a plan, showing it to a planner, and asking for the text
// that follows from their choice (partnerConflicts.ts has what a conflict is).
//
// The danger is false conflicts: 47% of a city's households and 18% of a national audience are both true,
// and a window full of those stops being read. So numbers are compared only when the matching step said
// the people are this plan's own audience, code agrees the place is the plan's, and the brackets can be
// read out of the partner's own sentence. Anything less is context. No rule here may name a partner. Pure.

import { collectProse, extractFigures } from "../qa/claimLedger";
import { getAtPath, ownerOfPath, writeProseField } from "../qa/planRemediation";
import { EVIDENCE_RULES } from "../qa/evidenceRules";
import { publisherKey } from "../qa/publisherSelection";
import type { GeoTargeting } from "../types";
import { isNationalPlace, placeName } from "./factRelevance";
import { figureValue } from "./partnerCharts";
import { creditForPlan, factPeriod, scrubForAdvertiser, type PartnerProvider, type ResearchDataset, type ResearchFact } from "./partnerData";
import { applyChartChoice, movesPublished, chartPoints, chartSpec, choiceFits, ourValue, pointLabel, SHARE_CHARTS, withPartnerFigures, type ChartFigure, type NumberChoice, type PartnerConflict, type StoryChoice, type TextChange } from "./partnerConflicts";
import type { ResearchMatch } from "./partnerMatch";
import { findPlace, measuredIn, personaItem, proofPlaces, rebuildProof, type PartnerProof, type ProofPlace, type ProofTarget } from "./partnerProof";
import { sourcesFor, type PlanHighlightsAsk } from "./planHighlights";

/** Less than this is the difference between two good surveys. Starting guesses. */
export const MEANINGFUL_SHARE_GAP = 5;
export const MEANINGFUL_INDEX_GAP = 20;
const MAX_STORY = 3;

const CHART_PLACES: Record<string, string> = { age: "demographics", gender: "demographics", income: "demographics", device: "deviceShare", domains: "domainAffinity" };

export interface ConflictContext {
  planAdvertiser: string;
  providers?: PartnerProvider[];
}

const squash = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();

function factWords(fact: ResearchFact, dataset: ResearchDataset, about: ConflictContext) {
  const scrub = (s: string) => scrubForAdvertiser(s, dataset.advertiserName, about.planAdvertiser);
  return {
    credit: creditForPlan(dataset, about.planAdvertiser, about.providers),
    statement: scrub(fact.statement),
    caption: [fact.population, fact.geography, factPeriod(fact, dataset)].filter(Boolean).map(scrub).join(" · "),
  };
}

// ---- Numbers ----

/** Whether a figure was measured where the plan runs. One market is not the nation, nor one of several. */
export function samePlace(fact: Pick<ResearchFact, "geography">, dataset: Pick<ResearchDataset, "markets">, geo: GeoTargeting | null | undefined): boolean {
  const place = fact.geography.trim();
  if (!geo || geo.scope === "national" || geo.entries.length === 0) {
    return place ? isNationalPlace(placeName(place)) : dataset.markets.length > 0 && dataset.markets.every((m) => isNationalPlace(placeName(m)));
  }
  return geo.entries.length === 1 && measuredIn(place, geo.entries[0]);
}

/** "$25k-$50k" -> 25,000 up to 50,000; "18-24" -> 18 up to 25; "65+" -> 65 and over. */
function bracket(label: string, chartId: string): [number, number] | null {
  const n = amounts(label, chartId);
  if (n.length === 0) return null;
  if (n.length >= 2) return [n[0], chartId === "age" ? n[1] + 1 : n[1]];
  if (/^\s*(?:<|under|less|below|up to)/i.test(label)) return [0, n[0]];
  return /\+|over|more|above/i.test(label) ? [n[0], Infinity] : null;
}

/** Ages as they are; incomes in dollars, with $49,999 read as $50,000. */
function amounts(text: string, chartId: string): number[] {
  if (chartId === "age") return (text.match(/(?<![\d$.,])\d{1,2}(?![\d%.,]\d|\s*(?:%|percent)|\d)/g) ?? []).map(Number);
  return [...text.matchAll(/\$?\s?(\d[\d,]*(?:\.\d+)?)\s*(k\b)?/gi)].map((m) => {
    const value = Number(m[1].replace(/,/g, "")) * (m[2] ? 1000 : 1);
    return Math.round(value / 1000) * 1000;
  }).filter((v) => v >= 1000);
}

const SPELLINGS: Record<string, RegExp> = {
  male: /\b(?:male|men)\b/i,
  female: /\b(?:female|women)\b/i,
  ctv: /\b(?:ctv|connected tvs?|smart tvs?|streaming tvs?|tv sets?|televisions?)\b/i,
  mobile: /\b(?:mobile|smart ?phones?|phones?)\b/i,
  desktop: /\b(?:desktops?|laptops?|computers?|pcs?)\b/i,
  tablet: /\btablets?\b/i,
  console: /\b(?:consoles?|gaming)\b/i,
};

/** Whether a sentence describes exactly this run of brackets. */
function describes(run: Array<[number, number]>, lowest: number, chartId: string, statement: string, strict: boolean): boolean {
  if (run.some((b, i) => i > 0 && b[0] !== run[i - 1][1])) return false;
  const [from, to] = [run[0][0], run[run.length - 1][1]];
  const said = amounts(statement, chartId);
  // "45 and over" must reach the top, or the chart's 45-54 is a smaller group.
  const open = /\d\s*\+|\b(?:and (?:over|older|up|above)|or (?:more|over|older|above))\b|\b(?:over|above|more than|older than)\s+\$?\d/i.test(statement);
  const fromSaid = said.includes(from) || (from === lowest && (!strict || said.length === 1)) || (chartId === "age" && new RegExp(`(?:over|above|older than)\\s+${from - 1}\\b`, "i").test(statement));
  if (to === Infinity) return fromSaid && open && from !== lowest;
  const toSaid = said.includes(to) || (chartId === "age" && said.includes(to - 1));
  // "35 or older" names 35, which is also where "under 35" ends.
  return fromSaid && toSaid && !(open && said.length < 2);
}

/**
 * The chart's own labels for what a figure covers, or null. The partner's sentence decides, so "adults 18
 * to 34" is never set against 18-24 alone. The model's labels only settle a sentence with two ranges in it:
 * matching runs before the charts exist, so it may name brackets this chart does not have.
 */
export function labelsCovered(chartId: string, points: any[], asked: string[], statement: string): string[] | null {
  const key = (s: string) => s.toLowerCase().replace(/[\s,]/g, "").replace(/[–—]/g, "-").replace(/\.(?:com|org|net|tv)$/, "");
  const labels = points.map(pointLabel);
  const found = [...new Set(asked.map((a) => labels.find((l) => key(l) === key(a)
    || Object.values(SPELLINGS).some((re) => chartId === "device" && re.test(l) && re.test(a)))))];
  const covered = found.length > 0 && found.every(Boolean) ? (found as string[]) : null;
  if (chartId === "age" || chartId === "income") {
    const all = labels.map((label) => ({ label, range: bracket(label, chartId)! }));
    if (all.some((b) => !b.range)) return null;
    all.sort((a, b) => a.range[0] - b.range[0]);
    const lowest = all[0].range[0];
    const own = covered && all.filter((b) => covered.includes(b.label));
    if (own && describes(own.map((b) => b.range), lowest, chartId, statement, false)) return own.map((b) => b.label);
    const runs = all.flatMap((_, i) => all.slice(i).map((__, n) => all.slice(i, i + n + 1))).filter((run) => describes(run.map((b) => b.range), lowest, chartId, statement, true));
    return runs.length === 1 ? runs[0].map((b) => b.label) : null;
  }
  if (!covered) return null;
  const named = (l: string) => {
    const spelling = Object.values(SPELLINGS).find((re) => re.test(l));
    return spelling ? spelling.test(statement) : statement.toLowerCase().includes(key(l));
  };
  return covered.every(named) ? covered : null;
}

/**
 * Charts a partner measured too, and got a different answer. One conflict for each chart: the partner's
 * figures for it are used together or not at all, or the chart would mix two surveys.
 */
export function findNumberConflicts(profile: any, datasets: ResearchDataset[], match: Pick<ResearchMatch, "matches"> | null, geo: GeoTargeting | null | undefined, about: ConflictContext): PartnerConflict[] {
  if (!match) return [];
  const sources = sourcesFor(datasets, about.planAdvertiser);
  return Object.keys(CHART_PLACES).flatMap((chartId): PartnerConflict[] => {
    const points = chartPoints(profile, chartId);
    const place = proofPlaces(profile, "team").find((p) => p.key === `${CHART_PLACES[chartId]}/overview`);
    if (points.length === 0 || points.some((p) => p?.partnerFigureId) || !place) return [];
    const shares = SHARE_CHARTS.has(chartId);
    const byDataset = sources.map(({ dataset }) => {
      const used = new Set<string>();
      const figures: ChartFigure[] = [];
      const candidates = match.matches.filter((m) => m.chart?.id === chartId).flatMap((m) => m.factIds.flatMap((id) => {
        const fact = dataset.facts.find((f) => f.id === id);
        const value = fact && fact.measure === (shares ? "share" : "index") && samePlace(fact, dataset, geo) ? figureValue(fact) : null;
        const labels = value === null ? null : labelsCovered(chartId, points, m.chart!.labels, fact!.statement);
        return labels ? [{ factId: id, labels, value: value! }] : [];
      }));
      // The narrowest first: 18-24 and 25-34 say more than 18-34.
      for (const f of candidates.sort((a, b) => a.labels.length - b.labels.length)) {
        if (f.labels.some((l) => used.has(l)) || (!shares && f.labels.length > 1)) continue;
        f.labels.forEach((l) => used.add(l));
        figures.push(f);
      }
      return { dataset, figures };
    }).filter(({ figures }) => figures.length > 0 && (!shares || figures.reduce((sum, f) => sum + f.value, 0) <= 101));
    const best = byDataset.sort((a, b) => b.figures.flatMap((f) => f.labels).length - a.figures.flatMap((f) => f.labels).length)[0];
    if (!best) return [];
    const gap = (f: ChartFigure) => Math.abs(f.value - ourValue(points, f.labels));
    const figures = [...best.figures].sort((a, b) => gap(b) - gap(a));
    if (gap(figures[0]) < (shares ? MEANINGFUL_SHARE_GAP : MEANINGFUL_INDEX_GAP)) return [];
    const lead = best.dataset.facts.find((f) => f.id === figures[0].factId)!;
    const words = factWords(lead, best.dataset, about);
    const source = chartSource(profile, chartId);
    const drawn = withPartnerFigures(chartId, points, figures, words.credit);
    return [{
      id: `chart-${chartId}`,
      kind: "number",
      factIds: figures.filter((f) => gap(f) >= (shares ? MEANINGFUL_SHARE_GAP : MEANINGFUL_INDEX_GAP)).map((f) => f.factId),
      target: place.target,
      ...words,
      chart: { id: chartId, figures, before: { points, ...(source !== undefined ? { source } : {}) }, ...(!drawn ? { fixed: true } : movesPublished(points, drawn) ? { published: true } : {}) },
      note: "",
      choice: null,
    }];
  });
}

const chartSource = (profile: any, chartId: string): string | undefined => profile?.[chartSpec(chartId)!.section]?.chartSource;

/**
 * A plan's conflicts after its research is brought up to date. What someone decided stands while the
 * figures behind it are the same; the rest is asked again.
 */
export function mergeNumberConflicts(previous: PartnerConflict[] | undefined, found: PartnerConflict[], datasets: ResearchDataset[]): PartnerConflict[] {
  const facts = new Map(datasets.flatMap((d) => d.facts.filter((f) => f.status === "approved").map((f) => [f.id, f])));
  const stands = (previous ?? []).filter((c) => c.kind === "number" && c.chart?.figures.every((f) => { const now = facts.get(f.factId); return now && figureValue(now) === f.value; }))
    .filter((c) => c.choice === "partner" || found.some((f) => f.id === c.id && f.chart!.figures.map((x) => x.factId).sort().join() === c.chart!.figures.map((x) => x.factId).sort().join()));
  return [...stands, ...found.filter((f) => !stands.some((s) => s.id === f.id))];
}

// ---- The story ----

export const STORY_CONFLICT_INSTRUCTION = `CONFLICTS. A third, separate task, read only by the planner. Find figures that argue against something a place in PLACES says, so that a client who read both would ask about it. For example: a persona of people switching provider, and a figure saying most people there do not plan to switch.

16. Most plans have none, and an empty list is the usual answer. List at most ${MAX_STORY}, the most serious first.
17. It is a conflict only when both cannot comfortably be true: the figure is about the same behaviour, need or belief the place describes, and people like those it describes. A weak figure is not a conflict: "32% plan to switch" does not argue against a persona of people who plan to switch. Nor is a figure about a different subject, a different group, or what competitors spend. A value that differs from a chart is handled elsewhere, so never list a "chart overview".
18. note: one or two plain sentences for the planner, under 40 words: what the plan says, what the figure found, and why that matters. Name who and where was measured. Do not say what to do.`;

export const storyConflictSchema = {
  type: "array",
  items: {
    type: "object",
    properties: {
      place: { type: "string", description: "A ref like P4." },
      figure: { type: "string", description: "A ref like F3." },
      note: { type: "string" },
    },
    required: ["place", "figure", "note"],
  },
};

const listOf = (value: unknown): any[] => (Array.isArray(value) ? value : []);
const refIn = (value: unknown) => String(value ?? "").replace(/[[\]\s]/g, "").toUpperCase();

function storyConflict(profile: any, place: ProofPlace, factId: string, note: unknown, datasets: ResearchDataset[], about: ConflictContext): PartnerConflict | null {
  const dataset = sourcesFor(datasets, about.planAdvertiser).find((s) => s.dataset.facts.some((f) => f.id === factId))?.dataset;
  const why = squash(note).slice(0, 320);
  // Nothing to reword, such as a market's name: there would be no choice to offer.
  if (!dataset || !why || place.target.item === "overview" || textPaths(profile, place).length === 0) return null;
  const fact = dataset.facts.find((f) => f.id === factId)!;
  if (fact.measure === "spend") return null;
  return { id: `text-${place.key}-${factId}`, kind: "story", factIds: [factId], target: place.target, ...factWords(fact, dataset, about), note: scrubForAdvertiser(why, dataset.advertiserName, about.planAdvertiser), choice: null };
}

export function normalizeStoryConflicts(raw: unknown, ask: Pick<PlanHighlightsAsk, "figures" | "places">, profile: any, datasets: ResearchDataset[], about: ConflictContext): PartnerConflict[] {
  const out: PartnerConflict[] = [];
  for (const item of listOf((raw as any)?.conflicts)) {
    const place = ask.places.get(refIn(item?.place));
    const factId = ask.figures.get(refIn(item?.figure));
    const made = place && factId ? storyConflict(profile, place, factId, item?.note, datasets, about) : null;
    if (made && out.length < MAX_STORY && !out.some((c) => c.target === made.target || c.factIds[0] === factId)) out.push(made);
  }
  return out;
}

/** Story conflicts that have been to the browser and back: trusted for which figure, where and why, and nothing else. */
export function rebuildStoryConflicts(raw: unknown, profile: any, datasets: ResearchDataset[], about: ConflictContext): PartnerConflict[] {
  const places = proofPlaces(profile, "team");
  return listOf(raw).filter((c) => c?.kind === "story" && typeof c.target?.section === "string" && typeof c.target?.item === "string").slice(0, MAX_STORY).flatMap((c) => {
    const place = findPlace(c.target, places);
    return (place && storyConflict(profile, place, String(c.factIds?.[0] ?? ""), c.note, datasets, about)) || [];
  });
}

/** New story conflicts beside every other one. What someone has decided is not asked again. */
export function mergeStoryConflicts(current: PartnerConflict[] | undefined, found: PartnerConflict[]): PartnerConflict[] {
  const kept = (current ?? []).filter((c) => c.kind === "number" || c.reviewedAt);
  const asked = (f: PartnerConflict) => kept.some((c) => c.kind === "story" && c.factIds[0] === f.factIds[0] && c.target.section === f.target.section && c.target.item === f.target.item);
  return [...kept, ...found.filter((f) => !asked(f))];
}

// ---- What the planner sees ----

export interface ShownConflict {
  conflict: PartnerConflict;
  place: ProofPlace;
  title: string;
  /** Each bracket the two differ on, for a chart. `ours` is the plan's own value, whichever is in the chart now. */
  rows: Array<{ label: string; ours: number; theirs: number }>;
  ours: "Our estimate" | "The plan";
}

/** The conflicts whose part of the plan is still there. The rest have nothing left to decide. */
export function shownConflicts(profile: any): ShownConflict[] {
  const list: PartnerConflict[] = profile?.partnerEvidence?.conflicts ?? [];
  if (list.length === 0) return [];
  const places = proofPlaces(profile, "team");
  return list.flatMap((conflict): ShownConflict[] => {
    const place = findPlace(conflict.target, places);
    if (!place) return [];
    const { chart } = conflict;
    if (!chart) return [{ conflict, place, title: place.target.label, rows: [], ours: "The plan" }];
    if (chartPoints(profile, chart.id).length === 0) return [];
    const rows = chart.figures.filter((f) => conflict.factIds.includes(f.factId)).map((f) => ({ label: f.labels.join(" and "), ours: ourValue(chart.before.points, f.labels), theirs: f.value }));
    return [{ conflict, place, title: chartSpec(chart.id)!.label, rows, ours: chart.before.points.every((p) => p?.isModeled === true) ? "Our estimate" : "The plan" }];
  });
}

export const unreviewedConflicts = (profile: any): number => shownConflicts(profile).filter((s) => !s.conflict.reviewedAt).length;

// ---- The text that follows from a choice ----

/** The fields a part of the plan is made of, as far as they are words. */
export function textPaths(profile: any, place: ProofPlace): string[] {
  const [section, item, index] = place.key.split("/");
  const at = (list: any, is: (x: any) => boolean) => (Array.isArray(list) ? list.findIndex(is) : -1);
  const paths = (): string[] => {
    if (section === "intro") return [item];
    if (section === "insights") return item === "takeaway" ? [`takeaways[${index}]`] : [`recommendations[${index}].action`, `recommendations[${index}].why`];
    if (section === "personas") {
      const i = at(profile?.personas, (p) => personaItem(p?.name) === item);
      return ["narrative", "reach", "buy"].map((f) => `personas[${i}].${f}`);
    }
    if (section === "channels") {
      const i = at(profile?.channelStrategy?.mediaPlan?.channels, (c) => c?.channelId === item);
      // A panel someone edited by hand shows their words, and these are not those.
      return profile?.channelStrategy?.channelOverrides?.[item]?.fieldEdits?.gapAddressed ? [] : [`channelStrategy.mediaPlan.channels[${i}].gapAddressed`];
    }
    if (section === "domainAffinity" && item !== "overview") return [`ctvPublishers[${at(profile?.ctvPublishers, (p) => publisherKey(p?.publisher ?? "") === item)}].why`];
    return ({ demographics: ["demographics.overview"], deviceShare: ["deviceTypeIndex.overview"], domainAffinity: ["browserAndReach.overview"] } as Record<string, string[]>)[section] ?? [];
  };
  return paths().filter((p) => ownerOfPath(p) && squash(getAtPath(profile, p)));
}

/** Every field that states one of these percentages. A near miss is harmless: the writer returns only what it changes. */
const stating = (profile: any, values: number[]): string[] =>
  collectProse(profile).filter((f) => ownerOfPath(f.path) && extractFigures(f.text).some((n) => n.unit === "percent" && values.some((v) => Math.abs(v - n.value) <= 0.5))).map((f) => f.path);

export interface TextAsk {
  input: string;
  /** Which conflict each field may be rewritten for. */
  fields: Map<string, string[]>;
  /** Numbers the new text may use besides those already in it. */
  allowed: number[];
  /** Percentages the text should no longer give, and the fields that are about the chart itself. */
  wrong: number[];
  own: Set<string>;
}

/**
 * What to ask for once choices are made, or null when no text is affected. `after` is the profile with the
 * charts as chosen, and only conflicts whose choice is new are asked about.
 */
export function conflictTextAsk(before: any, after: any, chosen: Decision[]): TextAsk | null {
  const places = proofPlaces(after, "team");
  const fields = new Map<string, string[]>();
  const allowed: number[] = [];
  const wrongNow: number[] = [];
  const own = new Set<string>();
  const tasks = chosen.flatMap(({ conflict: c, choice }, i) => {
    const place = findPlace(c.target, places);
    if (!place || choice === "keep") return [];
    const add = (paths: string[]) => { for (const p of paths) fields.set(p, [...(fields.get(p) ?? []), c.id]); return paths; };
    if (c.kind === "story") {
      const paths = add(textPaths(after, place));
      allowed.push(...extractFigures(`${c.statement} ${c.caption}`).map((n) => n.value));
      return paths.length ? [`[${i + 1}] Fields: ${paths.join(", ")}\nA finding these fields must take into account: ${c.statement} (${c.caption}; source: ${c.credit})\nWhy it matters: ${c.note}\nAdjust the message so it is true beside this finding and still makes the case for the plan. For example, if most people are not looking to switch, the message becomes building awareness first. At least one of these fields must change.`] : [];
    }
    const [old, now] = [chartPoints(before, c.chart!.id), chartPoints(after, c.chart!.id)];
    // What the chart said and no longer does, or the partner's value where the chart keeps ours.
    const brackets = [...now.map((p) => [pointLabel(p)]), ...c.chart!.figures.map((f) => f.labels)];
    const wrong = choice === "partner" || old.some((p, j) => p.value !== now[j]?.value)
      ? brackets.filter((l) => Math.abs(ourValue(old, l) - ourValue(now, l)) >= 0.5).map((l) => ourValue(old, l))
      : c.chart!.figures.map((f) => f.value);
    const right = [...now.map((p) => Number(p.value)), ...c.chart!.figures.map((f) => ourValue(now, f.labels))];
    wrongNow.push(...wrong.filter((v) => !right.some((r) => Math.abs(r - v) < 0.1)));
    textPaths(after, place).forEach((p) => own.add(p));
    const paths = add([...new Set([...textPaths(after, place), ...stating(after, wrong)])]);
    const values = now.map((p) => `${pointLabel(p)} ${p.value}`).join(", ");
    allowed.push(...now.map((p) => Number(p.value)), ...c.chart!.figures.flatMap((f) => [f.value, ourValue(now, f.labels)]), ...extractFigures([c.statement, ...now.map(pointLabel)].join("; ")).map((n) => n.value));
    const given = choice === "partner"
      ? `It now uses ${c.credit}'s figures: ${c.statement} Credit ${c.credit} for its own figures only. Every other value in the chart is ScoutAI's estimate, so do not say it came from ${c.credit}${c.chart!.published ? ", or from the published source the text may name for it now" : ""}.`
      : `Do not state this figure anywhere in these fields: ${c.statement}`;
    return paths.length ? [`[${i + 1}] Fields: ${paths.join(", ")}\nThe ${chartSpec(c.chart!.id)!.label} chart reads: ${values}. ${given}\nMake the fields agree with the chart, in numbers and in what they conclude from them.`] : [];
  });
  if (tasks.length === 0) return null;
  const text = Object.fromEntries([...fields.keys()].map((path) => [path, getAtPath(after, path)]));
  return { fields, allowed, wrong: wrongNow, own, input: `WHAT TO DO:\n${tasks.join("\n\n")}\n\nTHE FIELDS AS THEY READ NOW:\n${JSON.stringify(text, null, 1)}` };
}

export const CONFLICT_TEXT_INSTRUCTION = `You are the senior media planner who owns this plan. A few facts behind it have changed. Update the text with the smallest edit that makes it right, in the plan's existing voice.

- Return only fields you change, each as its complete new text: { "path", "value" }. Use only the paths you are given. Leave out a field that is already right.
- The client reads this. Never mention or hint that figures differed, that research disagreed, that an estimate was replaced, or that anything was changed.
- Keep each field about as long as it was.
- Use no number that is not already in the field, in the chart values given, or in the finding given. A finding about one place or group stays about that place or group.
- Do not add or drop media types, personas or publishers.

${EVIDENCE_RULES}`;

export const conflictTextSchema = {
  type: "object",
  properties: { fields: { type: "array", items: { type: "object", properties: { path: { type: "string" }, value: { type: "string" } }, required: ["path", "value"] } } },
  required: ["fields"],
};

const ADMITS = /\b(?:conflict\w*|contradict\w*|disagree\w*|discrepan\w*|inconsisten\w*|at odds|(?:previous|earlier|original|our own) (?:estimate|figure|version)s?|(?:our|scoutai'?s?) estimates?|(?:updated|revised|corrected) (?:figure|estimate|data)s?|differs? from (?:our|the plan))\b/i;

/** Why new text cannot go in front of a client, or null. Also asked of text a planner edits in the window. */
export const admitsConflict = (text: string): boolean => ADMITS.test(text);

/** The model's text, for the fields it was asked about, without any that gives the game away or makes up a number. */
export function normalizeConflictText(raw: unknown, ask: TextAsk, profile: any, onDropped?: (reason: string) => void): TextChange[] {
  const out: TextChange[] = [];
  for (const item of listOf((raw as any)?.fields)) {
    const path = squash(item?.path);
    const after = typeof item?.value === "string" ? item.value.trim() : "";
    const before = getAtPath(profile, path);
    if (!ask.fields.has(path) || typeof before !== "string" || !after || after === before.trim() || out.some((o) => o.path === path)) continue;
    if (admitsConflict(after) && !admitsConflict(before)) { onDropped?.(`${path}: mentions a disagreement`); continue; }
    const known = [...extractFigures(before).map((n) => n.value), ...ask.allowed];
    // "$50k" and "$50,000" are the same amount.
    const made = extractFigures(after).find((n) => !known.flatMap((k) => (n.unit === "money" ? [k, k * 1000, k / 1000] : [k])).some((k) => Math.abs(k - n.value) <= (Number.isInteger(n.value) ? 0.5 : 0.051)));
    if (made) { onDropped?.(`${path}: states ${made.raw}, which it was not given`); continue; }
    out.push({ path, before, after });
  }
  return out;
}

export interface TextToCheck { path: string; text: string; figures: string[] }

/**
 * Fields that still give a figure the chart no longer shows, for the planner to read. The writer may have
 * been right to leave one, since another subject can have the same percentage, so this never blocks a save.
 * "18%" for 18.4 counts only in the chart's own section: elsewhere it is nearly always about something else.
 */
export const textsToCheck = (profile: any, ask: TextAsk): TextToCheck[] => [...ask.fields.keys()].flatMap((path) => {
  const text = getAtPath(profile, path);
  const figures = typeof text !== "string" ? [] : extractFigures(text).filter((n) => n.unit === "percent" && ask.wrong.some((v) => Math.abs(v - n.value) <= (Number.isInteger(n.value) && ask.own.has(path) ? 0.5 : 0.051))).map((n) => n.raw);
  return figures.length ? [{ path, text: text as string, figures: [...new Set(figures)] }] : [];
});

/** Puts back text that was rewritten for a choice now taken back, where nobody has edited it since. */
export function textsToRestore(profile: any, conflict: PartnerConflict): TextChange[] {
  return (conflict.texts ?? []).filter((t) => getAtPath(profile, t.path) === t.after).map((t) => ({ path: t.path, before: t.after, after: t.before }));
}

/** Writes the text a planner accepted. A field someone has edited since they saw it is left alone. */
export function applyConflictTexts(profile: any, raw: unknown): { applied: TextChange[]; stale: string[]; refused: string[] } {
  const out = { applied: [] as TextChange[], stale: [] as string[], refused: [] as string[] };
  for (const t of listOf(raw).slice(0, 40)) {
    const path = squash(t?.path);
    const before = getAtPath(profile, path);
    if (typeof before !== "string" || before !== t?.before) { out.stale.push(path); continue; }
    if (typeof t?.after !== "string" || (admitsConflict(t.after) && !admitsConflict(before))) { out.refused.push(path); continue; }
    const result = writeProseField(profile, path, t.after);
    if (result.ok) out.applied.push({ path, before, after: t.after.trim() });
    else out.refused.push(path);
  }
  return out;
}

// ---- After a choice ----

/** The partner's own sentence as a context note beside the chart it differs from, for the "show theirs as context" choice. */
export function contextFor(conflict: PartnerConflict, target: ProofTarget): Pick<PartnerProof, "id" | "level" | "target" | "sentence" | "factIds" | "edited"> {
  // Marked as a person's, so finding highlights again leaves it alone. The id reaches a client, so it says nothing.
  return { id: conflict.id, level: "context", target, sentence: "", factIds: [conflict.factIds[0]], edited: true };
}

export interface Decision {
  conflict: PartnerConflict;
  place: ProofPlace;
  title: string;
  choice: NumberChoice | StoryChoice;
}

/** What a set of choices from the browser comes to: only real conflicts, and only choices each one offers. */
export function readChoices(profile: any, raw: unknown): Decision[] {
  const picked = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return shownConflicts(profile).flatMap(({ conflict, place, title }) => {
    const choice = picked[conflict.id];
    return choiceFits(conflict, choice) ? [{ conflict, place, title, choice }] : [];
  });
}

/**
 * Sets the charts to the choices made, and says what text follows: what can be put back as it was, and what
 * has to be written. Changes `profile`, so a preview passes a copy. Null when a chart can no longer take the
 * partner's figures.
 */
export function chooseCharts(profile: any, picks: Decision[]): { picks: Decision[]; restore: TextChange[]; write: Decision[]; blocked: string | null } {
  const next: Decision[] = [];
  const write: Decision[] = [];
  const restore: TextChange[] = [];
  for (const pick of picks) {
    const { conflict: c, choice } = pick;
    const moves = c.kind === "number" ? (choice === "partner") !== (c.choice === "partner") : choice !== (c.choice ?? "keep");
    let conflict = c;
    if (c.kind === "number" && moves) {
      const changed = applyChartChoice(profile, c, choice === "partner");
      if (!changed) return { picks: [], restore: [], write: [], blocked: pick.title };
      conflict = changed;
    }
    next.push({ ...pick, conflict });
    // Never decided: the text may state the partner's figure beside a chart that does not.
    if (!moves && !(c.kind === "number" && c.choice === null)) continue;
    const back = textsToRestore(profile, c);
    // Text also rewritten for another choice that stands can't just go back: it would undo both.
    const shared = picks.length > 0 && (profile?.partnerEvidence?.conflicts ?? []).some((o: PartnerConflict) => {
      const stands = picks.find((p) => p.conflict.id === o.id)?.choice ?? o.choice;
      return o.id !== c.id && (stands === "partner" || stands === "adjust") && o.texts?.some((t) => c.texts?.some((mine) => mine.path === t.path));
    });
    if (c.texts?.length && back.length === c.texts.length && !shared) restore.push(...back.filter((b) => !restore.some((r) => r.path === b.path)));
    else if (choice !== "keep") write.push({ ...pick, conflict });
  }
  return { picks: next, restore, write, blocked: null };
}

/** Records the choices on the plan: who made them, the text they changed, and the context note one of them asks for. */
export function recordChoices(profile: any, picks: Decision[], applied: TextChange[], fieldsOf: (pick: Decision) => string[], datasets: ResearchDataset[], about: ConflictContext, by: string, at: string): void {
  const evidence = profile.partnerEvidence;
  const places = proofPlaces(profile, "team");
  const made = new Map(picks.map((pick): [string, PartnerConflict] => {
    const { conflict, choice } = pick;
    const mine = new Set(fieldsOf(pick));
    const now = applied.filter((t) => mine.has(t.path));
    const earlier = conflict.texts ?? [];
    // Rewritten twice, the first version is still the one to go back to.
    const texts = [...earlier.filter((e) => !now.some((t) => t.path === e.path)), ...now.map((t) => ({ ...t, before: earlier.find((e) => e.path === t.path && e.after === t.before)?.before ?? t.before }))].filter((t) => t.before !== t.after);
    const { texts: _old, ...rest } = conflict;
    // The text it is about was just rewritten for it, so it is found by its new words.
    const target = findPlace(conflict.target, places)?.target ?? (now.length ? places.find((p) => p.key === pick.place.key)?.target : undefined) ?? conflict.target;
    return [conflict.id, { ...rest, target, choice, ...(texts.length ? { texts } : {}), reviewedBy: by, reviewedAt: at }];
  }));
  evidence.conflicts = (evidence.conflicts ?? []).map((c: PartnerConflict) => made.get(c.id) ?? c);
  const numbers = [...made.values()].filter((c) => c.kind === "number");
  if (numbers.length === 0) return;
  const notes = rebuildProof(numbers.filter((c) => c.choice === "context").map((c) => contextFor(c, findPlace(c.target, places)?.target ?? c.target)), datasets, about).map((p) => ({ ...p, chosen: true as const }));
  evidence.proof = [...notes, ...(evidence.proof ?? []).filter((p: PartnerProof) =>
    // The same figure as plain context, from before anyone chose, would show it twice.
    !numbers.some((c) => c.id === p.id || (p.level && p.target.section === c.target.section && p.shownIds.some((id) => c.factIds.includes(id)))))];
}
