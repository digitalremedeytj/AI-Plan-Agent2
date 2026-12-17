// The few findings in a dataset worth knowing first, each with a visual that suits it.
//
// The same bargain as the charts: the model picks figures and writes words, code supplies every
// value. What a highlight looks like is worked out from its figures each time it is shown, so a
// corrected figure is redrawn and a rejected one takes its highlight with it.
//
// Any research must work, so nothing here may name a partner or assume a kind of data: the visual
// steps down from a comparison to a bar to the figure as the partner wrote it, and that last one
// needs no calculation. Pure: shared by the server and the browser.

import { factPeriod, type DatasetHighlight, type PartnerProvider, type ResearchDataset, type ResearchFact } from "./partnerData";
import { topicWords } from "./factRelevance";
import { buildChart, figureValue, isNegative, numbersAsked, unitOf, type PartnerChart, type PartnerChartKind } from "./partnerCharts";

export const MAX_HIGHLIGHTS = 5;
export const MAX_HIGHLIGHT_FIGURES = 8;
const MAX_HEADLINE = 90;

// Starting guesses, not settled with the team: see PARTNER_HIGHLIGHTS_SPEC.md 3.6.
/** A striking index about fewer people than this is not a headline. */
export const SMALL_GROUP_PERCENT = 10;
/** An index in this range is about average, so it is not a difference. */
export const NEAR_AVERAGE: readonly [number, number] = [90, 110];
/** From here up, a finding about enough people is pointed out to the model as distinctive. */
const STANDS_OUT = 120;

// ---- Share and index together ----

/** What a finding says in both forms, when both are known. */
export interface Strength {
  share?: number;
  /** The share as the partner wrote it. */
  shareText?: string;
  index?: number;
}

const toNumber = (s: string) => Number(s.replace(/,/g, ""));

/** One figure's own share and index. Some exports put both in one: "20.8% reach, 949.5 index". */
function ownStrength(fact: ResearchFact): Strength {
  const single = figureValue(fact);
  if (single !== null) {
    if (fact.measure === "index") return { index: single };
    return /%|percent/i.test(fact.figure) && fact.measure === "share" ? { share: single, shareText: fact.figure.trim() } : {};
  }
  const share = fact.figure.match(/(\d[\d,]*(?:\.\d+)?)\s*%/);
  const index = fact.figure.match(/(\d[\d,]*(?:\.\d+)?)(k?)\s*index\b/i) ?? fact.figure.match(/\bindex(?:ed)?(?:\s+(?:of|at))?\s*:?\s*(\d[\d,]*(?:\.\d+)?)(k?)/i);
  if (!share || !index || toNumber(share[1]) > 100) return {};
  return { share: toNumber(share[1]), shareText: `${share[1]}%`, index: toNumber(index[1]) * (index[2] ? 1000 : 1) };
}

const PAIR_OVERLAP = 0.6;
const BASELINE_WORDS = new Set([...topicWords("index indexed baseline against average compared reach percent share")]);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The words a finding is about: not its place, its baseline, or how it was measured. */
export function findingWords(fact: ResearchFact): Set<string> {
  const place = topicWords(fact.geography);
  // The comparison group is part of the population, and only the index's sentence spells it out.
  const baseline = topicWords(fact.population.match(/baseline:?\s*(.*)$/i)?.[1] ?? "");
  // "...had an index of 120 against the online adult population baseline": when the population does not
  // name the baseline, those words made a short finding look unlike its own share.
  const statement = fact.measure === "index" ? fact.statement.replace(/(\w.*?)\b(?:against|versus|vs\.?|compared (?:to|with))\s.*$/i, "$1") : fact.statement;
  return new Set([...topicWords(statement)].filter((w) => !place.has(w) && !baseline.has(w) && !BASELINE_WORDS.has(w)));
}

/**
 * Figures that report one finding as a share and as an index, both ways round. A wrong pair would
 * put one finding's size on another, so two equally good matches pair with neither.
 */
export function pairFigures(facts: ResearchFact[]): Map<string, ResearchFact> {
  const pairs = new Map<string, ResearchFact>();
  const shares = facts.filter((f) => f.measure === "share" && figureValue(f) !== null);
  const words = new Map(facts.map((f) => [f.id, findingWords(f)]));
  const claimed = new Map<string, ResearchFact[]>();
  for (const index of facts.filter((f) => f.measure === "index" && figureValue(f) !== null)) {
    const mine = words.get(index.id)!;
    const scored = shares
      .filter((s) => same(s.geography, index.geography) && same(s.population, index.population) && same(s.period, index.period) && numbersAsked(s) === numbersAsked(index) && isNegative(s.statement) === isNegative(index.statement))
      .map((share) => {
        const theirs = words.get(share.id)!;
        const shared = [...mine].filter((w) => theirs.has(w)).length;
        return { share, score: shared / (new Set([...mine, ...theirs]).size || 1) };
      })
      .sort((a, b) => b.score - a.score);
    if (!scored[0] || scored[0].score < PAIR_OVERLAP || (scored[1] && scored[1].score === scored[0].score)) continue;
    claimed.set(scored[0].share.id, [...(claimed.get(scored[0].share.id) ?? []), index]);
  }
  for (const [shareId, indexes] of claimed) {
    if (indexes.length !== 1) continue;
    pairs.set(shareId, indexes[0]);
    pairs.set(indexes[0].id, shares.find((s) => s.id === shareId)!);
  }
  return pairs;
}

export function strengthOf(fact: ResearchFact, pairs: ReadonlyMap<string, ResearchFact>): Strength {
  const other = pairs.get(fact.id);
  return { ...(other ? ownStrength(other) : {}), ...ownStrength(fact) };
}

export const isSmallGroup = (s: Strength) => s.index !== undefined && s.share !== undefined && s.share < SMALL_GROUP_PERCENT;
export const isNearAverage = (index: number) => index >= NEAR_AVERAGE[0] && index <= NEAR_AVERAGE[1];

// ---- What a highlight looks like ----

export type HighlightVisual =
  | { kind: "compare"; chart: PartnerChart }
  | { kind: "average"; index: number; shareText?: string }
  | { kind: "share"; value: number; display: string }
  | { kind: "number"; display: string };

export interface HighlightView {
  id: string;
  headline: string;
  /** The partner's own sentence. Empty when it is already the headline. */
  statement: string;
  /** Who, where and when. */
  caption: string;
  lead: ResearchFact;
  /** Every figure shown, the lead first. */
  factIds: string[];
  visual: HighlightVisual;
  /** Every figure shown has been approved. */
  reviewed: boolean;
  /** An index whose group size the data does not give. For the team, not a client. */
  sizeUnknown: boolean;
}

/** "Residents of the Detroit DMA; baseline: online adults" -> "Residents of the Detroit DMA". */
const groupName = (population: string) => population.split(";")[0].trim();

/**
 * A highlight as its figures stand now, or null when its lead figure is gone or rejected. A
 * comparison that no longer holds becomes the lead figure alone.
 */
export function viewHighlight(h: DatasetHighlight, dataset: ResearchDataset, pairs = pairFigures(dataset.facts.filter((f) => f.status !== "rejected")), plan?: { planAdvertiser: string; providers?: PartnerProvider[] }): HighlightView | null {
  const byId = new Map(dataset.facts.filter((f) => f.status !== "rejected").map((f) => [f.id, f]));
  const lead = byId.get(h.factIds[0]);
  if (!lead || !lead.figure.trim()) return null;

  const chart = h.compare
    ? buildChart(h.compare.kind, h.headline, h.factIds.flatMap((id, i) => {
      const fact = byId.get(id);
      return fact ? [{ fact, dataset, label: h.compare!.labels[i] ?? "" }] : [];
      // The library is internal, so nobody's name is taken out and unreviewed figures may be drawn.
    }), plan ? { ...plan, id: h.id } : { planAdvertiser: dataset.advertiserName, id: h.id, includePending: true })
    : null;
  const strength = strengthOf(lead, pairs);
  const value = figureValue(lead);
  let visual: HighlightVisual;
  // A comparison that lost its lead figure would no longer show what the headline says.
  if (chart && chart.points.some((p) => p.factId === lead.id)) visual = { kind: "compare", chart };
  else if (strength.index !== undefined && !(strength.share !== undefined && isNearAverage(strength.index))) visual = { kind: "average", index: strength.index, ...(strength.shareText ? { shareText: strength.shareText } : {}) };
  else if (strength.share !== undefined) visual = { kind: "share", value: strength.share, display: strength.shareText! };
  else visual = { kind: "number", display: lead.figure.trim() };
  if (visual.kind === "number" && lead.measure === "rate" && value !== null && value <= 100 && /%|percent/i.test(lead.figure)) visual = { kind: "share", value, display: lead.figure.trim() };

  const other = visual.kind === "average" && strength.share !== undefined ? pairs.get(lead.id) : undefined;
  const shown = visual.kind === "compare" ? visual.chart.points.map((p) => p.factId) : [lead.id, ...(other ? [other.id] : [])];
  const headline = h.headline.trim() || lead.statement;
  return {
    id: h.id,
    headline,
    statement: headline === lead.statement ? "" : lead.statement,
    caption: [groupName(lead.population), lead.geography, factPeriod(lead, dataset)].filter((s, i, all) => s && !all.slice(0, i).some((earlier) => earlier.toLowerCase().includes(s.toLowerCase()))).join(" · "),
    lead,
    factIds: [lead.id, ...shown.filter((id) => id !== lead.id)],
    visual,
    reviewed: shown.every((id) => byId.get(id)?.status === "approved"),
    sizeUnknown: visual.kind === "average" && strength.share === undefined,
  };
}

/** The caption without what the partner's sentence, shown above it, already says. */
export function captionBeside(caption: string, sentence: string): string {
  const said = topicWords(sentence);
  return caption.split(" · ").filter((part) => {
    const words = [...topicWords(part)];
    // No words is a period, "2026".
    return words.length === 0 || words.filter((w) => said.has(w)).length < words.length * 0.75;
  }).join(" · ");
}

/** The highlights a dataset has to show, in order. */
export function viewHighlights(dataset: ResearchDataset): HighlightView[] {
  const pairs = pairFigures(dataset.facts.filter((f) => f.status !== "rejected"));
  return (dataset.highlights ?? []).flatMap((h) => viewHighlight(h, dataset, pairs) ?? []).slice(0, MAX_HIGHLIGHTS);
}

// ---- Checking the words ----

export const VALUE_WORDS = /\b(?:half|halves|thirds?|quarters?|twice|double|triple|times|dozens?|hundreds?|thousands?|millions?|billions?|(?:one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:in|out of))\b/i;
// "Most residents" is a claim about size; "what matters most" and "most common" are not.
const MAJORITY = /\b(?:majority|nearly all|almost all)\b|\bmost\s+(?!common|popular|important|likely|often|used|valued|of all|when|for|to|in|about)[a-z]/i;
// "Residents prioritize speed" reads as true of residents in general, which an 18% share is not.
const SHARE_OF_PEOPLE = /^\W*(?:(?:about|roughly|around|nearly|almost|approximately|just|only|over)\s+)*\d+(?:\.\d+)?% of\b/i;
const PART_OF_A_GROUP = /\b(?:some|many|few|fewer|several|share|portion|segment|group|minority|among|part)\b/i;
const GENERAL_FROM = 40;
// The plan's markets and the ones a figure covers are rarely the same list.
const PLAN_MARKETS = /\btarget(?:ed)?\s+(?:\w+\s+){0,2}(?:markets?|areas?|regions?|portfolio)\b/i;
const ABOVE = /\b(?:more likely|more than average|above average|above-average|over-?index\w*|higher than|likelier|far more|much more|especially likely|stands? out)\b/i;
const BELOW = /\b(?:less likely|less than average|below average|below-average|under-?index\w*|lower than|unlikely)\b/i;
const TOP = /\b(?:largest|biggest|highest|top|leads?|leading|led|dominat\w*|number one|most (?:common|popular|important|valued|used))\b/i;
const BOTTOM = /\b(?:smallest|lowest|fewest|least)\b/i;

// One figure against another. Only the lead is shown unless there is a chart, and code cannot tell
// which way round the words mean it, so these need the chart or the partner to have said it.
const COMPARING = /\b(?:exceed\w*|outpac\w*|outspen\w*|surpass\w*|match(?:es|ed)?|drop(?:s|ped)?|fall(?:s|en)?|fell|ris(?:e|es|en|ing)|rose|grow(?:s|n|ing)?|grew|declin\w*|increas\w*|decreas\w*|versus|vs|gap|compared|than(?!\s+(?:the\s+)?average))\b/i;

const NATIONAL = /\b(?:nationwide|nationally|across the (?:country|nation))\b/i;
/** Whether a headline speaks of several places, or the whole country, when its figure is about one. */
function widensPlace(text: string, lead: ResearchFact): boolean {
  const measured = `${lead.statement} ${lead.geography}`;
  if (NATIONAL.test(text) && !/united states|\bu\.?s\b|national|nationwide/i.test(measured)) return true;
  const places = text.match(/\b(market|metro|region|citie)s\b/i)?.[1].toLowerCase();
  // "Across the seven-market portfolio" is several markets too, and so is a geography that lists them.
  return Boolean(places) && !new RegExp(`\\b${places}s\\b|-${places}\\b`, "i").test(measured) && !/;|\band\b/.test(lead.geography);
}

/**
 * Why a headline says more than its figures do, or null when it is sound. The value itself is
 * printed beside the headline, so a number in the words is either repeated or wrong, and would go
 * stale when the figure is corrected.
 */
export function headlineProblem(headline: string, cited: ResearchFact[], strength: Strength, drawn = false, longest = MAX_HEADLINE): string | null {
  const [lead] = cited;
  const text = headline.trim();
  if (text.length < 8) return "It is too short";
  if (text.length > longest) return "It is too long";
  // "Under 35" names the group, and is in the figure's own sentence.
  const allowed = new Set(cited.flatMap((f) => numbersAsked(f).split("|")));
  const stated = (text.toLowerCase().match(/\d[\d,.]*k?/g) ?? []).map((n) => n.replace(/[,.]+$/, "").replace(/,/g, ""));
  if (stated.some((n) => !allowed.has(n))) return "It states a number. The figure is shown beside it";
  if (VALUE_WORDS.test(text) && !VALUE_WORDS.test(lead.statement)) return "It states an amount in words. The figure is shown beside it";
  if (isNegative(text) !== isNegative(lead.statement)) return isNegative(text) ? "It says \"not\", but the figure does not" : "The figure says \"not\", but the headline does not";
  if (MAJORITY.test(text) && !(strength.share !== undefined && strength.share > 50)) return "It says most people, but the figure is not over half";
  if (strength.share !== undefined && strength.share < GENERAL_FROM && SHARE_OF_PEOPLE.test(lead.statement) && !drawn && ![PART_OF_A_GROUP, ABOVE, BELOW, TOP, BOTTOM].some((w) => w.test(text))) return "It reads as true of the whole group, but the figure is a smaller share. Say \"some\"";
  if (ABOVE.test(text) && !ABOVE.test(lead.statement) && !(strength.index !== undefined && strength.index > NEAR_AVERAGE[1])) return "It says above average, but no index shows that";
  if (BELOW.test(text) && !BELOW.test(lead.statement) && !(strength.index !== undefined && strength.index < NEAR_AVERAGE[0])) return "It says below average, but no index shows that";
  if (!drawn && widensPlace(text, lead)) return "It speaks of more places than the figure covers";
  if (PLAN_MARKETS.test(text) && !PLAN_MARKETS.test(lead.statement)) return "It reads as about this plan's markets. Name the ones the figure covers";
  const comparing = text.match(COMPARING)?.[0].toLowerCase();
  if (comparing && !drawn && !lead.statement.toLowerCase().includes(comparing)) return "It compares this figure with another that is not shown";
  for (const [claim, beats] of [[TOP, (a: number, b: number) => a > b], [BOTTOM, (a: number, b: number) => a < b]] as const) {
    const word = text.match(claim)?.[0].toLowerCase();
    if (!word || lead.statement.toLowerCase().includes(word) || lead.measure === "rank") continue;
    const value = figureValue(lead);
    const rivals = cited.slice(1).filter((f) => f.measure === lead.measure && unitOf(f.figure) === unitOf(lead.figure)).map(figureValue).filter((v): v is number => v !== null);
    if (value === null || rivals.length < 2 || !rivals.every((v) => beats(value, v))) return "It ranks this figure, but the figures it cites do not show that";
  }
  return null;
}

// ---- Asking for them ----

export const HIGHLIGHTS_SYSTEM_INSTRUCTION = `You help a media planner who has just opened a set of third-party research. Pick the few findings most worth knowing, and write a headline for each. You never write a value: you point at the numbered figures (F1, F2, ...), and code shows their values beside your words.

What makes a finding worth it: it would change or support a media plan. Who the audience is and what sets it apart, what they care about, how they watch, listen and browse, where they are, what competitors spend and where, how big the market is. Prefer a finding about many people that is clearly different from average, or clearly larger than its alternatives.

Rules:
1. At most ${MAX_HIGHLIGHTS} highlights, the most useful first. Fewer is better than filler, and an empty list is a good answer when nothing here would help a plan.
2. Each must tell a different story. Where the data covers several topics, groups or markets, do not take them all from one.
3. figures: the figure the headline is about comes first. Then add the others it rests on. If the headline says something is the largest, top or leading, cite every figure in that breakdown so it can be checked.
4. headline: one plain sentence of 4 to 12 words, in the present tense, saying what was found in words a planner would use, not the survey's. No numbers and no amounts in words ("half", "twice", "one in four"): the value is shown beside it. A number that only describes the group or question, such as "under 35", is fine when it is in the figure's own sentence.
5. Say only what the figure says. If it says people do NOT do something, so must the headline. Say who it is about when the data covers more than one group or market. Never widen the place or the group: one ZIP code is "one Troy ZIP code", not "Troy". Say "most" only when the share is over half, and "some" when it is under 40% ("Some Boston residents", not "Boston residents"). Do not compare one figure with another ("exceeds", "drops", "matches") unless rule 7 puts them in one chart. No advice ("brands should") and no hedging.
6. Notes in brackets come from the data. "stands out": clearly above average and about enough people, so look at these first when the data has them; a plain share that says nothing distinctive is weaker. "small group": too few people to lead a highlight. "about average": never present it as a difference. Say "more likely" only when an index is given.
7. compare: use it only when three or more of the cited figures belong in one chart, otherwise "none".
   - "index": indexes for ONE group in ONE place against the same baseline.
   - "markets": the SAME measure about the same people in three or more places, one figure per place.
   - "shares": three or more percentages that are different answers to the SAME question from ONE group in ONE place.
   label: for a comparison, 1 to 5 words naming what that figure measures, in the figure's own words. Otherwise leave it empty.
8. Never name the client or agency the research was prepared for.`;

export const highlightsSchema = {
  type: "object",
  properties: {
    highlights: {
      type: "array",
      items: {
        type: "object",
        properties: {
          headline: { type: "string" },
          compare: { type: "string", enum: ["none", "index", "markets", "shares"] },
          figures: { type: "array", items: { type: "object", properties: { figure: { type: "string", description: "A ref like F3." }, label: { type: "string" } }, required: ["figure", "label"] } },
        },
        required: ["headline", "compare", "figures"],
      },
    },
  },
  required: ["highlights"],
};

export const strengthNotes = (s: Strength): string[] => [
  ...(isSmallGroup(s) ? ["small group"] : []),
  ...(s.index !== undefined && isNearAverage(s.index) ? ["about average"] : []),
  ...(s.index !== undefined && s.index >= STANDS_OUT && !isSmallGroup(s) ? ["stands out"] : []),
];

/** What the model is shown, or null when the dataset has no figure to pick. */
export function highlightsInput(dataset: ResearchDataset): { input: string; refs: Map<string, ResearchFact> } | null {
  const usable = dataset.facts.filter((f) => f.status !== "rejected" && f.figure.trim());
  if (usable.length === 0) return null;
  const pairs = pairFigures(usable);
  const refs = new Map(usable.map((fact, i) => [`F${i + 1}`, fact]));
  const refOf = new Map([...refs].map(([ref, fact]) => [fact.id, ref]));
  const lines = [...refs].map(([ref, fact]) => {
    const s = strengthOf(fact, pairs);
    const other = pairs.get(fact.id);
    const notes = [
      // A pair whose other half is not in this list (a plan is given fewer figures) still shows its value.
      other && `same finding as ${refOf.get(other.id) ?? "the partner's other figure"}: ${other.figure}`,
      ...strengthNotes(s),
      fact.fromSummary && "from a write-up",
    ].filter(Boolean);
    const about = [`figure: ${fact.figure}`, `measure: ${fact.measure}`, fact.population && `population: ${fact.population}`, fact.geography && `geography: ${fact.geography}`, factPeriod(fact, dataset) && `period: ${factPeriod(fact, dataset)}`].filter(Boolean);
    return `[${ref}] ${fact.statement} (${about.join("; ")})${notes.length ? ` [${notes.join("; ")}]` : ""}`;
  });
  const about = [dataset.category && `TOPIC: ${dataset.category}`, dataset.description && `WHAT IT MEASURES: ${dataset.description}`, dataset.markets.length > 0 && `MARKETS: ${dataset.markets.join(", ")}`].filter(Boolean);
  return { refs, input: `${about.join("\n")}\n\nFIGURES:\n${lines.join("\n")}` };
}

export const COMPARE_KINDS = new Set<string>(["index", "markets", "shares"]);
const listOf = (value: unknown): any[] => (Array.isArray(value) ? value : []);

/** Two highlights tell one story when they lead with one finding or rest mostly on the same figures. */
export function overlaps(a: { factIds: string[] }, b: { factIds: string[] }): boolean {
  const shared = a.factIds.filter((id) => b.factIds.includes(id)).length;
  return a.factIds.includes(b.factIds[0]) && b.factIds.includes(a.factIds[0]) || shared * 2 >= Math.min(a.factIds.length, b.factIds.length) && shared > 0;
}

/** Turns the model's choices into highlights. One whose words fail keeps its figure and the partner's own sentence. */
export function normalizeHighlights(raw: unknown, refs: ReadonlyMap<string, ResearchFact>, dataset: ResearchDataset, newId: () => string, onReworded?: (reason: string) => void): DatasetHighlight[] {
  const pairs = pairFigures(dataset.facts.filter((f) => f.status !== "rejected"));
  const out: DatasetHighlight[] = [];
  const views: HighlightView[] = [];
  for (const item of listOf((raw as any)?.highlights).slice(0, MAX_HIGHLIGHTS * 2)) {
    if (out.length >= MAX_HIGHLIGHTS) break;
    const seen = new Set<string>();
    const picked = listOf(item?.figures).flatMap((p) => {
      const fact = refs.get(String(p?.figure ?? "").replace(/[[\]\s]/g, "").toUpperCase());
      if (!fact || seen.has(fact.id)) return [];
      seen.add(fact.id);
      return [{ fact, label: String(p?.label ?? "").trim().slice(0, 48) }];
    }).slice(0, MAX_HIGHLIGHT_FIGURES);
    if (picked.length === 0) continue;
    const strength = strengthOf(picked[0].fact, pairs);
    // The headline is about the first figure, so another cannot be promoted in its place.
    if (isSmallGroup(strength)) continue;
    const headline = String(item?.headline ?? "").replace(/\s+/g, " ").trim().replace(/\.$/, "");
    const highlight: DatasetHighlight = {
      id: newId(),
      factIds: picked.map((p) => p.fact.id),
      headline,
      source: "ai",
      ...(COMPARE_KINDS.has(item?.compare) && picked.length >= 3 ? { compare: { kind: item.compare as PartnerChartKind, labels: picked.map((p) => p.label) } } : {}),
    };
    const drawn = viewHighlight(highlight, dataset, pairs)?.visual.kind === "compare";
    const problem = headlineProblem(headline, picked.map((p) => p.fact), strength, drawn);
    if (problem) {
      onReworded?.(problem);
      highlight.headline = "";
    }
    const view = viewHighlight(highlight, dataset, pairs);
    if (!view || views.some((v) => overlaps(v, view))) continue;
    // Neither a size nor a difference: an index near average with nothing else to say.
    if (view.visual.kind === "average" && isNearAverage(view.visual.index)) continue;
    out.push(highlight);
    views.push(view);
  }
  return out;
}

/** New highlights beside the ones a person chose or reworded, which always stay. */
export function mergeHighlights(dataset: ResearchDataset, found: DatasetHighlight[]): DatasetHighlight[] {
  const pairs = pairFigures(dataset.facts.filter((f) => f.status !== "rejected"));
  const kept = (dataset.highlights ?? []).filter((h) => h.source === "person" && viewHighlight(h, dataset, pairs));
  const views = kept.map((h) => viewHighlight(h, dataset, pairs)!);
  const added = found.filter((h) => {
    const view = viewHighlight(h, dataset, pairs);
    return view && !views.some((v) => overlaps(v, view));
  });
  return [...kept, ...added].slice(0, MAX_HIGHLIGHTS);
}

/** A figure someone starred. Its headline is the partner's sentence until they write one. */
export const starredHighlight = (fact: ResearchFact, id: string): DatasetHighlight => ({ id, factIds: [fact.id], headline: "", source: "person" });
