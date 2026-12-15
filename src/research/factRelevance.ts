// Which partner figures matter most to a plan. A dossier holds only so many, and a dataset may
// have twice that approved: taken in file order, a fiber plan got career-training figures from
// page 1 and lost the internet-provider ones on page 9.
//
// Deliberately word matching, not a model call: it runs inside a generation (no time to spare) and
// again when a preview is applied, where it must pick exactly the same figures. Pure.

import type { ResearchDataset, ResearchFact } from "./partnerData";

/** What the plan is about, as the planner wrote it. */
export interface PartnerBrief {
  text: string;
  geography: string;
}

/** Words that say nothing about a topic. */
const TOPIC_STOP_WORDS = new Set("about after also among and audience based brand campaign data from have home into more most other over plan report research spend than that their there these this those through with your across market markets general total insights".split(" "));
const SHORT_STOP_WORDS = new Set("the for are our who how all any can has its not was were will www com http https united states national".split(" "));

// "providers" and "provider" are the same topic.
const stem = (word: string) => (word.length > 4 && word.endsWith("ies") ? `${word.slice(0, -3)}y` : word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word);

/** The subject words of a text. Also used to match library datasets to a brief (datasetLabels.ts). */
export function topicWords(text: string): Set<string> {
  const words = String(text ?? "").toLowerCase().match(/[a-z][a-z0-9]{2,}/g) ?? [];
  return new Set(words.filter((w) => !TOPIC_STOP_WORDS.has(w) && !SHORT_STOP_WORDS.has(w)).map(stem));
}

/** "Albany - Schenectady - Troy DMA" -> "albany": the name a brief's geography would use too. */
export const placeName = (geography: string) => geography.toLowerCase().split(/[,/-]/)[0].replace(/\bdma\b/, "").trim();

// How people watch, listen and browse matters to every media plan, though a brief rarely says so.
const MEDIA_WORDS = [...topicWords("tv ctv television streaming stream cable avod video audio podcast radio spotify youtube netflix hulu social facebook instagram tiktok device smartphone tablet desktop mobile app browser news gaming display digital")];

/** "United States" names no market in particular, so sharing it is not a match. */
export const isNationalPlace = (place: string) => /^(united states|u\.?s\.?a?\.?|national|nationwide|usa)$/.test(place);

const MARKET_WEIGHT = 2;
// Each figure already taken from a place makes the next from it slightly less useful, so equally
// relevant figures come from every market rather than all from the first.
const SAME_PLACE_PENALTY = 0.15;

/**
 * The facts, most useful to this brief first. A word counts for more the fewer facts carry it, so
 * "residents", in every line of an export, does not decide anything. Ties keep file order.
 */
export function rankFacts(facts: ResearchFact[], dataset: Pick<ResearchDataset, "category">, brief?: PartnerBrief): ResearchFact[] {
  if (!brief || facts.length < 2) return facts;
  const briefWords = topicWords(brief.text);
  // The dataset's own topic counts, at half weight, when the brief shares it: a brief says "fiber",
  // the category adds "internet".
  const category = [...topicWords(dataset.category)];
  const related = category.some((w) => briefWords.has(w)) ? category.filter((w) => !briefWords.has(w)) : [];
  const geography = String(brief.geography ?? "").toLowerCase();

  const wordsOf = facts.map((f) => topicWords(`${f.statement} ${f.population}`));
  const weight = (word: string) => {
    const carriers = wordsOf.filter((words) => words.has(word)).length;
    return carriers ? Math.log(facts.length / carriers) : 0;
  };
  const weights = new Map<string, number>([
    ...MEDIA_WORDS.map((w): [string, number] => [w, weight(w) / 2]),
    ...[...briefWords].map((w): [string, number] => [w, weight(w)]),
    ...related.map((w): [string, number] => [w, weight(w) / 2]),
  ]);
  const places = facts.map((f) => placeName(f.geography));
  const left = facts.map((fact, i) => {
    let score = places[i].length >= 4 && geography.includes(places[i]) ? MARKET_WEIGHT : 0;
    for (const word of wordsOf[i]) score += weights.get(word) ?? 0;
    return { fact, place: places[i], score };
  });

  const taken = new Map<string, number>();
  const ranked: ResearchFact[] = [];
  while (left.length > 0) {
    let best = 0;
    let bestScore = -Infinity;
    left.forEach((item, i) => {
      const score = item.score - SAME_PLACE_PENALTY * (taken.get(item.place) ?? 0);
      if (score > bestScore) { best = i; bestScore = score; }
    });
    const [item] = left.splice(best, 1);
    taken.set(item.place, (taken.get(item.place) ?? 0) + 1);
    ranked.push(item.fact);
  }
  return ranked;
}

/**
 * Splits a budget between datasets: each gets an even share, and what a small one does not need
 * goes to the rest instead of being lost.
 */
export function shareBudget(needs: number[], total: number): number[] {
  const shares = needs.map(() => 0);
  let remaining = total;
  let open = needs.map((_, i) => i);
  while (open.length > 0) {
    const even = Math.floor(remaining / open.length);
    const satisfied = open.filter((i) => needs[i] <= even);
    if (satisfied.length === 0) {
      for (const i of open) shares[i] = even;
      break;
    }
    for (const i of satisfied) { shares[i] = needs[i]; remaining -= needs[i]; }
    open = open.filter((i) => !satisfied.includes(i));
  }
  return shares;
}

/** A section's heading and as many of its lines, in order, as fit. A long line is skipped, not the rest. */
export function fitLines(header: string, lines: string[], budget: number): { text: string; kept: number[] } {
  let text = header;
  const kept: number[] = [];
  lines.forEach((line, i) => {
    if (text.length + line.length + 1 > budget) return;
    text += `\n${line}`;
    kept.push(i);
  });
  return { text, kept };
}
