// Which of the partner figures a plan was given does it actually cite, and where. Worked out from
// the plan as it reads now, never stored: an edit that removes a figure lowers the count at once.
//
// A number alone proves nothing: "37%" could come from anywhere. A figure counts as cited only when
// the same number appears in the same kind of unit AND the words around it are about the same thing,
// with a lower bar when the partner is named. When unsure it is not counted, because the client is
// told this number. Pure: shared by the server (share links, notices) and the browser.

import { PROFILE_CHARTS } from "../qa/generationIntegrity";
import { collectProse, extractFigures } from "../qa/claimLedger";
import { effectiveBriefSections } from "./executiveBriefSlides";
import { sectionToEditText } from "./executiveBrief";
import { isNationalPlace, placeName, topicWords } from "./factRelevance";
import { isPersonaShared } from "./personaVisibility";
import { partnerForSource, type PartnerEvidence, type PlanFigure } from "./partnerData";
import { parseFigure } from "./partnerReinforcement";
import { clientHighlights } from "./planHighlights";
import { standsAlone, personaItem, placeProof, proofPlaces, type PlacedProof, type ProofPlace } from "./partnerProof";
import { publisherKey } from "../qa/publisherSelection";
import { COMPETITIVE_SECTION, DATA_PARTNERS_SECTION, PARTNER_CHARTS_SECTION } from "./partnerSections";

export interface CitedPlace {
  /** The plan section it is in: what the page scrolls to (data-plan-section). */
  section: string;
  label: string;
}

export interface CitedFigure {
  figure: PlanFigure;
  places: CitedPlace[];
}

export interface FigureUse {
  cited: CitedFigure[];
  /** Given to the plan, but not in anything the client sees. */
  uncited: PlanFigure[];
  /** Pinned by the planner and not cited. */
  missedPins: PlanFigure[];
  /** Cited figures per dataset id. */
  byDataset: Record<string, number>;
}

// ---- Where a claim can be ----

/** Old plans hid some sections under another key. */
const HIDDEN_ALIASES: Record<string, string> = { deviceSplit: "deviceShare", daypart: "temporal", blueprint: "executiveSummary" };

const CHART_SECTIONS: Record<string, string> = { demographics: "demographics", browserAndReach: "domainAffinity", deviceTypeIndex: "deviceShare", temporalPatterns: "temporal" };

function placeOf(path: string): CitedPlace {
  if (path === "intro") return { section: "intro", label: "Introduction" };
  if (path === "audienceAnalysis") return { section: "intro", label: "Audience analysis" };
  if (path.startsWith("takeaways")) return { section: "insights", label: "Key takeaways" };
  if (path.startsWith("recommendations")) return { section: "insights", label: "Recommendations" };
  if (path.startsWith("personas")) return { section: "personas", label: "Personas" };
  if (path.startsWith("demographics")) return { section: "demographics", label: "Demographics" };
  if (path.startsWith("deviceTypeIndex")) return { section: "deviceShare", label: "Device share" };
  if (path.startsWith("temporalPatterns")) return { section: "temporal", label: "Timing" };
  if (path.startsWith("channelStrategy")) return { section: "channels", label: "Channel strategy" };
  if (path.startsWith("executiveSummary")) return { section: "executiveSummary", label: "Executive summary" };
  if (path.startsWith("browserAndReach")) return { section: "domainAffinity", label: "Top domains" };
  return { section: "domainAffinity", label: "CTV publishers" };
}

interface Passage {
  text: string;
  place: CitedPlace;
  /** The part of the plan it is, as partnerProof's places are keyed, for "Based on". */
  key?: string;
}

const OVERVIEWS: Record<string, string> = { ...CHART_SECTIONS, intro: "intro", audienceAnalysis: "intro" };

/** "personas[2].buy" -> "personas/renters". */
function keyOf(path: string, profile: any): string | undefined {
  const [, root, index] = path.match(/^(\w+)(?:\[(\d+)\])?/) ?? [];
  const i = Number(index);
  if (root === "intro" || root === "audienceAnalysis") return `intro/${root}`;
  if (root === "takeaways") return `insights/takeaway/${i}`;
  if (root === "recommendations") return `insights/recommendation/${i}`;
  if (root === "personas") return `personas/${personaItem(profile.personas[i]?.name)}`;
  if (root === "ctvPublishers") return `domainAffinity/${publisherKey(profile.ctvPublishers[i]?.publisher ?? "")}`;
  if (root === "channelStrategy") return `channels/${profile.channelStrategy.mediaPlan.channels[Number(path.match(/channels\[(\d+)\]/)?.[1])]?.channelId}`;
  return OVERVIEWS[root] ? `${OVERVIEWS[root]}/overview` : undefined;
}

/** The plan's prose as the client reads it: hand edits applied, hidden parts left out. */
function clientPassages(profile: any): Passage[] {
  const out: Passage[] = [];
  const overrides = profile?.channelStrategy?.channelOverrides || {};
  const channels = profile?.channelStrategy?.mediaPlan?.channels || [];
  const CHANNEL_PANELS: Record<string, string> = { gapAddressed: "gapAddressed", allocationRationale: "planningRationale", evidence: "evidence" };
  for (const field of collectProse(profile)) {
    if (field.path === "executiveSummary" && profile?.executiveBrief) continue;
    const persona = field.path.match(/^personas\[(\d+)\]/);
    if (persona && !isPersonaShared(profile.personas[Number(persona[1])])) continue;
    const channel = field.path.match(/channels\[(\d+)\]\.(\w+)/);
    if (channel) {
      const panel = CHANNEL_PANELS[channel[2]];
      const override = overrides[channels[Number(channel[1])]?.channelId];
      if (panel && (override?.hiddenPanels?.includes(panel) || override?.fieldEdits?.[panel]?.content !== undefined)) continue;
    }
    out.push({ text: field.text, place: placeOf(field.path), key: keyOf(field.path, profile) });
  }
  for (const { channelId } of channels) {
    const override = overrides[channelId];
    for (const [panel, edit] of Object.entries<any>(override?.fieldEdits || {})) {
      if (typeof edit?.content === "string" && !override.hiddenPanels?.includes(panel)) out.push({ text: edit.content, place: placeOf("channelStrategy"), key: `channels/${channelId}` });
    }
  }
  if (profile?.executiveBrief?.sections) {
    for (const s of effectiveBriefSections(profile.executiveBrief)) {
      const text = s.structured ? sectionToEditText(s.structured) : [s.headline, ...s.bullets.map((b) => `${b.lead}: ${b.text}`)].join("\n");
      out.push({ text, place: placeOf("executiveSummary") });
    }
  }
  for (const c of profile?.partnerEvidence?.allocationChanges || []) {
    out.push({ text: `${c.reason}`, place: { section: DATA_PARTNERS_SECTION, label: "What the partner data changed" } });
  }
  return out;
}

// ---- Numbers ----

type Unit = "percent" | "money" | "multiplier" | "number";

interface Quantity {
  value: number;
  unit: Unit;
  /** How far off another number may be and still be this one, as precisely as this is written. */
  tolerance: number;
}

const SCALES: Array<[RegExp, number]> = [[/(?:trillion)$/i, 1e12], [/(?:billion|b)$/i, 1e9], [/(?:million|m)$/i, 1e6], [/(?:thousand|k)$/i, 1e3]];

/** "$1.8M" -> 1,800,000 give or take 50,000. */
function quantity(raw: string, unit: string): Quantity | null {
  const digits = raw.match(/\d[\d,]*(?:\.(\d+))?/);
  if (!digits) return null;
  const scale = SCALES.find(([re]) => re.test(raw.trim()))?.[1] ?? 1;
  const n = Number(digits[0].replace(/,/g, ""));
  // "$1,830,000" is 1,832,959 rounded to the nearest ten thousand.
  const zeros = scale === 1 && !digits[1] && n >= 1000 ? (String(n).match(/0+$/)?.[0].length ?? 0) : 0;
  return {
    value: n * scale,
    unit: unit === "percent" || unit === "money" || unit === "multiplier" ? unit : "number",
    tolerance: 0.5001 * scale * 10 ** (digits[1] ? -digits[1].length : Math.min(zeros, String(Math.round(n)).length - 1)),
  };
}

/** The ways a figure can be written: an index of 190 is also "1.9x as likely" and "90% more likely". */
function formsOf(f: PlanFigure): Array<{ value: number; unit: Unit; comparison?: "more" | "less" }> {
  const found = extractFigures(f.figure)[0];
  const q = found ? quantity(found.raw, found.unit) : null;
  const value = q?.value ?? parseFigure(f.figure);
  if (value === null || value === undefined) return [];
  if (f.measure === "index") {
    return [
      { value, unit: "number" },
      { value: value / 100, unit: "multiplier" },
      ...(value !== 100 ? [{ value: Math.abs(value - 100), unit: "percent" as const, comparison: value > 100 ? ("more" as const) : ("less" as const) }] : []),
    ];
  }
  const unit: Unit = f.measure === "share" ? "percent" : f.measure === "spend" ? "money" : q?.unit ?? "number";
  return [{ value, unit }];
}

// ---- Words ----

// In nearly every figure about people, so sharing them says nothing about which figure this is.
const GENERIC = new Set([...topicWords("adult adults people person household consumer resident population respondent user users percent percentage share index total number average likely compared group segment million billion dollar year report target targeted plan region area dma city metro partner figure approximately nearly roughly around almost reach used using use say said show shows indicate according found finding survey study")]);
const subjectWords = (text: string) => new Set([...topicWords(text)].filter((w) => !GENERIC.has(w)));

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const names = (text: string, name: string) => name.length > 1 && new RegExp(`(?<!\\w)${escapeRegExp(name)}(?!\\w)`, "i").test(text);

/** Where each sentence starts and ends. "U.S. Census" does not end one. */
function sentences(text: string): Array<{ start: number; end: number }> {
  const out: Array<{ start: number; end: number }> = [];
  let start = 0;
  for (const m of text.matchAll(/(?<![A-Z]\.?[A-Z])(?:[.!?]["”)]?\s+(?=["“(]?[A-Z0-9])|\n+)/g)) {
    out.push({ start, end: m.index! + 1 });
    start = m.index! + m[0].length;
  }
  out.push({ start, end: text.length });
  return out;
}

// ---- Matching ----

const NAMED_WORDS = 1;
const UNNAMED_WORDS = 3;

interface Candidate {
  figure: PlanFigure;
  forms: ReturnType<typeof formsOf>;
  words: Set<string>;
  /** The market it was measured in; empty for a national figure. */
  place: string;
  aliases: string[];
}

function candidates(evidence: PartnerEvidence): Candidate[] {
  return (evidence.figures || []).map((figure) => {
    const dataset = evidence.datasets.find((d) => d.id === figure.datasetId);
    const provider = evidence.providers.find((p) => p.id === dataset?.provider);
    const place = placeName(figure.geography);
    return {
      figure,
      forms: formsOf(figure),
      words: subjectWords(`${figure.statement} ${figure.population} ${figure.geography}`),
      place: place.length >= 4 && !isNationalPlace(place) ? place : "",
      aliases: [figure.credit, ...(provider && provider.id !== "other" ? [provider.name] : []), ...(provider?.id === "census" ? ["census", "acs"] : [])],
    };
  });
}

function citedInText(passage: Passage, all: Candidate[], places: string[], found: (c: Candidate, named: boolean, sentence: string) => void) {
  const { text } = passage;
  const spans = sentences(text);
  for (const claim of extractFigures(text)) {
    const q = quantity(claim.raw, claim.unit);
    if (!q) continue;
    const at = spans.findIndex((s) => claim.index >= s.start && claim.index < s.end);
    const span = spans[Math.max(0, at)];
    const sentence = text.slice(span.start, span.end);
    // "Resonate tracked four markets. 37% rent." still names its source.
    const nearby = text.slice(spans[Math.max(0, at - 1)].start, span.end);
    const after = text.slice(claim.index + claim.raw.length, claim.index + claim.raw.length + 14);
    const comparison = /^\s*(more|higher|above)\b/i.test(after) ? "more" : /^\s*(less|lower|below)\b/i.test(after) ? "less" : undefined;
    const words = subjectWords(sentence);
    const placesHere = places.filter((p) => names(sentence, p));
    const partnersHere = new Set(all.filter((c) => c.aliases.some((a) => names(sentence, a))).map((c) => c.figure.datasetId));

    let best: Candidate | null = null;
    let bestScore = 0;
    let bestNamed = false;
    for (const c of all) {
      const sameNumber = c.forms.some((f) => f.unit === q.unit && f.comparison === comparison && Math.abs(f.value - q.value) <= q.tolerance + 1e-9);
      if (!sameNumber) continue;
      const named = c.aliases.some((a) => names(nearby, a));
      // Credited to another partner, or about another market: the same number by chance.
      if (partnersHere.size > 0 && !partnersHere.has(c.figure.datasetId)) continue;
      if (c.place && placesHere.length > 0 && !placesHere.includes(c.place)) continue;
      const shared = [...c.words].filter((w) => words.has(w)).length;
      // A short statement may have only two words of its own to share.
      const needed = named ? NAMED_WORDS : Math.min(UNNAMED_WORDS, Math.max(2, c.words.size));
      if (shared < needed) continue;
      const score = shared + (named ? 1 : 0);
      if (score > bestScore) { best = c; bestScore = score; bestNamed = named; }
    }
    if (best) found(best, bestNamed, sentence);
  }
}

const GENDER_WORDS: Record<string, string> = { female: "women", male: "men", women: "female", men: "male" };

/** A chart point counts when its source credits the partner and its label is in the figure's sentence. */
function citedInCharts(profile: any, evidence: PartnerEvidence, all: Candidate[], found: (c: Candidate, place: CitedPlace) => void) {
  for (const chart of PROFILE_CHARTS) {
    const points = profile?.[chart.section]?.[chart.key];
    const list: any[] = Array.isArray(points) ? points : [];
    // Points written from a partner's figure say which. It counts while they still add up to it, so an
    // edited chart stops crediting the partner.
    for (const c of all) {
      const own = list.filter((p) => p?.partnerFigureId === c.figure.id);
      if (own.length === 0) continue;
      const total = own.reduce((sum, p) => sum + Number(p.value), 0);
      if (c.forms.some((f) => !f.comparison && f.unit !== "multiplier" && Math.abs(f.value - total) <= 0.11)) found(c, { section: CHART_SECTIONS[chart.section], label: `${chart.label} chart` });
    }
    for (const point of list) {
      if (point?.isModeled || point?.partnerFigureId) continue;
      const provider = partnerForSource(point?.source, evidence);
      const value = Number(point?.value ?? point?.index);
      if (!provider || !Number.isFinite(value)) continue;
      const label = String(point?.range ?? point?.gender ?? point?.bracket ?? point?.domain ?? point?.device ?? point?.day ?? point?.hour ?? "").toLowerCase().replace(/\.(com|org|net|tv)\b/, "");
      const tokens: string[] = label.match(/[a-z]{3,}|\d+k?/g) ?? [];
      const match = all.find((c) => {
        const dataset = evidence.datasets.find((d) => d.id === c.figure.datasetId);
        const about = `${c.figure.statement} ${c.figure.population}`.toLowerCase();
        return dataset?.provider === provider.id
          && c.forms.some((f) => f.unit !== "multiplier" && !f.comparison && Math.abs(f.value - value) <= 0.051)
          && tokens.length > 0 && tokens.every((t) => [t, `${t}s`, GENDER_WORDS[t]].some((w) => w && names(about, w)));
      });
      if (match) found(match, { section: CHART_SECTIONS[chart.section], label: `${chart.label} chart` });
    }
  }
}

/** The competitive panel's values were read from these figures, so showing one cites it. */
function citedInLandscape(evidence: PartnerEvidence, all: Candidate[], found: (c: Candidate) => void) {
  const l = evidence.competitive;
  if (!l) return;
  const shown: Array<{ name: string; value: number; measure: "spend" | "share" }> = [];
  const add = (name: string | undefined, value: number | undefined, measure: "spend" | "share") => { if (name && value !== undefined) shown.push({ name, value, measure }); };
  for (const row of [...(l.competitors || []), ...(l.mediaTypes || [])]) add(row.name, row.spend, "spend");
  for (const m of l.markets || []) { add(m.market, m.totalSpend, "spend"); add(m.leader, m.leaderSpend, "spend"); add(m.market, m.leaderShare, "share"); }
  for (const { name, value, measure } of shown) {
    const match = all.find((c) => c.figure.datasetId === l.datasetId && c.figure.measure === measure
      && c.forms.some((f) => Math.abs(f.value - value) <= Math.max(0.051, value * 1e-6))
      && `${c.figure.statement} ${c.figure.population} ${c.figure.geography}`.toLowerCase().includes(name.toLowerCase()));
    if (match) found(match);
  }
}

// "According to Pew Research", "Nielsen reports": the number beside it has a source already.
const CREDITS_SOMEONE = /\b(?:[Aa]ccording to|[Pp]er|[Dd]ata from|(?:reported|published|found|measured) by)\s+(?:the\s+)?[A-Z]|\b[A-Z][\w.&/]*(?:\s+[A-Z][\w.&/]*)*(?:'s)?\s+(?:(?:data|research|studies|study|surveys?|analysis|estimates)\s+)?(?:reports?|reported|finds|found|shows?|reveals?|indicates?|estimates?|estimated)\b/;

export interface BasedOn {
  place: ProofPlace;
  /** The partner figures that part of the plan states. */
  figures: PlanFigure[];
}

/**
 * The parts of the plan that state a partner's figure, by place. Never stored: it is the credit for a
 * number on screen, so it follows every edit, and it goes only when the number does.
 *
 * Stricter than the count in figureUse. This is printed beside one sentence as its source, so a
 * sentence that credits someone else is left alone even when a partner has the same number.
 */
export function basedOn(profile: any): Map<string, BasedOn> {
  const out = new Map<string, BasedOn>();
  const evidence = profile?.partnerEvidence as PartnerEvidence | undefined;
  if (!evidence?.figures?.length) return out;
  const all = candidates(evidence);
  const knownPlaces = [...new Set(all.map((c) => c.place).filter(Boolean))];
  const places = new Map(proofPlaces(profile).map((p) => [p.key, p]));
  const found = (key: string | undefined, c: Candidate) => {
    const place = key && places.get(key);
    if (!place) return;
    const here = out.get(place.key) ?? { place, figures: [] };
    if (!here.figures.includes(c.figure)) here.figures.push(c.figure);
    out.set(place.key, here);
  };
  for (const passage of clientPassages(profile)) citedInText(passage, all, knownPlaces, (c, named, sentence) => { if (named || !CREDITS_SOMEONE.test(sentence)) found(passage.key, c); });
  citedInCharts(profile, evidence, all, (c, place) => found(`${place.section}/overview`, c));
  return out;
}

/** Proof and context as each is shown. A part that already credits a partner for what it says needs no context. */
export function shownProof(profile: any, viewer: "client" | "team", based = basedOn(profile)): Map<string, PlacedProof[]> {
  const out = placeProof(profile, viewer);
  for (const [key, here] of out) {
    if (!based.has(key)) continue;
    const kept = here.filter(standsAlone);
    if (kept.length) out.set(key, kept);
    else out.delete(key);
  }
  return out;
}

export interface Callouts {
  place: ProofPlace;
  based: PlanFigure[];
  proofs: PlacedProof[];
}

/** Every part of the plan partner research helped, in the plan's order, with how it helped. */
export function planCallouts(profile: any, viewer: "client" | "team"): Map<string, Callouts> {
  const based = basedOn(profile);
  const proofs = shownProof(profile, viewer, based);
  return new Map(proofPlaces(profile, viewer).flatMap((place): Array<[string, Callouts]> => {
    const here = { place, based: based.get(place.key)?.figures ?? [], proofs: proofs.get(place.key) ?? [] };
    return here.based.length || here.proofs.length ? [[place.key, here]] : [];
  }));
}

/** The proof a client sees, and the only proof anything shown to a client may use. */
export const clientProof = (profile: any): PlacedProof[] => [...shownProof(profile, "client").values()].flat();

/** Which figures the plan cites, or null for a plan that has no record of the figures it was given. */
export function figureUse(profile: any): FigureUse | null {
  const evidence = profile?.partnerEvidence as PartnerEvidence | undefined;
  if (!evidence?.figures) return null;
  const hidden = new Set<string>((Array.isArray(profile.hiddenSections) ? profile.hiddenSections : []).map((key: string) => HIDDEN_ALIASES[key] ?? key));
  const all = candidates(evidence);
  const knownPlaces = [...new Set(all.map((c) => c.place).filter(Boolean))];
  const places = new Map<string, CitedPlace[]>();
  const found = (c: Candidate, place: CitedPlace) => {
    if (hidden.has(place.section)) return;
    const list = places.get(c.figure.id) ?? [];
    if (!list.some((p) => p.label === place.label)) list.push(place);
    places.set(c.figure.id, list);
  };
  for (const passage of clientPassages(profile)) citedInText(passage, all, knownPlaces, (c) => found(c, passage.place));
  citedInCharts(profile, evidence, all, found);
  citedInLandscape(evidence, all, (c) => found(c, { section: COMPETITIVE_SECTION, label: "Competitive landscape" }));

  for (const chart of evidence.charts || []) {
    if (chart.hidden) continue;
    for (const point of chart.points) {
      const c = all.find((x) => x.figure.id === point.factId);
      if (c) found(c, { section: PARTNER_CHARTS_SECTION, label: `Chart: ${chart.title}` });
    }
  }

  for (const h of clientHighlights(profile)) {
    for (const id of h.shownIds) {
      const c = all.find((x) => x.figure.id === id);
      if (c) found(c, { section: DATA_PARTNERS_SECTION, label: "What the research says" });
    }
  }

  for (const { proof, place } of clientProof(profile)) {
    for (const id of proof.shownIds) {
      const c = all.find((x) => x.figure.id === id);
      if (c) found(c, { section: place.target.section, label: `${proof.level ? "Context" : "Proof"}: ${place.target.label}` });
    }
  }

  const cited = evidence.figures.filter((f) => places.has(f.id)).map((figure) => ({ figure, places: places.get(figure.id)! }));
  // Figures the plan argues with come before those that only fill a row of the competitive panel.
  const inProse = (c: CitedFigure) => c.places.some((p) => p.section !== COMPETITIVE_SECTION && p.section !== PARTNER_CHARTS_SECTION);
  cited.sort((a, b) => Number(inProse(b)) - Number(inProse(a)));
  const uncited = evidence.figures.filter((f) => !places.has(f.id));
  const byDataset: Record<string, number> = {};
  for (const { figure } of cited) byDataset[figure.datasetId] = (byDataset[figure.datasetId] ?? 0) + 1;
  return { cited, uncited, missedPins: uncited.filter((f) => evidence.pinned?.includes(f.id)), byDataset };
}

/** The planner's notice for each pinned figure the finished plan does not use. */
export const missedPinNotice = (f: PlanFigure) => `Pinned but not used: ${f.statement} (${f.credit}). The writer found no place it fit. Add it where you want it, or unpin it.`;
