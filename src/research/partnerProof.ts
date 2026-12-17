// Proof next to each decision: the partner figure that backs up what one part of the plan says, shown
// beside it, wherever one truly applies.
//
// Chosen in the same AI call as "What the research says" (planHighlights.ts) and held to the same
// bargain: the model picks figures and writes one sentence, code supplies every value. Proof is kept
// with the partner evidence, not inside the item it backs up, so recalculating the budget does not
// erase it. Because the plan keeps changing after proof is written, whether a proof still has its place
// is asked each time it is shown.
//
// A figure that does not prove the point but is worth knowing there is shown more lightly, as context. It
// is the same record with a level, so everything that edits, hides, keeps or shares proof covers both.
//
// Whether a figure backs up a point is the model's judgment; what code can check it does, and when
// unsure the answer is no proof. No rule or prompt here may name a partner. Pure: shared by the server
// and the browser.

import { extractFigures } from "../qa/claimLedger";
import { publisherKey } from "../qa/publisherSelection";
import { DEFAULT_CTV_PUBLISHERS } from "../planning/knowledge/ctvPublishers";
import { US_STATES } from "../planning/knowledge/usStates";
import type { GeoEntry } from "../types";
import { topicWords } from "./factRelevance";
import { figureValue, timesAverage } from "./partnerCharts";
import { creditForPlan, scrubForAdvertiser, type PartnerProviderId, type ResearchDataset, type ResearchFact } from "./partnerData";
import { captionBeside, headlineProblem, isNearAverage, isSmallGroup, strengthOf, viewHighlight } from "./partnerHighlights";
import { heldBeside, heldEverywhere } from "./partnerConflicts";
import { absentChannelIn, CAUSE, fundedChannels, sourcesFor, type HighlightContext, type PlanHighlightsAsk } from "./planHighlights";
import { PARTNER_PROOF_SECTION } from "./partnerSections";
import { isPersonaShared } from "./personaVisibility";

/** The part of the plan a proof backs up. */
export interface ProofTarget {
  /** The plan's section key, which is what the page scrolls to. */
  section: string;
  /** A channel id, a publisher's key, a persona's name, a segment's or market's id, or which text. */
  item: string;
  label: string;
  /** A fingerprint of the words it backs up, so a rewrite is noticed. Absent when it backs the choice itself. */
  text?: string;
  /** How a takeaway or recommendation began. They have no id, so this finds one that was reworded. Team only. */
  excerpt?: string;
}

export interface ProofFigure {
  /** The figure as the partner gives it: "68%", "$4,986,715", "1.4x average". */
  display: string;
  /** Beside it: "1.4x average", or the index itself. */
  note?: string;
  /** The partner's own sentence. */
  statement: string;
  /** Who, where and when. */
  caption: string;
}

export interface PartnerProof {
  id: string;
  /** Absent: it backs the place up. "context": about the same subject, and proves nothing. */
  level?: "context";
  /** Context a planner asked for, so it is shown even beside something stronger. */
  chosen?: true;
  target: ProofTarget;
  /** Empty: the partner's sentence is shown. */
  sentence: string;
  /** The one it rests on first. */
  figures: ProofFigure[];
  datasetId: string;
  provider: PartnerProviderId;
  credit: string;
  /** The figures it was written from, one for each of `figures`. */
  factIds: string[];
  /** Every figure shown, including a share found through its index. */
  shownIds: string[];
  /** The rest of the breakdown, when the sentence says its figure leads. Checked, never shown. Team only. */
  againstIds?: string[];
  /** An index whose group size the partner did not report. Team only. */
  sizeUnknown?: boolean;
  /** Someone reworded it or chose to keep it, so finding highlights again leaves it alone. Team only. */
  edited?: boolean;
  hidden?: boolean;
}

/** One shown at each place, and a second behind "More". */
const PROOF_PER_PLACE = 2;
/** One strong number is not stamped across the plan. */
const PLACES_PER_FIGURE = 2;
const MAX_PROOF = 14;
/** Context is easy to find and easy to ignore, so a plan has little of it. */
const MAX_CONTEXT = 4;
const PROOF_FIGURES = 2;
const MAX_SENTENCE = 130;
const MAX_AGAINST = 12;

// ---- The places proof can go ----

export interface ProofPlace {
  /** What the page asks for: "channels/ctv". */
  key: string;
  target: ProofTarget;
  /** What it says, for the model, and for seeing whether it states a figure already. */
  says: string;
  kind: "text" | "persona" | "segment" | "channel" | "publisher" | "market";
  market?: GeoEntry;
}

const squash = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();

/** Small and stable: it only has to change when the words do. */
function fingerprint(...parts: unknown[]): string {
  let hash = 0x811c9dc5;
  for (const ch of parts.map((p) => squash(p).toLowerCase()).join("\n")) hash = Math.imul(hash ^ ch.codePointAt(0)!, 0x01000193) >>> 0;
  return hash.toString(36);
}

/** Old plans hid two sections under another key. */
const HIDDEN_ALIASES: Record<string, string[]> = { deviceShare: ["deviceSplit"], temporal: ["daypart"] };
const isHidden = (profile: any, section: string) => [section, ...(HIDDEN_ALIASES[section] ?? [])].some((key) => (Array.isArray(profile?.hiddenSections) ? profile.hiddenSections : []).includes(key));

/**
 * Every part of the plan that could have proof. A client's list leaves out what they cannot see; a
 * planner's keeps it, since the page shows hidden parts dimmed.
 */
export function proofPlaces(profile: any, viewer: "client" | "team" = "client"): ProofPlace[] {
  const out: ProofPlace[] = [];
  const shown = (section: string) => viewer === "team" || !isHidden(profile, section);
  const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);
  const text = (section: string, item: string, label: string, value: unknown) => {
    const says = squash(value);
    if (says && shown(section)) out.push({ key: `${section}/${item}`, kind: "text", says, target: { section, item, label, text: fingerprint(says) } });
  };

  text("intro", "intro", "Introduction", profile?.intro);
  text("intro", "audienceAnalysis", "Audience analysis", profile?.audienceAnalysis);
  if (shown("personas")) {
    for (const p of list(profile?.personas)) {
      if (!p?.name || (viewer === "client" && !isPersonaShared(p))) continue;
      // Who the persona is and what it does, but not its name: ScoutAI can rename one.
      out.push({
        key: `personas/${personaItem(p.name)}`, kind: "persona",
        says: squash(`${[p.age, p.gender, p.income].filter(Boolean).join("; ")}. Watches: ${p.watch}. Browses: ${p.browse}. Buys: ${p.buy}. ${p.narrative}`),
        target: { section: "personas", item: personaItem(p.name), label: p.name, text: fingerprint(p.age, p.gender, p.income, p.watch, p.browse, p.buy, p.narrative) },
      });
    }
  }
  if (shown("segments")) {
    for (const s of list(profile?.segmentRecommendations)) {
      if (s?.id && s.name) out.push({ key: `segments/${s.id}`, kind: "segment", says: squash(`${s.name}. ${s.justification ?? ""}`), target: { section: "segments", item: s.id, label: s.name, text: fingerprint(s.name) } });
    }
  }
  if (shown("insights")) {
    const items = [
      ...list(profile?.takeaways).map((t, i) => ({ item: "takeaway", i, label: `Takeaway ${i + 1}`, says: squash(t) })),
      ...list(profile?.recommendations).map((r, i) => ({ item: "recommendation", i, label: `Recommendation ${i + 1}`, says: squash(`${r?.title ?? ""}: ${r?.action ?? ""} ${r?.why ?? ""}`) })),
    ];
    for (const { item, i, label, says } of items) {
      if (says.length > 3) out.push({ key: `insights/${item}/${i}`, kind: "text", says, target: { section: "insights", item, label, text: fingerprint(says), excerpt: says.slice(0, 200) } });
    }
  }
  if (shown("geo")) {
    for (const entry of list(profile?.geoTargeting?.entries)) {
      if (entry?.id && entry.name) out.push({ key: `geo/${entry.id}`, kind: "market", says: `${entry.name}, a target market`, market: entry, target: { section: "geo", item: entry.id, label: entry.name } });
    }
  }
  text("domainAffinity", "overview", "Top domains", profile?.browserAndReach?.overview);
  if (shown("domainAffinity")) {
    for (const p of list(profile?.ctvPublishers)) {
      if (p?.publisher) out.push({ key: `domainAffinity/${publisherKey(p.publisher)}`, kind: "publisher", says: squash(`${p.publisher}. ${p.why ?? ""}`), target: { section: "domainAffinity", item: publisherKey(p.publisher), label: p.publisher } });
    }
  }
  text("deviceShare", "overview", "Device share", profile?.deviceTypeIndex?.overview);
  text("demographics", "overview", "Demographics", profile?.demographics?.overview);
  text("temporal", "overview", "Timing", profile?.temporalPatterns?.overview);
  if (shown("channels")) {
    for (const c of fundedChannels(profile)) {
      out.push({ key: `channels/${c.channelId}`, kind: "channel", says: squash(`${c.channelName}, ${c.role ?? ""}. ${c.gapAddressed ?? ""}`), target: { section: "channels", item: c.channelId, label: c.channelName } });
    }
  }
  return out;
}

export const personaItem = (name: unknown) => squash(name).toLowerCase();

// ---- Where each proof stands now ----

export interface PlacedProof {
  proof: PartnerProof;
  place: ProofPlace;
  /** Why a client is not shown it, though its place is still there. */
  changed: string | null;
}

/** A reworded takeaway still shares most of its subject words with the one the proof was written for. */
const SAME_ITEM = 0.5;

export function findPlace(target: ProofTarget, places: ProofPlace[]): ProofPlace | null {
  const same = places.filter((p) => p.target.section === target.section && p.target.item === target.item);
  const exact = same.find((p) => p.target.text === target.text);
  if (exact || target.excerpt === undefined) return exact ?? same[0] ?? null;
  const words = [...topicWords(target.excerpt)];
  const scored = same.map((place) => {
    const theirs = topicWords(place.says);
    return { place, score: words.filter((w) => theirs.has(w)).length / (words.length || 1) };
  }).sort((a, b) => b.score - a.score);
  return scored[0] && scored[0].score >= SAME_ITEM ? scored[0].place : null;
}

/** Shown whatever else is beside it: proof, and context a planner asked for. */
export const standsAlone = ({ proof }: Pick<PlacedProof, "proof">): boolean => !proof.level || Boolean(proof.chosen);

/** Proof by place, in the order it was written. Proof whose item is gone is left out, and returns with it. */
export function placeProof(profile: any, viewer: "client" | "team"): Map<string, PlacedProof[]> {
  const out = new Map<string, PlacedProof[]>();
  const list: PartnerProof[] = profile?.partnerEvidence?.proof ?? [];
  if (list.length === 0 || (viewer === "client" && isHidden(profile, PARTNER_PROOF_SECTION))) return out;
  const places = proofPlaces(profile, viewer);
  const [held, beside] = [heldEverywhere(profile), heldBeside(profile)];
  for (const proof of list) {
    if (proof.shownIds.some((id) => held.has(id) || beside.get(proof.target.section)?.has(id))) continue;
    const place = findPlace(proof.target, places);
    if (!place) continue;
    const changed = place.target.text === proof.target.text ? null : place.kind === "persona" ? "This persona changed" : "The text changed";
    if (viewer === "client" && (proof.hidden || changed)) continue;
    const here = out.get(place.key) ?? [];
    if (viewer === "client" && here.length >= PROOF_PER_PLACE) continue;
    out.set(place.key, [...here, { proof, place, changed }]);
  }
  // Beside proof, context only dilutes it. What a client cannot see does not count as beside it.
  for (const [key, here] of out) {
    if (here.some((p) => !p.proof.level && !p.proof.hidden && !p.changed)) out.set(key, here.filter(standsAlone));
  }
  return out;
}

/** Proof without what is only for the team. */
export const proofForShare = (shown: PlacedProof[]): PartnerProof[] => shown.map(({ proof: { edited: _edited, sizeUnknown: _size, againstIds: _against, target: { excerpt: _excerpt, ...target }, ...p } }) => ({ ...p, target }));

/** A planner read a proof beside the new words and kept it. */
export const keepProof = (placed: PlacedProof): PartnerProof => ({ ...placed.proof, target: placed.place.target, edited: true });

/** Highlights and proof that name a persona follow it to its new name. */
export function renamePersonaInEvidence(profile: any, before: string, after: string): void {
  const evidence = profile?.partnerEvidence;
  const item = personaItem(before);
  for (const p of evidence?.proof ?? []) if (p.target?.section === "personas" && p.target.item === item) p.target = { ...p.target, item: personaItem(after), label: after };
  for (const h of evidence?.highlights ?? []) if (h.supports?.section === "personas" && personaItem(h.supports.item) === item) h.supports = { ...h.supports, item: after, label: after };
}

/** "Supported by Acme Panel", "Context from Acme Panel". The same words on screen, on slides and in exports. */
export const calloutLabel = (proof: Pick<PartnerProof, "level" | "credit">) => `${proof.level ? "Context from" : "Supported by"} ${proof.credit}`;

/** "Acme Panel and Beta Index", each once. */
export const basedCredits = (figures: Array<{ credit: string }>) => [...new Set(figures.map((f) => f.credit))].join(" and ");

// ---- What code can check about a figure and its place ----

const says = (text: string, name: string, flags = "i") => new RegExp(`(?<![\\w])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w+])`, flags).test(text);

/** Whether a figure is about this publisher, and not one whose longer name contains it ("FOX", "FOX News"). */
export function namesPublisher(fact: Pick<ResearchFact, "statement">, publisher: string, known: string[] = DEFAULT_CTV_PUBLISHERS.map((p) => p.name)): boolean {
  const name = publisher.trim();
  const spellings = [name, name.replace(/\+/g, " Plus"), name.replace(/&/g, "and")];
  // A short name can be an ordinary word: "Max", "ION". Only its own capitals count.
  const here = (text: string) => spellings.some((s) => says(text, s, s.length > 4 ? "i" : ""));
  if (!here(fact.statement)) return false;
  const longer = known.filter((k) => publisherKey(k) !== publisherKey(name) && here(k));
  return here(longer.reduce((text, k) => text.replace(new RegExp(k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), " "), fact.statement));
}

const bare = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/\b(?:dma|metro(?:politan)?(?: area)?|state of)\b/g, " ").replace(/\s+/g, " ").trim();
const STATE_NAMES = new Set(US_STATES.map((s) => s.name.toLowerCase()));

/** Whether a figure was measured in this market. A figure for one ZIP code or several places was not. */
export function measuredIn(geography: string, market: GeoEntry): boolean {
  if (!geography.trim() || /;|\band\b|\d{5}/.test(geography)) return false;
  const here = bare(geography);
  const isState = /^[A-Z]{2}$/.test(market.id);
  if (isState) return here === bare(market.name);
  const [places, state] = here.split(/,\s*/);
  // "New York" alone is as likely the state.
  if (STATE_NAMES.has(here) && !/dma|metro|city/i.test(geography)) return false;
  const codes = (state ?? "").toUpperCase().match(/\b[A-Z]{2}\b/g) ?? [];
  if (codes.length > 0 && market.states?.length && !codes.some((c) => market.states!.includes(c))) return false;
  const named = bare(market.name).split(",")[0].split(/[-/]/).map((s) => s.trim()).filter(Boolean);
  return named.includes(places.split(/[-/]/)[0].trim());
}

// A floor, not the judgment: "45% care about cost" holds none of these, so it cannot back a channel.
const MEDIA = /\b(?:tvs?|televisions?|ctv|ott|avod|svod|fast channels?|stream\w*|watch\w*|view(?:s|ed|ers?|ing|ership)|cable|satellite|broadcast\w*|videos?|movies?|shows?|listen\w*|radio|podcasts?|music|audio|social media|facebook|instagram|tiktok|youtube|snapchat|pinterest|linkedin|reddit|twitter|apps?|smartphones?|mobile|devices?|tablets?|screens?|websites?|web|browse\w*|brows(?:er|ing)|search\w*|google|e-?mail\w*|ads?|advertis\w*|display|native|banners?|news(?:papers?)?|magazines?|billboards?|out-of-home|ooh|dooh|gam(?:es?|ing|ers?)|impressions|media)\b/i;
const aboutMedia = (fact: ResearchFact, channelName: string) =>
  fact.measure === "spend" || MEDIA.test(`${fact.statement} ${fact.population}`) || [...topicWords(channelName)].some((w) => topicWords(fact.statement).has(w));

/** Whether the words beside it already give this figure, so proof would only repeat them. */
function alreadySaid(place: ProofPlace, fact: ResearchFact): boolean {
  const value = figureValue(fact);
  if (value === null) return place.says.includes(fact.figure.trim());
  return extractFigures(place.says).some((f) => {
    const digits = Number(f.raw.replace(/[^\d.]/g, ""));
    return f.value === value || digits === value || (value > 1 && value <= 100 && Math.round(value) === digits);
  });
}

/** Why this figure cannot back up this place, whatever the words, or null. */
function misplaced(place: ProofPlace, fact: ResearchFact): string | null {
  if (place.kind === "publisher" && !namesPublisher(fact, place.target.label)) return "the figure does not name the publisher";
  if (place.kind === "market" && !measuredIn(fact.geography, place.market!)) return "the figure was not measured in that market";
  if ((place.kind === "channel" || place.target.section === "deviceShare") && !aboutMedia(fact, place.target.label)) return "the figure is not about media";
  return alreadySaid(place, fact) ? "the text already gives the figure" : null;
}

// ---- Building one ----

type Choice = Pick<PartnerProof, "id" | "level" | "target" | "sentence" | "factIds" | "againstIds" | "edited" | "hidden">;

// A sentence that repeats the number is badly put, and the partner's own words can stand in for it. One
// that says something the figure does not was written to make it fit, so the figure may not fit either.
const BADLY_PUT = /^It (?:states|reads as|is too)/;
// Context says what was found and leaves the link to the reader: any claim about the plan is proof's job.
const ABOUT_THE_PLAN = /\b(?:(?:this|the|our|your) (?:plan|campaign|strategy|section|audience|budget|media mix)|supports?|justif\w+|reinforc\w+|validat\w+|should)\b/i;

/** A proof from its figures as they stand now, or null when it cannot be shown. */
function build(choice: Choice, sources: ReturnType<typeof sourcesFor>, context: HighlightContext, dropped?: (reason: string) => void): PartnerProof | null {
  const source = sources.find((s) => s.dataset.facts.some((f) => f.id === choice.factIds[0]));
  if (!source) return null;
  const { dataset, pairs } = source;
  const scrub = (s: string) => scrubForAdvertiser(s, dataset.advertiserName, context.planAdvertiser);
  const no = (reason: string) => { dropped?.(`${choice.target.label}: ${reason}`); return null; };
  const facts: ResearchFact[] = [];
  const figures: ProofFigure[] = [];
  const shownIds: string[] = [];
  let sizeUnknown = false;
  for (const id of choice.factIds) {
    const fact = dataset.facts.find((f) => f.id === id);
    const view = fact && viewHighlight({ id, factIds: [id], headline: "", source: "ai" }, dataset, pairs, context);
    // A pair is one finding in two forms, so its other half is not a second figure.
    if (!fact || !view || shownIds.includes(id)) continue;
    const v = view.visual;
    if (isSmallGroup(strengthOf(fact, pairs)) || (v.kind === "average" && isNearAverage(v.index))) continue;
    facts.push(fact);
    shownIds.push(...view.factIds);
    sizeUnknown ||= view.sizeUnknown;
    figures.push({
      ...(v.kind === "average" ? { display: v.shareText ?? timesAverage(v.index), note: v.shareText ? timesAverage(v.index) : `index ${v.index}` } : { display: v.kind === "compare" ? fact.figure.trim() : v.display }),
      statement: scrub(fact.statement),
      caption: scrub(view.caption),
    });
  }
  // The sentence is about the first figure, so another cannot be promoted in its place.
  if (facts[0]?.id !== choice.factIds[0]) return no("its figure is about average, or about too few people");
  let sentence = scrub(choice.sentence);
  if (!choice.edited && sentence) {
    const against = (choice.againstIds ?? []).flatMap((id) => dataset.facts.find((f) => f.id === id && !facts.includes(f)) ?? []);
    const wrong = sentenceProblem(sentence, facts, strengthOf(facts[0], pairs), context.absentChannels, against);
    // Context makes no claim to fit, and "most of the spend" is a slip about money, not about people. The
    // partner's own sentence is true in either case.
    const slip = choice.level || facts[0].measure === "spend" || (wrong && BADLY_PUT.test(wrong));
    if (wrong && !slip) return no(wrong);
    if (wrong || (choice.level && ABOUT_THE_PLAN.test(sentence))) sentence = "";
  }
  return {
    id: choice.id,
    ...(choice.level ? { level: choice.level } : {}),
    target: choice.target,
    sentence,
    figures,
    datasetId: dataset.id,
    provider: dataset.provider,
    credit: creditForPlan(dataset, context.planAdvertiser, context.providers),
    factIds: facts.map((f) => f.id),
    shownIds,
    ...(choice.againstIds?.length ? { againstIds: choice.againstIds } : {}),
    ...(sizeUnknown ? { sizeUnknown: true } : {}),
    ...(choice.edited ? { edited: true } : {}),
    ...(choice.hidden ? { hidden: true } : {}),
  };
}

/** Why a proof's sentence says more than its figure does, or null when it is sound. */
export function sentenceProblem(sentence: string, facts: ResearchFact[], strength: Parameters<typeof headlineProblem>[2], absentChannels?: string[], against: ResearchFact[] = []): string | null {
  const wrong = headlineProblem(sentence, [...facts, ...against], strength, false, MAX_SENTENCE);
  if (wrong) return wrong;
  if (CAUSE.test(sentence) && !CAUSE.test(facts[0].statement)) return "It says the figure caused a decision or promises a result. Say what it found";
  return absentChannelIn(sentence.replace(facts[0].statement, ""), (absentChannels ?? []).filter((c) => !facts[0].statement.toLowerCase().includes(c.toLowerCase())));
}

// ---- Asking for it ----

export const PROOF_INSTRUCTION = `PROOF. A second, separate task. The plan can show one figure beside a point it makes, after the words "Supported by", so the client sees the evidence where the decision is. PLACES lists every part of the plan that could have one (P1, P2, ...) and what it says.

10. Work through PLACES one at a time, and for each look for the figure that best backs up what it says. When the research fits the brief, usually several places have proof (often 3 to 8): media types, personas, markets and recommendations as well as text. When the research is about something else, none do, and an empty list is right. The test: a client reading that place and that figure together would say "that supports it". Never force one.
11. What backs up each kind of place:
   - a media type: people using that medium, or what advertisers or competitors spend on it. Use the figure for the same medium under the research's own name for it: ad-supported streaming or video on demand is CTV, browser or web display is display advertising, web or mobile video is online video. Retargeting is showing ads again to people who already visited, so general display spend is only related to it, not proof. A general fact about the audience (what they care about, own or earn) is not proof for a media type.
   - a publisher: the figure names that publisher.
   - a persona or segment: the figure is about people like that, and shows a trait, need or habit the persona is described by, such as why they buy. It need not cover every trait.
   - a market: the figure was measured in that market, and shows why it is worth targeting.
   - written text (introduction, takeaway, recommendation, overview): the figure bears on a specific claim it makes, not only its topic. For a recommendation, it supports doing what it says.
   - an overview of a chart (top domains, device share, demographics, timing): the figure measures the same thing about the same people. A figure about everyone who lives in one market, or about what advertisers spend, is at most context there.
   Leave out a figure the place already states. One that argues against the place is never proof or context: people keeping cable is not proof for people leaving it.
12. because: in a few words, what the place claims and how the figure shows it. objection: then the best objection a sceptical client could make, such as that the figure is about different people, or is as good a reason for the opposite. Both are internal.
13. fit:
   - "direct": the figure is evidence for what the place says.
   - "context": it is not evidence, because the reader would have to assume something it does not show or the objection is a fair one, but it is about the same subject and a client reading that place would be glad to know it. It is shown more lightly, after the word "Context". Example: which screens competitors buy ads on, beside which devices the audience uses.
   - "against": it argues against the place, or gives a different value for what the place measures.
   - "none": it only shares a word or a topic.
   Return an entry for EVERY place marked "chart overview", with the figure that fits it best, even when the fit is "against" or "none": this is how each one gets looked at. Figures whose notes say they may help that part are the first to consider. Then add context for other places that have no proof, when it is worth a client's attention. At most ${MAX_CONTEXT} contexts in the plan, one for a place.
   For context choose the most telling figure: the largest in its breakdown over a smaller one, and one about several markets over one about a single market, even when the same figure is proof elsewhere.
14. sentence: one sentence of 6 to 18 words saying what the figure found, following every rule for a headline in rule 5, so no numbers. "some" is for a share of people: never write it about money, and when the figure is the largest in its breakdown say that it leads instead ("leads", not "most"). It says what the research found, not what the plan should do, names the place or group measured, and does not name the source. For context this matters most: say whose figure it is ("Broadband competitors", "Some Boston households"), and nothing about the plan or why it is shown.
15. figures: one figure, or two from the same source when the second adds to the first. If the sentence says something is the largest or leading, list every other figure in that breakdown in against, so it can be checked; they are not shown. Otherwise leave against empty. Use a figure in at most two places, and prefer different figures for different places. At most ${PROOF_PER_PLACE} proofs for a place.`;

export const proofSchema = {
  type: "array",
  items: {
    type: "object",
    properties: {
      place: { type: "string", description: "A ref like P4." },
      figures: { type: "array", items: { type: "string", description: "A ref like F3." } },
      against: { type: "array", items: { type: "string", description: "A ref like F3." } },
      because: { type: "string" },
      objection: { type: "string" },
      sentence: { type: "string" },
      fit: { type: "string", enum: ["direct", "context", "against", "none"] },
    },
    required: ["place", "figures", "against", "because", "objection", "sentence", "fit"],
  },
};

const LONGEST_PLACE = 900;

/** The places as the model sees them. Some are not on every kind of plan, so the caller can leave them out. */
export function proofInput(profile: any, leaveOut: (place: ProofPlace) => boolean = () => false): { places: Map<string, ProofPlace>; text: string } {
  const places = new Map(proofPlaces(profile).filter((p) => !leaveOut(p)).map((p, i) => [`P${i + 1}`, p]));
  const kind = (p: ProofPlace) => (p.target.item === "overview" ? "chart overview" : kinds[p.kind]);
  const kinds: Record<ProofPlace["kind"], string> = { text: "text", persona: "persona", segment: "audience segment", channel: "media type", publisher: "streaming TV publisher", market: "market" };
  return { places, text: `PLACES:\n${[...places].map(([ref, p]) => `[${ref}] ${p.target.label} (${kind(p)}): ${p.says.slice(0, LONGEST_PLACE)}`).join("\n")}` };
}

const listOf = (value: unknown): any[] => (Array.isArray(value) ? value : []);
const refIn = (value: unknown) => String(value ?? "").replace(/[[\]\s]/g, "").toUpperCase();

/** Adds proof that is new to its place, keeping the limits on places and figures. Proof goes first, so context only fills places left without any. */
function spread(found: PartnerProof[], start: PartnerProof[] = []): PartnerProof[] {
  const out = [...start];
  const placeOf = (t: ProofTarget) => `${t.section}/${t.item}/${t.excerpt !== undefined ? t.text : ""}`;
  for (const p of [...found.filter((f) => !f.level), ...found.filter((f) => f.level)]) {
    const alike = out.filter((o) => o.level === p.level);
    if (alike.length >= (p.level ? MAX_CONTEXT : MAX_PROOF)) continue;
    const here = out.filter((o) => placeOf(o.target) === placeOf(p.target));
    if (here.length >= (p.level ? 1 : PROOF_PER_PLACE) || here.some((o) => o.shownIds.includes(p.shownIds[0]))) continue;
    if (out.filter((o) => o.shownIds.includes(p.shownIds[0])).length >= PLACES_PER_FIGURE) continue;
    out.push(p);
  }
  return out;
}

/** Turns the model's choices into proof. Anything code cannot stand behind is left out. */
export function normalizeProof(raw: unknown, ask: Pick<PlanHighlightsAsk, "figures" | "places">, datasets: ResearchDataset[], context: HighlightContext & { newId: () => string; onDropped?: (reason: string) => void }): PartnerProof[] {
  const sources = sourcesFor(datasets, context.planAdvertiser);
  return spread(listOf((raw as any)?.proof).slice(0, MAX_PROOF * 3).flatMap((item) => {
    const place = ask.places.get(refIn(item?.place));
    if (!place) return [];
    const drop = (reason: string) => { context.onDropped?.(`${place.target.label}: ${reason}`); return []; };
    if (item?.fit !== "direct" && item?.fit !== "context") return drop(item?.fit === "against" ? "argues against it" : "only related");
    const level = item.fit === "context" ? { level: "context" as const } : {};
    const ids = [...new Set(listOf(item?.figures).flatMap((ref) => ask.figures.get(refIn(ref)) ?? []))];
    const source = sources.find((s) => s.dataset.facts.some((f) => f.id === ids[0]));
    if (!source) return [];
    const facts = ids.flatMap((id) => source.dataset.facts.find((f) => f.id === id) ?? []);
    const wrong = misplaced(place, facts[0]);
    if (wrong) return drop(wrong);
    const built = build({
      id: context.newId(),
      ...level,
      target: place.target,
      sentence: squash(item?.sentence),
      factIds: facts.filter((f, i) => i === 0 || !misplaced(place, f)).slice(0, PROOF_FIGURES).map((f) => f.id),
      againstIds: [...new Set(listOf(item?.against).flatMap((ref) => ask.figures.get(refIn(ref)) ?? []))].filter((id) => id !== facts[0].id).slice(0, MAX_AGAINST),
    }, sources, context, context.onDropped);
    return built ? [built] : [];
  }));
}

/** Proof built again from the library. The browser says only which figures, words and place, never a value. */
export function rebuildProof(raw: unknown, datasets: ResearchDataset[], context: HighlightContext): PartnerProof[] {
  const sources = sourcesFor(datasets, context.planAdvertiser);
  return listOf(raw).slice(0, MAX_PROOF * 2).flatMap((p) => {
    const factIds = [...new Set(listOf(p?.factIds).filter((id): id is string => typeof id === "string"))].slice(0, PROOF_FIGURES);
    const t = p?.target;
    if (typeof p?.id !== "string" || factIds.length === 0 || typeof t?.section !== "string" || typeof t.item !== "string") return [];
    const built = build({
      id: p.id.slice(0, 64),
      ...(p.level === "context" ? { level: "context" as const } : {}),
      target: {
        section: t.section.slice(0, 40), item: t.item.slice(0, 120), label: squash(t.label).slice(0, 120),
        ...(typeof t.text === "string" ? { text: t.text.slice(0, 16) } : {}),
        ...(typeof t.excerpt === "string" ? { excerpt: t.excerpt.slice(0, 200) } : {}),
      },
      sentence: squash(p.sentence).slice(0, 240),
      factIds,
      againstIds: [...new Set(listOf(p?.againstIds).filter((id): id is string => typeof id === "string"))].slice(0, MAX_AGAINST),
      ...(p.edited === true ? { edited: true } : {}),
      ...(p.level === "context" && p.chosen === true ? { chosen: true as const } : {}),
      ...(p.hidden === true ? { hidden: true } : {}),
    }, sources, context);
    return built ? [built] : [];
  });
}

/** New proof beside what a person reworded, kept or hid, which always stays. */
export const mergeProof = (current: PartnerProof[] | undefined, found: PartnerProof[]): PartnerProof[] =>
  spread(found, (current ?? []).filter((p) => p.edited || p.hidden));

/** A proof the planner hid earlier and has now ticked is one they want shown, so the hidden copy goes. */
export const withoutHiddenProof = (current: PartnerProof[], ticked: PartnerProof[]): PartnerProof[] =>
  current.filter((p) => !p.hidden || !ticked.some((t) => t.target.section === p.target.section && t.target.item === p.target.item && t.shownIds.includes(p.shownIds[0])));
