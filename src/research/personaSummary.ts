// The two-part summary on a persona: what drives them, and how this plan reaches them.
//
// Synthesis writes personas before the channel plan exists, so its paragraph could only guess at
// media ("mobile retargeting that drives autoship sign-ups") and mostly repeated the habits listed
// above it. This is written once the media types and publishers are settled, beside the final
// narrative rather than inside it, so it adds no time to a run and a slow answer cannot cost the plan
// its narrative.
//
// What drives them stays in `narrative`, which segments, headshots, slides and the brief already read.
// How the plan reaches them is `reach`. A persona without `reach` is from an older plan and is shown as
// it always was. Pure: shared by the server and the browser.

import type { Persona } from "../types";
import { EVIDENCE_RULES } from "../qa/evidenceRules";
import { publisherKey } from "../qa/publisherSelection";
import { combinedPlan } from "../planning/planChannels";
import { DEFAULT_CTV_PUBLISHERS } from "../planning/knowledge/ctvPublishers";

/** Also the limits on what ScoutAI may write. */
export const MAX_DRIVES = 600;
export const MAX_REACH = 500;

/** What synthesis is asked for, so a run whose summary step fails still has a sound first part. */
export const DRIVES_DESCRIPTION = "What drives this group in this category, in one or two sentences and at most 35 words: the need or frustration behind what they buy, and what holds them back or wins them over. Write \"they\", never he or she. Do not repeat the watch, browse or buy fields, and do not mention media, advertising or the campaign.";

export const PERSONA_SUMMARY_INSTRUCTION = `You are the senior media planner who owns this plan, writing the short summary on each persona card for the client. The personas, research, CTV publishers and channel plan are settled.

For every persona write two parts:
1. drives: what drives them in this category. One or two sentences, at most 35 words. The need or frustration behind what they buy, and what holds them back or wins them over. Make it specific to this persona, so it could not be swapped onto another one. Make the people the subject: what they want, worry about or avoid, not "Fueling an outdoor lifestyle requires...". No media, advertising or campaign talk.
2. reach: how this plan reaches them. One or two sentences, at most 40 words. Name the one or two media types, or a publisher, from the plan that matter most for this persona, the job each does, and the moment or habit that makes it fit. Say what the plan does ("CTV introduces...", "Display brings them back..."), never what they will do or how well it will work. Vary the media types across personas where their habits differ.

Rules:
- The card already shows their age, gender, income and what they watch, browse and buy. Do not list those again.
- Always write "they". Never he, she, his or her.
- The summaries sit side by side, so each must read differently. Do not build them all on one pattern, such as "X frustrates them, Y wins them over", and use "win them over" at most once across all of them.
- Plain, specific words a client understands at once. No jargon such as "high-intent", "synergy" or "full-funnel".
- No numbers, percentages or dollar amounts in either part. Budgets change, and the figures are shown elsewhere.
- reach names only media types in the CHANNEL PLAN, and publishers in the publisher list when the plan buys CTV. Write media types the way people say them: CTV, online video, display ads, paid search, digital audio, YouTube, Meta, retargeting. Not "Search (SEM)" or "Social - Meta". A service they watch that is not in the plan is not a way the plan reaches them.
- If the channel plan is empty, leave reach as an empty string.
- Do not name a data partner or a source, and do not state as fact anything the research, the brief or the persona does not support.

${EVIDENCE_RULES}`;

export const personaSummarySchema = {
  type: "object",
  properties: {
    summaries: {
      type: "array",
      description: "One for every persona, in order.",
      items: {
        type: "object",
        properties: {
          persona: { type: "integer", description: "The persona's number in brackets." },
          drives: { type: "string" },
          reach: { type: "string" },
        },
        required: ["persona", "drives", "reach"],
      },
    },
  },
  required: ["summaries"],
};

/** A line at 0% is no longer bought. One kept at its RFP budget is, whatever its share. */
const boughtChannels = (profile: any): any[] =>
  combinedPlan(profile?.channelStrategy).channels.filter((c: any) => c.keptAtRfp || Number(c.allocationPercent) > 0);

export function personaSummaryInput(profile: any, ctx: { briefBlock: string; campaign: string; channelPlan: string; publishers: string; research: string }): string {
  const personas: any[] = Array.isArray(profile?.personas) ? profile.personas : [];
  return [
    ctx.briefBlock,
    ctx.campaign,
    ["PERSONAS:", ...personas.map((p, i) => `[${i}] ${p?.name} (${[p?.age, p?.gender, p?.income].filter(Boolean).join("; ")})\n  Watches: ${p?.watch || "-"}\n  Browses: ${p?.browse || "-"}\n  Buys: ${p?.buy || "-"}\n  Earlier draft: ${p?.narrative || "-"}`)].join("\n"),
    ctx.channelPlan,
    // Without CTV the list reaches nobody, and the writer uses what it is shown.
    boughtChannels(profile).some((c) => c.channelId === "channel.ctv") ? ctx.publishers : "",
    ctx.research,
    "Write the two-part summary for every persona.",
  ].filter(Boolean).join("\n\n");
}

/** Whether a persona has the two-part summary. An empty `reach` still counts: there was nothing sound to say. */
export const hasTwoPartSummary = (persona: Pick<Persona, "reach"> | null | undefined): boolean => typeof persona?.reach === "string";

// ---- Whether what it says about the plan is true ----

// A medium by the words a planner writes for it. `id` is the product it needs; without one, no plan
// carries it unless an uploaded line names it.
const MEDIA: Array<{ id?: string; name: string; says: RegExp }> = [
  { id: "channel.ctv", name: "CTV", says: /\b(?:CTV|OTT|connected TV|streaming TV)\b/i },
  { id: "channel.olv", name: "Online Video", says: /\b(?:online video|OLV|pre-roll)\b/i },
  { id: "channel.display", name: "Display", says: /\b(?:display(?! retargeting)(?: ads?| advertising| banners?)?|banner ads?)\b/i },
  { id: "channel.native", name: "Native", says: /\bnative\b/i },
  { id: "channel.audio", name: "Digital Audio", says: /\b(?:digital audio|streaming audio|audio ads?|podcasts?|digital radio)\b/i },
  { id: "channel.dooh", name: "Digital Out-of-Home", says: /\b(?:D?OOH|out-of-home|out of home|billboards?)\b/i },
  { id: "channel.display_retargeting", name: "Retargeting", says: /\b(?:retarget\w*|remarketing)\b/i },
  { id: "channel.search", name: "Search", says: /\b(?:paid search|search ads?|search campaigns?|SEM)\b|\bSearch\b/ },
  { id: "channel.social_meta", name: "Social", says: /\b(?:paid social|social ads?|social media|Facebook|Instagram)\b|\bMeta\b/ },
  { id: "channel.youtube", name: "YouTube", says: /\bYouTube\b(?! TV)/i },
  { id: "channel.linear_tv", name: "Linear TV", says: /\b(?:linear TV|broadcast TV|cable TV)\b/i },
  { id: "channel.youtube_tv", name: "YouTube TV", says: /\bYouTube TV\b/i },
  { name: "TikTok", says: /\bTikTok\b/i },
  { name: "LinkedIn", says: /\bLinkedIn\b/i },
  { name: "Pinterest", says: /\bPinterest\b/i },
  { name: "Snapchat", says: /\bSnapchat\b/i },
  { name: "Email", says: /\be-?mail (?:marketing|campaigns?|ads?)\b/i },
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// By its own capitals, since several are ordinary words: "Discovery", "Fox", "Start".
const names = (text: string, name: string) => new RegExp(`(?<![\\w+])${escape(name)}(?![\\w+])`).test(text);

/**
 * What `reach` says the plan uses and it does not, or null. Read from the words each time, so a media
 * type removed long after they were written, or a sentence someone edited, is caught the same way.
 */
export function reachProblem(reach: string | undefined, profile: any): string | null {
  if (!reach?.trim()) return null;
  const bought = boughtChannels(profile);
  const ids = new Set(bought.map((c) => c.channelId));
  // The publisher list stays on a plan that buys no CTV, where it reaches nobody. The CTV media type
  // also keeps a copy of the list from when the plan was made, which a removal does not change.
  const publishers: string[] = [
    ...(ids.has("channel.ctv") && Array.isArray(profile?.ctvPublishers) ? profile.ctvPublishers : []).map((p: any) => String(p?.publisher ?? "")),
    ...bought.filter((c) => c.channelId !== "channel.ctv").flatMap((c) => (c.publishers ?? []).map((p: any) => String(p?.displayName ?? ""))),
  ].filter(Boolean);
  const named = [...bought.map((c) => c.channelName), ...combinedPlan(profile?.channelStrategy).outsideCatalog.map((line) => line.name)].filter(Boolean).join("\n");
  // Retargeting is also a tactic on other media. No other medium is read from a tactic's name: "Sequential
  // Retargeting off CTV / OTT" does not mean the plan buys CTV.
  const tactics = bought.flatMap((c) => (c.targetingTactics ?? []).map((t: any) => t?.displayName)).join("\n");
  const has = (m: (typeof MEDIA)[number]) =>
    (m.id && ids.has(m.id)) || m.says.test(named) || publishers.some((p) => m.says.test(p)) || (m.id === "channel.display_retargeting" && m.says.test(tactics)) ||
    // "Display ads bring them back" is what Display Retargeting does, on a plan that buys no other display.
    (m.id === "channel.display" && ids.has("channel.display_retargeting") && /retarget|remarket|bring\w* (?:\w+ ){0,3}back|return/i.test(reach));
  const medium = MEDIA.find((m) => m.says.test(reach) && !has(m));
  if (medium) return `It mentions ${medium.name}, which is not in the plan`;
  const inPlan = new Set(publishers.map(publisherKey));
  const known = DEFAULT_CTV_PUBLISHERS.map((p) => p.name);
  // The longest name first, so "Fox News" is not read as "Fox".
  let rest = reach;
  for (const name of [...new Set([...publishers, ...known])].sort((a, b) => b.length - a.length)) {
    if (!names(rest, name)) continue;
    if (!inPlan.has(publisherKey(name)) && !names(named, name)) return `It mentions ${name}, which is not in the plan`;
    rest = rest.replace(new RegExp(escape(name), "g"), " ");
  }
  return null;
}

/** What a client may read about how the plan reaches a persona: nothing the plan no longer does. */
export const clientReach = (persona: Pick<Persona, "reach">, profile: any): string =>
  (reachProblem(persona.reach, profile) ? "" : persona.reach?.trim() ?? "");

/** A planner is offered new summaries when one is in the old form, says something untrue, or came back without its second part. */
export const summariesNeedUpdate = (profile: any): boolean =>
  (Array.isArray(profile?.personas) ? profile.personas : []).some((p: any) => p && (!hasTwoPartSummary(p) || !clientReach(p, profile)));

// ---- Writing them ----

const tidy = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
const STATES_AMOUNT = /[$%]|\bpercent\b/i;

/**
 * Writes the summaries onto the personas and returns how many were written. One that cannot be used
 * leaves its persona as it was; a `reach` that is not true of this plan is left empty, because no
 * sentence is better than a wrong one.
 */
export function applyPersonaSummaries(profile: any, raw: unknown, onDropped?: (reason: string) => void): number {
  const personas: any[] = Array.isArray(profile?.personas) ? profile.personas : [];
  const done = new Set<number>();
  for (const item of Array.isArray((raw as any)?.summaries) ? (raw as any).summaries : []) {
    const index = Number(item?.persona);
    const persona = personas[index];
    if (!persona || done.has(index)) continue;
    const drives = tidy(item.drives);
    if (drives.length < 20 || drives.length > MAX_DRIVES) { onDropped?.(`${persona.name}: no usable text`); continue; }
    const reach = tidy(item.reach);
    const wrong = reach.length > MAX_REACH ? "it is too long" : STATES_AMOUNT.test(reach) ? "it states an amount" : reachProblem(reach, profile);
    if (wrong) onDropped?.(`${persona.name}: ${wrong}`);
    persona.narrative = drives;
    persona.reach = wrong ? "" : reach;
    done.add(index);
  }
  return done.size;
}
