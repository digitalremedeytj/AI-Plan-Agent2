// Who a partner dataset is useful to: the one advertiser it was made for, others in its verticals, or
// anyone. Suggestions used to match loose words and shared markets, so a beauty brand in Boston was
// offered fiber ad spend because both named Boston. Labels a person has confirmed replace that.
//
// Internal only: a tag can name a client, so nothing here may reach a plan's client-facing fields.
// Pure, shared by the server and the browser.

import { isNationalPlace, placeName, topicWords } from "./factRelevance";
import { FRESHNESS_LABELS, freshnessOf, newestFirst } from "./libraryHealth";
import { toAdvertiserKey, type ResearchDatasetSummary } from "./partnerData";

// --- verticals ------------------------------------------------------------------------

export interface Vertical {
  /** Fixed, so renaming a vertical does not orphan the datasets and plans that use it. */
  id: string;
  name: string;
  /** What belongs here, for the AI and for whoever labels: several verticals overlap. */
  hint: string;
  /** Kept for records that use it, but no longer offered. Verticals are never deleted. */
  retired?: boolean;
}

export const OTHER_VERTICAL = "other";

export const DEFAULT_VERTICALS: Vertical[] = [
  { id: "automotive", name: "Automotive", hint: "" },
  { id: "media-entertainment", name: "Media & Entertainment", hint: "Includes streaming, sports, video games, casinos and gambling." },
  { id: "healthcare-medical", name: "Healthcare & Medical", hint: "Care, pharma and medical devices. Gyms and supplements are Fitness & Wellness." },
  { id: "ecommerce", name: "eCommerce", hint: "Sells mainly online." },
  { id: "professional-services", name: "Professional Services", hint: "Legal, accounting, consulting, staffing." },
  { id: "home-services-trades", name: "Home Services & Trades", hint: "HVAC, plumbing, roofing, remodeling." },
  { id: "technology-software", name: "Technology & Software", hint: "Hardware, software and electronics. Internet and phone providers are Telecommunications." },
  { id: "education", name: "Education", hint: "" },
  { id: "retail", name: "Retail", hint: "Sells mainly through stores. Use with eCommerce when it is both." },
  { id: "cpg", name: "CPG", hint: "The brand that makes the product, not the store that sells it." },
  { id: "finance-banking", name: "Finance / Banking", hint: "Includes insurance." },
  { id: "real-estate", name: "Real Estate", hint: "" },
  { id: "non-profit-charities", name: "Non-Profit & Charities", hint: "" },
  { id: "travel-tourism", name: "Travel & Tourism", hint: "" },
  { id: "manufacturing-industrial", name: "Manufacturing & Industrial", hint: "" },
  { id: "fitness-wellness", name: "Fitness & Wellness", hint: "" },
  { id: "political", name: "Political", hint: "Campaigns, causes and ballot measures." },
  { id: "government", name: "Government", hint: "Public agencies and programs." },
  { id: "telecommunications", name: "Telecommunications", hint: "Internet, fiber, wireless and cable providers." },
  { id: "qsr", name: "QSR", hint: "Quick-service and fast-casual restaurants." },
  { id: OTHER_VERTICAL, name: "Other", hint: "Nothing else fits." },
];

export const MAX_DATASET_VERTICALS = 5;
export const MAX_BRIEF_VERTICALS = 2;
export const MAX_TAGS = 8;
const MAX_VERTICALS = 60;

const clean = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

/**
 * An admin's edited list, made safe to store. A vertical missing from the edit is retired, never
 * dropped, since records may use it; "Other" cannot be retired, because it is where the rest go.
 */
export function normalizeVerticalList(raw: unknown, current: Vertical[]): Vertical[] {
  const out: Vertical[] = [];
  const names = new Set<string>();
  for (const item of Array.isArray(raw) ? raw : []) {
    const name = clean((item as any)?.name, 60);
    if (!name || names.has(name.toLowerCase()) || out.length >= MAX_VERTICALS) continue;
    const known = current.find((v) => v.id === (item as any)?.id);
    let id = known?.id ?? slug(name);
    // A new name may make an id an older vertical has, e.g. one that was renamed away from it.
    for (let n = 2; !known && (current.some((v) => v.id === id) || out.some((v) => v.id === id)); n++) id = `${slug(name)}-${n}`;
    if (!id || out.some((v) => v.id === id)) continue;
    names.add(name.toLowerCase());
    out.push({ id, name, hint: clean((item as any)?.hint, 200), ...((item as any)?.retired === true && id !== OTHER_VERTICAL ? { retired: true } : {}) });
  }
  for (const v of current) if (!out.some((o) => o.id === v.id)) out.push(v.id === OTHER_VERTICAL ? v : { ...v, retired: true });
  return out;
}

/** Known vertical ids, in the order given. */
export function normalizeVerticalIds(raw: unknown, verticals: Vertical[], max: number): string[] {
  const known = new Set(verticals.map((v) => v.id));
  return [...new Set((Array.isArray(raw) ? raw : []).filter((id): id is string => typeof id === "string" && known.has(id)))].slice(0, max);
}

export const verticalName = (id: string, verticals: Vertical[]) => verticals.find((v) => v.id === id)?.name ?? id;

// --- tags -----------------------------------------------------------------------------

/**
 * Kinds of data rather than subjects. Every brief wants "media habits", so sharing one of these
 * says nothing about fit; they are for filtering, and never earn a suggestion.
 */
export const DATA_TYPE_TAGS = ["competitive spend", "media habits", "demographics", "purchase behavior", "life stage", "values & motivations", "market size", "internet & devices"];
const DATA_TYPE_SET = new Set(DATA_TYPE_TAGS);
export const isSubjectTag = (tag: string) => !DATA_TYPE_SET.has(tag);

/** Lower case, so "Media Habits" and "media habits" are one tag. */
export function normalizeTags(raw: unknown, max = MAX_TAGS): string[] {
  return [...new Set((Array.isArray(raw) ? raw : []).map((t) => clean(t, 40).toLowerCase().replace(/^#+/, "").trim()).filter((t) => t.length >= 2))].slice(0, max);
}

/** Every tag in the library, most used first, then the starter tags not yet used. */
export function tagsInUse(datasets: Array<Pick<ResearchDatasetSummary, "tags">>): string[] {
  const counts = new Map<string, number>();
  for (const d of datasets) for (const tag of d.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  const used = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag]) => tag);
  return [...used, ...DATA_TYPE_TAGS.filter((tag) => !counts.has(tag))];
}

// --- who a dataset is for -------------------------------------------------------------

export type DatasetAudience = "advertiser" | "vertical" | "any";
export const DATASET_AUDIENCES: DatasetAudience[] = ["advertiser", "vertical", "any"];
export const DATASET_AUDIENCE_LABELS: Record<DatasetAudience, string> = {
  advertiser: "This advertiser only",
  vertical: "Same vertical",
  any: "Any advertiser",
};

export interface DatasetLabels {
  audience?: DatasetAudience;
  verticals?: string[];
  tags?: string[];
}

type Labeled = DatasetLabels & { advertiserName: string; labelsConfirmedAt?: string };

/** Research made for someone is theirs alone until a person widens it. Undefined: nobody has said. */
export function audienceOf(dataset: Labeled): DatasetAudience | undefined {
  return dataset.audience ?? (dataset.advertiserName.trim() ? "advertiser" : undefined);
}

export const needsLabels = (dataset: Labeled) => !dataset.labelsConfirmedAt;

/** Labels as they may be stored: "this advertiser only" needs an advertiser. */
export function normalizeLabels(raw: any, context: { advertiserName: string; verticals: Vertical[] }): Required<Pick<DatasetLabels, "verticals" | "tags">> & Pick<DatasetLabels, "audience"> {
  const asked = DATASET_AUDIENCES.includes(raw?.audience) ? (raw.audience as DatasetAudience) : undefined;
  const audience = asked === "advertiser" && !context.advertiserName.trim() ? undefined : asked;
  return {
    ...(audience ? { audience } : {}),
    verticals: normalizeVerticalIds(raw?.verticals, context.verticals, MAX_DATASET_VERTICALS),
    tags: normalizeTags(raw?.tags),
  };
}

/** Why labels cannot be confirmed yet, or null. */
export function labelProblem(dataset: Labeled): string | null {
  const audience = audienceOf(dataset);
  if (!audience) return "Choose who this research is for.";
  if (audience === "advertiser" && !dataset.advertiserName.trim()) return "Add the advertiser it was prepared for.";
  if (audience === "vertical" && !(dataset.verticals ?? []).length) return "Choose at least one vertical.";
  return null;
}

// --- suggestions ----------------------------------------------------------------------

export interface ResearchBrief {
  advertiserName: string;
  text: string;
  geography: string;
  verticals: string[];
  tags: string[];
}

export interface ResearchSuggestions {
  /** Offered, best first, each with a reason a planner can judge. Never ticked for them. */
  suggested: Array<{ id: string; reason: string }>;
  /** In the brief's vertical but about something else: listed, folded away. */
  sameVertical: string[];
}

/**
 * Other advertisers' research that fits a brief. A shared vertical is not enough (Media &
 * Entertainment holds both streaming and casinos), and a shared market only counts beside a shared
 * vertical or for research marked as useful to anyone.
 */
export function suggestResearch(datasets: ResearchDatasetSummary[], brief: ResearchBrief, verticals: Vertical[], max = 3): ResearchSuggestions {
  const own = toAdvertiserKey(brief.advertiserName);
  const briefWords = topicWords(brief.text);
  const briefTags = new Set(brief.tags.filter(isSubjectTag));
  const geography = brief.geography.toLowerCase();
  const scored: Array<{ id: string; reason: string; score: number }> = [];
  const library = newestFirst(datasets);
  const sameVertical: string[] = [];

  for (const d of library) {
    const audience = audienceOf(d);
    if (d.archived || needsLabels(d) || d.factCounts.approved === 0 || !audience || audience === "advertiser" || (own && d.advertiserKey === own)) continue;
    // "Other" is where unrelated leftovers go, so sharing it is not a match.
    const shared = (d.verticals ?? []).filter((id) => id !== OTHER_VERTICAL && brief.verticals.includes(id));
    if (audience === "vertical" && shared.length === 0) continue;

    const subjectTags = (d.tags ?? []).filter(isSubjectTag);
    const tagHits = subjectTags.filter((tag) => briefTags.has(tag) || [...topicWords(tag)].some((w) => briefWords.has(w)));
    // The free-text topic only speaks for research with no subject tags: "Commercial gaming" reads as
    // video games to a word match, where its tag says gambling.
    const wordHits = subjectTags.length > 0 ? [] : [...topicWords(d.category)].filter((w) => briefWords.has(w));
    const marketHits = d.markets.filter((m) => {
      const place = placeName(m);
      return place.length >= 4 && !isNationalPlace(place) && geography.includes(place);
    });
    if (tagHits.length + wordHits.length + marketHits.length === 0) {
      if (shared.length > 0) sameVertical.push(d.id);
      continue;
    }
    const about = tagHits.length > 0 ? tagHits.slice(0, 2).join(", ") : wordHits.length > 0 ? d.category : "";
    scored.push({
      id: d.id,
      score: shared.length * 4 + tagHits.length * 4 + Math.min(wordHits.length, 3) * 3 + Math.min(marketHits.length, 3) * 2,
      reason: [
        shared.length > 0 ? shared.map((id) => verticalName(id, verticals)).join(", ") : DATASET_AUDIENCE_LABELS.any,
        about && `about ${about}`,
        marketHits.length > 0 && `covers ${marketHits.slice(0, 2).join(", ")}${marketHits.length > 2 ? ` +${marketHits.length - 2}` : ""}`,
      ].filter(Boolean).join(" · "),
    });
  }
  // The sort is stable, so ties go to newer data.
  scored.sort((a, b) => b.score - a.score);
  return {
    suggested: scored.slice(0, max).map(({ id, reason }) => ({ id, reason })),
    // A good match past the cap is still worth finding.
    sameVertical: [...scored.slice(max).map((s) => s.id), ...sameVertical],
  };
}

// --- library filters ------------------------------------------------------------------

export type LibraryStatus = "review" | "labels" | "failed" | "old" | "undated";
export interface LibraryFilter {
  query: string;
  audience: "" | DatasetAudience;
  vertical: string;
  tag: string;
  provider: string;
  market: string;
  status: "" | LibraryStatus;
}
export const NO_FILTER: LibraryFilter = { query: "", audience: "", vertical: "", tag: "", provider: "", market: "", status: "" };

const matchesStatus = (d: ResearchDatasetSummary, status: LibraryStatus) =>
  status === "review" ? d.factCounts.pending > 0
    : status === "labels" ? needsLabels(d)
    : status === "failed" ? d.extraction.status === "failed"
    : freshnessOf(d).state === (status === "old" ? "old" : "unknown");

export function filterLibrary(datasets: ResearchDatasetSummary[], filter: LibraryFilter, verticals: Vertical[] = []): ResearchDatasetSummary[] {
  const q = filter.query.trim().toLowerCase();
  return datasets.filter((d) =>
    (!filter.audience || audienceOf(d) === filter.audience)
    && (!filter.vertical || (d.verticals ?? []).includes(filter.vertical))
    && (!filter.tag || (d.tags ?? []).includes(filter.tag))
    && (!filter.provider || d.provider === filter.provider)
    && (!filter.market || d.markets.some((m) => placeName(m) === filter.market))
    && (!filter.status || matchesStatus(d, filter.status))
    && (!q || [d.title, d.advertiserName, d.providerLabel, d.provider, d.category, ...d.markets, ...(d.tags ?? []), ...(d.verticals ?? []).map((id) => verticalName(id, verticals))].join(" ").toLowerCase().includes(q)));
}

export interface FilterOption { value: string; label: string; count: number }

/** What each filter can be set to, with how many uploads each choice would show given the others. */
export function filterOptions(datasets: ResearchDatasetSummary[], filter: LibraryFilter, verticals: Vertical[]): Record<"audience" | "vertical" | "tag" | "market" | "provider" | "status", FilterOption[]> {
  const tally = (key: keyof LibraryFilter, valuesOf: (d: ResearchDatasetSummary) => Array<[string, string]>): FilterOption[] => {
    const options = new Map<string, FilterOption>();
    // The choice in force stays listed even when the other filters leave it empty.
    for (const d of filter[key] ? datasets : []) for (const [value, label] of valuesOf(d)) if (value === filter[key]) options.set(value, { value, label, count: 0 });
    for (const d of filterLibrary(datasets, { ...filter, [key]: "" }, verticals)) {
      for (const [value, label] of new Map(valuesOf(d))) {
        const option = options.get(value) ?? { value, label, count: 0 };
        option.count++;
        options.set(value, option);
      }
    }
    return [...options.values()].sort((a, b) => a.label.localeCompare(b.label));
  };
  const marketLabel = (m: string) => m.split(/,| - |\//)[0].replace(/\bDMA\b/i, "").trim();
  return {
    audience: tally("audience", (d) => { const a = audienceOf(d); return a ? [[a, DATASET_AUDIENCE_LABELS[a]]] : []; }),
    vertical: tally("vertical", (d) => (d.verticals ?? []).map((id) => [id, verticalName(id, verticals)])),
    tag: tally("tag", (d) => (d.tags ?? []).map((t) => [t, t])),
    market: tally("market", (d) => d.markets.filter((m) => placeName(m)).map((m) => [placeName(m), marketLabel(m)])),
    provider: tally("provider", (d) => [[d.provider, d.provider]]),
    status: tally("status", (d) => ([["review", "To review"], ["labels", "Needs labels"], ["failed", "Could not be read"], ["old", FRESHNESS_LABELS.old], ["undated", FRESHNESS_LABELS.unknown]] as Array<[LibraryStatus, string]>).filter(([s]) => matchesStatus(d, s))),
  };
}

// --- AI suggestions -------------------------------------------------------------------

const verticalLines = (verticals: Vertical[]) => verticals.filter((v) => !v.retired).map((v) => `- ${v.id}: ${v.name}${v.hint ? `. ${v.hint}` : ""}`).join("\n");

/** Shared by the upload reader and the "Suggest labels" pass, so both label alike. */
export function labelingRules(verticals: Vertical[], knownTags: string[]): string {
  return `AUDIENCE: who else could use this research in a media plan.
- "advertiser": only the advertiser it was prepared for. Its figures are about that advertiser's own customers, brand or sites.
- "vertical": other advertisers in the same vertical would find it useful.
- "any": broad enough for any advertiser, e.g. Census households or general media habits.

VERTICALS (ids; the 1 or 2 it is really about, up to ${MAX_DATASET_VERTICALS}; "${OTHER_VERTICAL}" only when nothing fits):
${verticalLines(verticals)}

TAGS (3 to 6, lower case, 1-3 words each):
- Include every kind of data it holds, worded exactly as here: ${DATA_TYPE_TAGS.join(", ")}.
- Add 1 to 3 subject tags for what it is specifically about, e.g. "home internet", "gambling", "pet food".
- Reuse a tag already in use when it means the same thing: ${knownTags.filter(isSubjectTag).slice(0, 80).join(", ") || "(none yet)"}.
- Never use a client's or agency's name, a market or a year as a tag.`;
}

export const labelSuggestionSchema = {
  type: "object",
  properties: {
    datasets: {
      type: "array",
      items: {
        type: "object",
        properties: {
          ref: { type: "string" },
          audience: { type: "string", enum: [...DATASET_AUDIENCES] },
          verticals: { type: "array", items: { type: "string" } },
          tags: { type: "array", items: { type: "string" } },
        },
        required: ["ref", "audience", "verticals", "tags"],
      },
    },
  },
  required: ["datasets"],
};

export function labelSuggestionPrompt(datasets: ResearchDatasetSummary[], verticals: Vertical[], knownTags: string[]): { systemInstruction: string; input: string } {
  return {
    systemInstruction: `You organise a media agency's library of third-party research so planners can find what fits a new advertiser. Label each dataset. A person confirms every label.\n\n${labelingRules(verticals, knownTags)}`,
    input: datasets.map((d, i) => `[D${i + 1}] ${d.title}\n  partner: ${d.providerLabel || d.provider}\n  prepared for: ${d.advertiserName || "nobody in particular"}\n  topic: ${d.category || "not stated"}\n  markets: ${d.markets.slice(0, 12).join(", ") || "not stated"}\n  measures: ${d.description || "not stated"}`).join("\n\n"),
  };
}

export interface LabelProposal extends DatasetLabels { id: string }

export function normalizeLabelSuggestions(raw: any, datasets: ResearchDatasetSummary[], verticals: Vertical[]): LabelProposal[] {
  const active = verticals.filter((v) => !v.retired);
  const byRef = new Map((Array.isArray(raw?.datasets) ? raw.datasets : []).map((d: any) => [String(d?.ref ?? "").replace(/[[\]\s]/g, "").toUpperCase(), d]));
  return datasets.flatMap((d, i) => {
    const item = byRef.get(`D${i + 1}`);
    return item ? [{ id: d.id, ...normalizeLabels(item, { advertiserName: d.advertiserName, verticals: active }) }] : [];
  });
}

export const briefLabelSchema = {
  type: "object",
  properties: {
    verticals: { type: "array", items: { type: "string" } },
    tags: { type: "array", items: { type: "string" } },
  },
  required: ["verticals", "tags"],
};

export function briefLabelPrompt(brief: { advertiserName: string; url: string; text: string }, verticals: Vertical[], subjectTags: string[]): { systemInstruction: string; input: string } {
  return {
    systemInstruction: `You classify an advertiser so a media planner is offered research that fits it.

VERTICALS: the one it belongs to; a second only if it is truly both (e.g. a store chain that also sells online). Return ids. Return none if you cannot tell who the advertiser is.
${verticalLines(verticals)}

TAGS: from the list below, the ones naming a subject this advertiser's customers are in the market for. Usually none to three. Return none rather than a loose fit: "gambling" fits a casino, not a video game maker.
${subjectTags.join(", ") || "(no tags yet: return none)"}`,
    input: `ADVERTISER: ${brief.advertiserName || "not named"}\nWEBSITE: ${brief.url || "not given"}\nAUDIENCE AND CONTEXT: ${brief.text.slice(0, 1500) || "not given"}`,
  };
}

export function normalizeBriefLabels(raw: any, verticals: Vertical[], subjectTags: string[]): { verticals: string[]; tags: string[] } {
  const known = new Set(subjectTags);
  return {
    verticals: normalizeVerticalIds(raw?.verticals, verticals.filter((v) => !v.retired), MAX_BRIEF_VERTICALS),
    tags: normalizeTags(raw?.tags).filter((t) => known.has(t)).slice(0, 5),
  };
}
