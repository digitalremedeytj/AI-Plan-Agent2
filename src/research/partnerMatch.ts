// Which parts of a plan each partner figure can help, decided once before the plan is written.
//
// Research can be about anything, so nothing here knows what kind of data it is. What we do know is
// the plan: every plan has the same sections and each answers the same question. The model is asked
// which of those questions a figure helps answer (partnerMatchAsk.ts); this file holds what the
// answer looks like and how the rest of the code reads it.
//
// It replaces word matching (factRelevance.ts), which found no word in common between a fiber brief
// and home renovation plans, and gave the writers college choice instead. Word matching stays as the
// fallback, because nothing here may fail a run. Pure, and imports only types so that partnerData.ts
// can use it.

import type { ResearchDataset, ResearchFact } from "./partnerData";

/** The plan's sections, by the keys the page uses, and the question each one answers. */
export const PLAN_QUESTIONS = [
  { id: "intro", label: "Introduction", question: "Who is this audience, and what do they want from this category?" },
  { id: "personas", label: "Personas", question: "What does a group like this need, value, watch, browse or buy?" },
  { id: "segments", label: "Segments", question: "Why is a group worth targeting?" },
  { id: "demographics", label: "Demographics", question: "How old are they, what do they earn, who is in the home?" },
  { id: "deviceShare", label: "Device share", question: "Which screens and devices do they use, and on which do advertisers reach them?" },
  { id: "temporal", label: "Timing", question: "When are they active, watching, or likely to buy?" },
  { id: "domainAffinity", label: "Sites and publishers", question: "What do they visit and watch?" },
  { id: "geo", label: "Geography", question: "Which markets matter, and why?" },
  { id: "channels", label: "Media types", question: "Why fund this kind of media?" },
  { id: "insights", label: "Takeaways", question: "What should the client know, or do?" },
] as const;

export type PlanQuestionId = (typeof PLAN_QUESTIONS)[number]["id"];
/** "value": it measures what the section shows. "support": it backs a choice made there. "context": useful background that proves neither. */
export type MatchUse = "value" | "support" | "context";
export const MATCH_USES: MatchUse[] = ["value", "support", "context"];

export interface FigureMatch {
  factIds: string[];
  uses: Array<{ section: PlanQuestionId; how: MatchUse }>;
  /** Why it helps. Planners only. */
  why: string;
  /** The chart it measures, and the brackets it covers, when it is about this plan's own audience (partnerConflicts.ts). */
  chart?: FigureChart;
}

/** Charts a partner figure can be compared with. Timing is left out: those charts compare hours with each other, not people with the average. */
export const COMPARABLE_CHARTS = [
  { id: "age", measures: "share of the audience in each age group, adding up to 100", labels: "18-24, 25-34, 35-44, 45-54, 55-64, 65+" },
  { id: "gender", measures: "share of the audience by gender", labels: "Male, Female" },
  { id: "income", measures: "share of the audience in each household income bracket, adding up to 100", labels: "<$25k, $25k-$50k, $50k-$75k, $75k-$100k, $100k-$150k, $150k-$200k, $200k+" },
  { id: "device", measures: "how the audience's device use divides between devices, adding up to 100. Owning a device, or using it at all, is a different measure", labels: "CTV, Mobile, Desktop/PC, Tablet, Game Console" },
  { id: "domains", measures: "how much likelier than average the audience is to visit one named site (an index, 100 = average)", labels: "the site, such as reddit.com" },
] as const;

export interface FigureChart {
  id: string;
  labels: string[];
}

export function cleanChart(raw: any): FigureChart | null {
  const id = COMPARABLE_CHARTS.find((c) => c.id === raw?.id)?.id;
  const labels = [...new Set((Array.isArray(raw?.labels) ? raw.labels : []).filter((l: unknown): l is string => typeof l === "string" && l.trim().length > 0).map((l: string) => l.trim().slice(0, 60)))].slice(0, 8) as string[];
  return id && labels.length ? { id, labels } : null;
}

/** Approved figures that help no part of the plan. Planners only. */
export interface UnmatchedFigures {
  datasetId: string;
  credit: string;
  count: number;
  /** One of them, to show what they are about. */
  example: string;
  why: string;
}

export interface ResearchMatch {
  matches: FigureMatch[];
  unmatched: UnmatchedFigures[];
}

const labelOf = (id: string) => PLAN_QUESTIONS.find((q) => q.id === id)?.label ?? "";

/** The matched facts of one dataset, most useful first. Within one finding, `rank` decides which market leads. */
export function matchedFacts(facts: ResearchFact[], match: Pick<ResearchMatch, "matches">, rank: (facts: ResearchFact[]) => ResearchFact[] = (f) => f): ResearchFact[] {
  const out = new Map<string, ResearchFact>();
  for (const m of match.matches) {
    const ids = new Set(m.factIds);
    for (const f of rank(facts.filter((x) => ids.has(x.id)))) out.set(f.id, f);
  }
  return [...out.values()];
}

/** The datasets holding only their matched and pinned facts, for steps that read the library directly. */
export function onlyMatched(datasets: ResearchDataset[], match: Pick<ResearchMatch, "matches"> | null, pinned: string[] = []): ResearchDataset[] {
  if (!match) return datasets;
  const keep = new Set([...match.matches.flatMap((m) => m.factIds), ...pinned]);
  return datasets.map((d) => ({ ...d, facts: d.facts.filter((f) => keep.has(f.id)) })).filter((d) => d.facts.length > 0);
}

const HELPS = "helps: ";

/** "helps: Device share (context), Media types", or "" for a figure nobody matched. Read back by linesHelping. */
export function helpsText(factId: string, match: Pick<ResearchMatch, "matches"> | null | undefined): string {
  const uses = match?.matches.find((m) => m.factIds.includes(factId))?.uses ?? [];
  return uses.length ? `${HELPS}${uses.map((u) => `${labelOf(u.section)}${u.how === "context" ? " (context)" : ""}`).join(", ")}` : "";
}

/** The sections a figure was matched to, as a planner or the model would read them. */
export const matchedTo = (factId: string, match: Pick<ResearchMatch, "matches"> | null | undefined): string => helpsText(factId, match).slice(HELPS.length);

/** Whether a dossier line was matched to one of these sections. */
export function lineHelps(line: string, sections: PlanQuestionId[]): boolean {
  const helps = line.slice(line.lastIndexOf(HELPS));
  return line.includes(HELPS) && sections.some((s) => helps.includes(labelOf(s)));
}

/** The lines of a built dossier that help these sections, for a step that only writes those. */
export const linesHelping = (dossierText: string, sections: PlanQuestionId[]): string =>
  dossierText.split("\n").filter((l) => l.startsWith("- ") && lineHelps(l, sections)).join("\n");

const MAX_MATCHES = 200;
const MAX_WHY = 160;
export const clipWhy = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_WHY);

export function cleanUses(raw: unknown): FigureMatch["uses"] {
  const out: FigureMatch["uses"] = [];
  for (const u of Array.isArray(raw) ? raw : []) {
    const section = PLAN_QUESTIONS.find((q) => q.id === u?.section)?.id;
    const how = MATCH_USES.find((h) => h === u?.how);
    if (section && how && !out.some((o) => o.section === section)) out.push({ section, how });
  }
  return out.slice(0, 3);
}

/**
 * A match that has been to the browser and back. Applying changes must use the figures the planner
 * reviewed, so it is trusted for which figures and where, and for nothing else: a figure it names that
 * is not approved in the chosen research is ignored. Null when there was none, which means word matching.
 */
export function cleanMatch(raw: any, datasets: ResearchDataset[]): ResearchMatch | null {
  if (!Array.isArray(raw?.matches)) return null;
  const approved = new Set(datasets.flatMap((d) => d.facts.filter((f) => f.status === "approved").map((f) => f.id)));
  const ids = new Set(datasets.map((d) => d.id));
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  const matches = raw.matches.slice(0, MAX_MATCHES).flatMap((m: any): FigureMatch[] => {
    const factIds = (Array.isArray(m?.factIds) ? m.factIds : []).filter((id: unknown): id is string => typeof id === "string" && approved.has(id));
    const uses = cleanUses(m?.uses);
    const chart = cleanChart(m?.chart);
    return factIds.length && uses.length ? [{ factIds, uses, why: clipWhy(m?.why), ...(chart ? { chart } : {}) }] : [];
  });
  const unmatched = (Array.isArray(raw.unmatched) ? raw.unmatched : []).slice(0, MAX_MATCHES).flatMap((u: any): UnmatchedFigures[] =>
    ids.has(u?.datasetId) && Number.isInteger(u?.count) && u.count > 0 ? [{ datasetId: u.datasetId, credit: text(u.credit, 120), count: u.count, example: text(u.example, 400), why: clipWhy(u.why) }] : []);
  return { matches, unmatched };
}
