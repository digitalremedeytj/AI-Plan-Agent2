// "What the research says": the few partner findings that matter most to one plan, each with a visual
// and a sentence on what it means for the plan.
//
// Built on the library's highlights (partnerHighlights.ts), with the same bargain: the model picks
// figures and writes words, code supplies every value. Two things are new here. The words are read by
// a client, so every field goes through scrubForAdvertiser. And they talk about the plan, which keeps
// changing after they are written, so whether a meaning still holds is asked each time it is shown.
//
// Values are copied onto the plan, so a saved plan does not move when the library does. No rule or
// prompt here may name a partner. Pure: shared by the server and the browser.

import { heldEverywhere } from "./partnerConflicts";
import { matchedTo } from "./partnerMatch";
import { publisherKey } from "../qa/publisherSelection";
import { isPersonaShared } from "./personaVisibility";
import { creditForPlan, factPeriod, scrubForAdvertiser, toPlanFigure, type PartnerEvidence, type PartnerProvider, type PartnerProviderId, type PlanFigure, type ResearchDataset, type ResearchFact } from "./partnerData";
import type { PartnerChart, PartnerChartKind } from "./partnerCharts";
import { COMPARE_KINDS, MAX_HIGHLIGHTS, MAX_HIGHLIGHT_FIGURES, VALUE_WORDS, headlineProblem, isNearAverage, isSmallGroup, overlaps, pairFigures, strengthNotes, strengthOf, viewHighlight, type HighlightVisual, type Strength } from "./partnerHighlights";
import type { PartnerProof, ProofPlace } from "./partnerProof";
import { DATA_PARTNERS_SECTION, PARTNER_CHARTS_SECTION } from "./partnerSections";

/** The part of the plan a highlight backs up. */
export interface HighlightSupport {
  /** The plan's section key, which is what the page scrolls to. */
  section: string;
  /** A channel id, a publisher's key, or a persona's name. Absent when it is the section as a whole. */
  item?: string;
  label: string;
}

export interface PartnerHighlight {
  id: string;
  /** Empty: the partner's sentence is the headline. */
  headline: string;
  /** What it means for the plan. Empty when nothing sound was written. */
  meaning: string;
  supports?: HighlightSupport;
  /** The lead figure's own sentence. */
  statement: string;
  /** Who, where and when. */
  caption: string;
  datasetId: string;
  provider: PartnerProviderId;
  credit: string;
  visual: HighlightVisual;
  /** The figures shown, the lead first. */
  shownIds: string[];
  /** Every figure it rests on, the lead first: what a ranking was checked against. Team only. */
  factIds: string[];
  compare?: { kind: PartnerChartKind; labels: string[] };
  /** A chart on this plan that already draws this comparison. */
  chartId?: string;
  /** An index whose group size the partner did not report. Team only. */
  sizeUnknown?: boolean;
  /** Someone reworded it, so finding highlights again leaves it alone. Team only. */
  edited?: boolean;
  hidden?: boolean;
}

// ---- The plan as it stands ----

/** What in this plan a highlight may say it supports. Nothing hidden from the client is offered. */
export function supportTargets(profile: any): Array<HighlightSupport & { note: string }> {
  const hidden = hiddenIn(profile);
  const channels = fundedChannels(profile);
  const out: Array<HighlightSupport & { note: string }> = [];
  if (!hidden.has("channels")) channels.forEach((c: any, i: number) => out.push({ section: "channels", item: c.channelId, label: c.channelName, note: `media channel, ${c.allocationPercent}% of budget${i === 0 && isLargest(profile, c.channelId) ? ", the largest" : ""}` }));
  if (!hidden.has("personas")) for (const p of profile?.personas || []) if (isPersonaShared(p) && p.name) out.push({ section: "personas", item: p.name, label: p.name, note: "persona" });
  if (!hidden.has("domainAffinity")) for (const p of (profile?.ctvPublishers || []).slice(0, 8)) if (p?.publisher) out.push({ section: "domainAffinity", item: publisherKey(p.publisher), label: p.publisher, note: "streaming TV publisher" });
  if (!hidden.has("temporal") && !hidden.has("daypart") && profile?.temporalPatterns) out.push({ section: "temporal", label: "Timing", note: "when ads run" });
  if (!hidden.has("deviceShare") && !hidden.has("deviceSplit") && profile?.deviceTypeIndex) out.push({ section: "deviceShare", label: "Device share", note: "which screens the audience uses" });
  return out;
}

const hiddenIn = (profile: any) => new Set<string>(Array.isArray(profile?.hiddenSections) ? profile.hiddenSections : []);
export const fundedChannels = (profile: any): any[] =>
  (profile?.channelStrategy?.mediaPlan?.channels || []).filter((c: any) => Number(c?.allocationPercent) > 0).sort((a: any, b: any) => b.allocationPercent - a.allocationPercent);
const isLargest = (profile: any, channelId?: string) => {
  const [first, second] = fundedChannels(profile);
  return Boolean(first) && first.channelId === channelId && (!second || first.allocationPercent > second.allocationPercent);
};

const LEADING = /\b(?:lead(?:s|ing)?\s+(?:with|channel|role|investment)|lead channel|largest|biggest|primary|priorit\w*|anchor\w*|majority|most of|heaviest|dominant|core)\b/i;

/**
 * Why a highlight's meaning cannot be shown for the plan as it is now, or null when it can. A channel
 * can be cut, or stop being the largest, long after the words were written.
 */
export function supportProblem(h: Pick<PartnerHighlight, "meaning" | "supports">, profile: any): string | null {
  if (!h.supports) return null;
  const { section, item, label } = h.supports;
  if (!supportTargets(profile).some((t) => t.section === section && (item === undefined || t.item === item))) return `${label} is no longer in the plan, or is hidden from the client`;
  if (section === "channels" && LEADING.test(h.meaning) && !isLargest(profile, item)) return `${label} is not the plan's largest channel now`;
  return null;
}

/** The highlights a client sees, in the planner's order, with nothing that no longer fits the plan. */
export function clientHighlights(profile: any): PartnerHighlight[] {
  if (hiddenIn(profile).has(DATA_PARTNERS_SECTION)) return [];
  const list: PartnerHighlight[] = profile?.partnerEvidence?.highlights || [];
  const held = heldEverywhere(profile);
  return list.filter((h) => !h.hidden && !h.shownIds.some((id) => held.has(id))).map((h) => (supportProblem(h, profile) ? { ...h, meaning: "", supports: undefined } : h));
}

/** The same without what is only for the team: how it was built, and the figures it does not show. */
export function highlightsForShare(profile: any): PartnerHighlight[] {
  const charts = hiddenIn(profile).has(PARTNER_CHARTS_SECTION) ? [] : (profile?.partnerEvidence?.charts || []).filter((c: PartnerChart) => !c.hidden);
  return clientHighlights(profile).map(({ compare: _compare, sizeUnknown: _size, edited: _edited, chartId, supports, ...h }) => ({
    ...h,
    factIds: h.shownIds,
    ...(supports ? { supports } : {}),
    ...(chartId && charts.some((c: PartnerChart) => c.id === chartId) ? { chartId } : {}),
  }));
}

// ---- Checking the meaning ----

const MAX_MEANING = 200;
// "Supports CTV" is true of a figure; "we chose CTV because of it" may not be.
export const CAUSE = /\b(?:because|therefore|thus|hence|as a result|caus\w*|led (?:us|to)|drove|driv(?:es|ing|en)|determin\w*|prov(?:es|en|ing)|confirm\w*|guarantee\w*|ensur\w*|will (?:increase|deliver|drive|boost|improve)|(?:was|were|is|are) (?:chosen|selected|based on)|we (?:chose|selected|picked|put)|which is why)\b/i;

/** Why a meaning says more than a figure can, or null when it is sound. */
export function meaningProblem(meaning: string, lead: ResearchFact | PlanFigure, absentChannels: string[] = []): string | null {
  const text = meaning.trim();
  if (text.length < 12) return "It is too short";
  if (text.length > MAX_MEANING) return "It is too long";
  const inStatement = new Set((lead.statement.match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/[,.]+$/, "")));
  const own = new Set((lead.figure.match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/[,.]+$/, "")));
  // A budget share would go stale on the next edit, and the figure is already beside the words.
  if ((text.match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/[,.]+$/, "")).some((n) => own.has(n) || !inStatement.has(n))) return "It states a number";
  if (VALUE_WORDS.test(text)) return "It states an amount in words";
  if (CAUSE.test(text)) return "It says the figure caused a decision or promises a result. Say what it supports";
  return absentChannelIn(text, absentChannels);
}

export function absentChannelIn(text: string, absentChannels: string[]): string | null {
  const absent = absentChannels.find((name) => name.length > 2 && new RegExp(`(?<!\\w)${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\w)`, "i").test(text));
  return absent ? `It mentions ${absent}, which is not in the plan` : null;
}

// ---- Building one ----

interface Source {
  dataset: ResearchDataset;
  pairs: Map<string, ResearchFact>;
}

export interface HighlightContext {
  planAdvertiser: string;
  providers?: PartnerProvider[];
  /** The plan's charts: a comparison one of them draws is not drawn again. */
  charts?: PartnerChart[];
  absentChannels?: string[];
}

/** Each dataset with only what may reach this plan: approved, and not about the client it was made for. */
export function sourcesFor(datasets: ResearchDataset[], planAdvertiser: string): Source[] {
  return datasets.filter((d) => !d.archived).map((d) => {
    const facts = d.facts.filter((f) => f.status === "approved" && f.figure.trim() && scrubForAdvertiser(f.statement, d.advertiserName, planAdvertiser) === f.statement);
    return { dataset: { ...d, facts }, pairs: pairFigures(facts) };
  });
}

type Choice = Pick<PartnerHighlight, "id" | "headline" | "meaning" | "supports" | "factIds" | "compare" | "edited" | "hidden">;

/** A highlight from its figures as they stand now, or null when its lead figure can no longer be used. */
function build(choice: Choice, sources: Source[], context: HighlightContext, onReworded?: (reason: string) => void): PartnerHighlight | null {
  const source = sources.find((s) => s.dataset.facts.some((f) => f.id === choice.factIds[0]));
  if (!source) return null;
  const { dataset, pairs } = source;
  const cited = choice.factIds.map((id) => dataset.facts.find((f) => f.id === id));
  const lead = cited[0]!;
  const strength: Strength = strengthOf(lead, pairs);
  const scrub = (s: string) => scrubForAdvertiser(s, dataset.advertiserName, context.planAdvertiser);
  const draft = { id: choice.id, factIds: choice.factIds, headline: choice.headline, source: "ai" as const };
  const look = (compare?: Choice["compare"]) => viewHighlight({ ...draft, ...(compare ? { compare } : {}) }, dataset, pairs, context);

  let view = look(choice.compare);
  if (!view) return null;
  let chartId: string | undefined;
  if (view.visual.kind === "compare") {
    const points = new Set(view.visual.chart.points.map((p) => p.factId));
    chartId = context.charts?.find((c) => c.points.filter((p) => points.has(p.factId)).length * 2 >= Math.min(c.points.length, points.size))?.id;
    if (chartId) view = look()!;
  }
  // An index near average says nothing on its own, however it got here.
  if (view.visual.kind === "average" && isNearAverage(view.visual.index)) return null;

  let headline = scrub(choice.headline);
  let meaning = scrub(choice.meaning);
  if (!choice.edited) {
    const wrong = headlineProblem(headline, cited.filter((f): f is ResearchFact => Boolean(f)), strength, view.visual.kind === "compare");
    if (headline && wrong) onReworded?.(`headline: ${wrong}`);
    if (wrong) headline = "";
    const unsound = meaning ? meaningProblem(meaning, lead, context.absentChannels) : null;
    if (unsound) { onReworded?.(`meaning: ${unsound}`); meaning = ""; }
  }
  if (view.visual.kind === "compare") view = { ...view, visual: { kind: "compare", chart: { ...view.visual.chart, title: headline || view.visual.chart.title } } };
  return {
    id: choice.id,
    headline,
    meaning,
    ...(choice.supports && (meaning || choice.edited) ? { supports: choice.supports } : {}),
    statement: scrub(lead.statement),
    caption: scrub(view.caption),
    datasetId: dataset.id,
    provider: dataset.provider,
    credit: creditForPlan(dataset, context.planAdvertiser, context.providers),
    visual: view.visual,
    shownIds: view.factIds,
    factIds: choice.factIds,
    ...(choice.compare ? { compare: choice.compare } : {}),
    ...(chartId ? { chartId } : {}),
    ...(view.sizeUnknown ? { sizeUnknown: true } : {}),
    ...(choice.edited ? { edited: true } : {}),
    ...(choice.hidden ? { hidden: true } : {}),
  };
}

// ---- Asking for them ----

export const PLAN_HIGHLIGHTS_SYSTEM_INSTRUCTION = `You write the "What the research says" section of a client's media plan. From licensed research figures, pick the few findings that best justify this plan, and say what each means for it. You never write a value: you point at the numbered figures (F1, F2, ...), and code shows their values beside your words.

The reader is the client. They want to know what the data says about their audience or market, and why that makes this plan a good one.

Choosing:
1. At most ${MAX_HIGHLIGHTS} highlights, the strongest first, and 3 is often enough. Fewer is better than filler. An empty list is a good answer when no figure bears on this plan.
2. Each must bear directly on what this client sells and how this plan sells it: what the audience wants from the category, how they watch, browse and buy, whether they are in the market, what competitors do. A trait that only happens to differ from average (a degree, a hobby, a life stage with no tie to the product) is not a highlight, however striking. Each must tell a different story from the others. When the figures show how this audience watches or browses, or where competitors advertise, include the best of those: it backs the media mix. Do not repeat what a listed chart already shows.
3. Notes in brackets come from the data. "stands out": clearly above average and about enough people, so between two relevant findings prefer it. "small group": too few people to lead a highlight. "about average": never present it as a difference. "pinned" and "key highlight": a planner or the research library marked it; a hint, not an order. "may help" names the parts of the plan it was matched to before they were written; judge it again against what they now say.
4. figures: the figure the headline is about comes first. Then add the others it rests on. If the headline says something is the largest, top or leading, cite every figure in that breakdown so it can be checked.

Words:
5. headline: one plain sentence of 4 to 12 words, in the present tense, saying what was found in words the client would use, not the survey's. No numbers and no amounts in words ("half", "twice"). A number that only describes the group or question, such as "under 35", is fine when it is in the figure's own sentence. If the figure says people do NOT do something, so must the headline. Say who it is about. Never widen the place or the group: one ZIP code is "one Troy ZIP code", not "Troy", and a figure for several markets is about those, not "the target markets". Say "more likely" only when an index is given, "most" only when the share is over half, and "some" when it is under 40% ("Some Boston residents", not "Boston residents"). "Some" is for people, never for money: spend is the largest, or it goes to something. Do not compare one figure with another unless rule 8 puts them in one chart.
6. meaning: one sentence of 8 to 25 words linking the finding to a decision in the plan. Word it as support, never as cause: "Supports leading with CTV, where this audience already watches." Not "We chose CTV because...". A figure never "proves" or "confirms" a decision. No numbers, budget shares, promises of results, or channels the plan does not use. Say a channel leads only if it is marked the largest. If the figure only describes the market and supports no decision, say what it tells the client about the opportunity.
7. supports: the one decision (D1, D2, ...) it truly backs up, or empty. The figure must show the thing the decision rests on, not something it might imply: what people watch can support a TV channel, why they buy cannot; a degree says nothing about working from home. Never force a link. Empty is fine.
8. compare: use it only when three or more of the cited figures belong in one chart, otherwise "none".
   - "index": indexes for ONE group in ONE place against the same baseline.
   - "markets": the SAME measure about the same people in three or more places, one figure per place.
   - "shares": three or more percentages that are different answers to the SAME question from ONE group in ONE place.
   label: for a comparison, 1 to 5 words naming what that figure measures, in the figure's own words. Otherwise leave it empty.
9. All of a highlight's figures come from the same source. Do not name the source: the plan credits it.`;

export const planHighlightsSchema = {
  type: "object",
  properties: {
    highlights: {
      type: "array",
      items: {
        type: "object",
        properties: {
          headline: { type: "string" },
          meaning: { type: "string" },
          supports: { type: "string", description: "A ref like D2, or empty." },
          compare: { type: "string", enum: ["none", "index", "markets", "shares"] },
          figures: { type: "array", items: { type: "object", properties: { figure: { type: "string", description: "A ref like F3." }, label: { type: "string" } }, required: ["figure", "label"] } },
        },
        required: ["headline", "meaning", "supports", "compare", "figures"],
      },
    },
  },
  required: ["highlights"],
};

export interface PlanHighlightsAsk {
  input: string;
  figures: Map<string, string>;
  decisions: Map<string, HighlightSupport>;
  /** Where proof may go (partnerProof.ts). */
  places: Map<string, ProofPlace>;
}

/**
 * What the model is shown, or null when the plan holds no figure it could use. Only figures the plan
 * was given, and only where the library still says the same: a figure corrected since reaches a plan
 * when its research is updated, not by appearing beside the old value here.
 */
export function planHighlightsInput(profile: any, datasets: ResearchDataset[], about: { planAdvertiser: string; providers?: PartnerProvider[]; plan: string; places?: { places: Map<string, ProofPlace>; text: string } }): PlanHighlightsAsk | null {
  const evidence = profile?.partnerEvidence as PartnerEvidence | undefined;
  const sources = sourcesFor(datasets, about.planAdvertiser);
  const marked = new Set(datasets.flatMap((d) => (d.highlights ?? []).map((h) => h.factIds[0])));
  const usable = (evidence?.figures ?? []).flatMap((given) => {
    const source = sources.find((s) => s.dataset.id === given.datasetId);
    const fact = source?.dataset.facts.find((f) => f.id === given.id);
    if (!source || !fact) return [];
    const now = toPlanFigure(fact, source.dataset, about.planAdvertiser, about.providers);
    return now.figure === given.figure && now.statement === given.statement ? [{ fact, now, source }] : [];
  });
  if (usable.length === 0) return null;

  const figures = new Map(usable.map((u, i) => [`F${i + 1}`, u.fact.id]));
  const refOf = new Map([...figures].map(([ref, id]) => [id, ref]));
  const lines = usable.map(({ fact, now, source }) => {
    const other = source.pairs.get(fact.id);
    const notes = [
      ...(other ? [`same finding as ${refOf.get(other.id) ?? "another figure"}: ${other.figure}`] : []),
      ...strengthNotes(strengthOf(fact, source.pairs)),
      ...(evidence?.pinned?.includes(fact.id) ? ["pinned"] : []),
      ...(marked.has(fact.id) ? ["key highlight"] : []),
      ...(matchedTo(fact.id, { matches: evidence?.matches ?? [] }) ? [`may help ${matchedTo(fact.id, { matches: evidence?.matches ?? [] })}`] : []),
    ];
    const details = [`figure: ${now.figure}`, `measure: ${now.measure}`, now.population && `population: ${now.population}`, now.geography && `geography: ${now.geography}`, now.period && `period: ${now.period}`, `source: ${now.credit}`].filter(Boolean);
    return `[${refOf.get(fact.id)}] ${now.statement} (${details.join("; ")})${notes.length ? ` [${notes.join("; ")}]` : ""}`;
  });
  const targets = supportTargets(profile);
  const decisions = new Map(targets.map(({ note: _note, ...t }, i): [string, HighlightSupport] => [`D${i + 1}`, t]));
  const charts = (evidence?.charts ?? []).map((c) => `- ${c.title}: ${c.points.map((p) => p.label).join(", ")}`);
  return {
    figures,
    decisions,
    places: about.places?.places ?? new Map(),
    input: [
      `THE PLAN\n${about.plan}`,
      about.places?.text ?? "",
      `DECISIONS IN THE PLAN:\n${targets.map((t, i) => `[D${i + 1}] ${t.label} (${t.note})`).join("\n") || "none"}`,
      charts.length ? `CHARTS ALREADY IN THE PLAN:\n${charts.join("\n")}` : "",
      `FIGURES:\n${lines.join("\n")}`,
    ].filter(Boolean).join("\n\n"),
  };
}

const listOf = (value: unknown): any[] => (Array.isArray(value) ? value : []);
const refIn = (value: unknown) => String(value ?? "").replace(/[[\]\s]/g, "").toUpperCase();
const line = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim();

/** Adds highlights that tell a new story, up to the limit. */
function distinct(list: PartnerHighlight[], start: PartnerHighlight[] = []): PartnerHighlight[] {
  const out = [...start];
  for (const h of list) {
    if (out.length >= MAX_HIGHLIGHTS) break;
    if (!out.some((o) => overlaps({ factIds: o.shownIds }, { factIds: h.shownIds }))) out.push(h);
  }
  return out;
}

/** Turns the model's choices into highlights. A bad headline or meaning costs the words, not the figure. */
export function normalizePlanHighlights(raw: unknown, ask: PlanHighlightsAsk, profile: any, datasets: ResearchDataset[], context: HighlightContext & { newId: () => string; onReworded?: (reason: string) => void }): PartnerHighlight[] {
  const sources = sourcesFor(datasets, context.planAdvertiser);
  return distinct(listOf((raw as any)?.highlights).slice(0, MAX_HIGHLIGHTS * 2).flatMap((item) => {
    const picked = [...new Map(listOf(item?.figures).flatMap((p): Array<[string, string]> => {
      const id = ask.figures.get(refIn(p?.figure));
      return id ? [[id, line(p?.label).slice(0, 48)]] : [];
    })).entries()];
    const source = sources.find((s) => s.dataset.facts.some((f) => f.id === picked[0]?.[0]));
    if (!source) return [];
    // One credit per highlight, so figures from another dataset cannot be under it.
    const own = picked.filter(([id]) => source.dataset.facts.some((f) => f.id === id)).slice(0, MAX_HIGHLIGHT_FIGURES);
    const lead = source.dataset.facts.find((f) => f.id === own[0][0])!;
    if (isSmallGroup(strengthOf(lead, source.pairs))) return [];
    const meaning = line(item?.meaning);
    let supports = ask.decisions.get(refIn(item?.supports));
    const wrong = supportProblem({ meaning, supports }, profile);
    if (wrong) context.onReworded?.(`meaning: ${wrong}`);
    if (wrong) supports = undefined;
    const built = build({
      id: context.newId(),
      headline: line(item?.headline).replace(/\.$/, ""),
      // "Leading with" a channel it is not linked to cannot be checked, so it is not said.
      meaning: wrong || (!supports && LEADING.test(meaning)) ? "" : meaning,
      supports,
      factIds: own.map(([id]) => id),
      ...(COMPARE_KINDS.has(item?.compare) && own.length >= 3 ? { compare: { kind: item.compare as PartnerChartKind, labels: own.map(([, label]) => label) } } : {}),
    }, sources, context, context.onReworded);
    return built ? [built] : [];
  }));
}

/**
 * Highlights built again from the library: ones the planner kept from a preview, or a plan's own after
 * its research is updated. The browser says only which figures and words, never a value.
 */
export function rebuildHighlights(raw: unknown, datasets: ResearchDataset[], context: HighlightContext): PartnerHighlight[] {
  const sources = sourcesFor(datasets, context.planAdvertiser);
  return distinct(listOf(raw).slice(0, MAX_HIGHLIGHTS * 2).flatMap((h) => {
    const factIds = [...new Set(listOf(h?.factIds).filter((id): id is string => typeof id === "string"))].slice(0, MAX_HIGHLIGHT_FIGURES);
    if (typeof h?.id !== "string" || factIds.length === 0) return [];
    const labels = listOf(h?.compare?.labels).map((l) => line(l).slice(0, 48));
    const { section, item, label } = h?.supports ?? {};
    const built = build({
      id: h.id.slice(0, 64),
      headline: line(h.headline).slice(0, 160),
      meaning: line(h.meaning).slice(0, 300),
      ...(typeof section === "string" && typeof label === "string" ? { supports: { section, label: label.slice(0, 120), ...(typeof item === "string" ? { item } : {}) } } : {}),
      factIds,
      ...(COMPARE_KINDS.has(h?.compare?.kind) && labels.length === factIds.length ? { compare: { kind: h.compare.kind, labels } } : {}),
      ...(h.edited === true ? { edited: true } : {}),
      ...(h.hidden === true ? { hidden: true } : {}),
    }, sources, context);
    return built ? [built] : [];
  }));
}

/** New highlights beside the ones a person reworded or hid, which always stay. */
export const mergePlanHighlights = (current: PartnerHighlight[] | undefined, found: PartnerHighlight[]): PartnerHighlight[] =>
  distinct(found, (current ?? []).filter((h) => h.edited || h.hidden));

/** The figures highlights and proof show that the plan's own list lacks: a share found through its index, say. */
export function highlightFigures(highlights: Array<{ shownIds: string[] }>, evidence: PartnerEvidence, datasets: ResearchDataset[], planAdvertiser: string, providers?: PartnerProvider[]): PlanFigure[] {
  const have = new Set((evidence.figures ?? []).map((f) => f.id));
  const wanted = new Set(highlights.flatMap((h) => h.shownIds).filter((id) => !have.has(id)));
  return datasets.flatMap((d) => d.facts.filter((f) => wanted.has(f.id)).map((f) => toPlanFigure(f, d, planAdvertiser, providers)));
}

/** The plan's evidence with highlights and proof on it, and their figures counted like any other it cites. */
export function withPlanHighlights(evidence: PartnerEvidence, highlights: PartnerHighlight[], figures: PlanFigure[], proof?: PartnerProof[]): PartnerEvidence {
  const have = new Set((evidence.figures ?? []).map((f) => f.id));
  return { ...evidence, highlights, ...(proof ? { proof } : {}), ...(evidence.figures ? { figures: [...evidence.figures, ...figures.filter((f) => !have.has(f.id))] } : {}) };
}

/** One figure in place of a chart, for where there is room for only one. */
export function leadVisual(h: PartnerHighlight): HighlightVisual {
  if (h.visual.kind !== "compare") return h.visual;
  const point = h.visual.chart.points.find((p) => p.factId === h.shownIds[0]) ?? h.visual.chart.points[0];
  return h.visual.chart.kind === "index" ? { kind: "average", index: point.value } : { kind: "number", display: point.display };
}

/** "GWI, Q3 2025 - Q2 2026": each source once, for the line under the highlights. */
export function sourceLines(evidence: PartnerEvidence, period: (p: string) => string): string[] {
  return [...new Set(evidence.datasets.map((d) => [d.providerLabel, period(d.period)].filter(Boolean).join(", ")))];
}

/** A finding the planner hid earlier and has now ticked is one they want shown, so the hidden copy goes. */
export const withoutHiddenRepeats = (current: PartnerHighlight[], ticked: PartnerHighlight[]): PartnerHighlight[] =>
  current.filter((h) => !h.hidden || !ticked.some((t) => overlaps({ factIds: h.shownIds }, { factIds: t.shownIds })));
