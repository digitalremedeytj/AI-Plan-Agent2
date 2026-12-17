// Asking which parts of a plan the chosen research can help (partnerMatch.ts has the answer's shape).
//
// The model reads every approved figure, not the ones that happened to fit, so figures are grouped:
// one finding measured in four markets, as a share and an index, is one row rather than eight. It
// points at rows and never writes a value. No rule here may name a partner. Pure.

import { rankFacts, topicWords, type PartnerBrief } from "./factRelevance";
import { creditForPlan, scrubForAdvertiser, type PartnerProvider, type ResearchDataset, type ResearchFact } from "./partnerData";
import { numbersAsked } from "./partnerCharts";
import { findingWords, pairFigures } from "./partnerHighlights";
import { cleanChart, cleanUses, clipWhy, COMPARABLE_CHARTS, MATCH_USES, PLAN_QUESTIONS, type FigureMatch, type ResearchMatch, type UnmatchedFigures } from "./partnerMatch";

const MAX_ROWS = 200;
/** A row names this many markets; the rest are counted. */
const ROW_PLACES = 8;

interface Row {
  dataset: ResearchDataset;
  facts: ResearchFact[];
}

/** What a figure measures with its place taken out, so the same finding in two markets reads the same. */
function findingKey(fact: ResearchFact, dataset: ResearchDataset): string {
  const places = topicWords([fact.geography, ...dataset.markets].join(" "));
  const words = (list: Iterable<string>) => [...list].filter((w) => !places.has(w)).sort().join(" ");
  // A share and an index of one finding are one row; spend, counts and the rest are their own.
  const measure = fact.measure === "index" ? "share" : fact.measure;
  // Numbers that belong to the question ("under 35") tell two findings apart; the value does not.
  return [dataset.id, measure, words(findingWords(fact)), words(topicWords(fact.population)), numbersAsked(fact), fact.period].join("|").toLowerCase();
}

/** One row per finding, in file order. */
export function findingRows(datasets: ResearchDataset[], brief?: PartnerBrief): Row[] {
  const rows: Row[] = [];
  for (const dataset of datasets.filter((d) => !d.archived)) {
    const facts = dataset.facts.filter((f) => f.status === "approved");
    const pairs = pairFigures(facts);
    const byKey = new Map<string, ResearchFact[]>();
    const done = new Set<string>();
    for (const f of facts) {
      if (done.has(f.id)) continue;
      const other = pairs.get(f.id);
      // Filed under its share, so an index whose share is in another group does not start its own.
      const lead = other && f.measure === "index" ? other : f;
      const key = findingKey(lead, dataset);
      const members = [lead, ...(other ? [lead === f ? other : f] : [])].filter((m) => !done.has(m.id));
      members.forEach((m) => done.add(m.id));
      byKey.set(key, [...(byKey.get(key) ?? []), ...members]);
    }
    rows.push(...[...byKey.values()].map((group) => ({ dataset, facts: group })));
  }
  if (rows.length <= MAX_ROWS) return rows;
  // Too many to read at once, so the ones the brief names go first, a turn each between datasets.
  const queues = datasets.map((d) => {
    const own = rows.filter((r) => r.dataset.id === d.id);
    const order = rankFacts(own.map((r) => r.facts[0]), d, brief).map((f) => f.id);
    return own.sort((a, b) => order.indexOf(a.facts[0].id) - order.indexOf(b.facts[0].id));
  });
  const kept: Row[] = [];
  for (let i = 0; kept.length < MAX_ROWS && queues.some((q) => i < q.length); i++) for (const q of queues) if (q[i] && kept.length < MAX_ROWS) kept.push(q[i]);
  return kept;
}

export interface MatchAsk {
  input: string;
  rows: Map<string, Row>;
}

export const MATCH_SYSTEM_INSTRUCTION = `You are a senior media strategist. Before a client's media plan is written, decide which parts of it each finding in a set of third-party research can help.

You get the client's brief, the plan's SECTIONS with the question each one answers, and numbered findings (R1, R2, ...). The research may have been collected for any purpose, so some or all of it may have nothing to do with this client. Judge each finding by what it measures, not by words it shares with the brief.

matches: the findings that help, most useful to this plan first.
1. The test: would a strategist writing that section for THIS client use this finding? There must be a link to what the client sells, who buys it, how those people use media, where they are, or what competitors do, that you can state in one plain sentence.
2. Say the link is indirect when it is, and match it only if it is still strong. People planning to move house matter to a home internet provider, because moving is when service is chosen. People planning to change jobs do not, unless the brief is about jobs. Never build a chain of "which might mean".
3. sections: one to three, the ones it helps most. Before you answer, go through the SECTIONS one at a time and ask which findings belong there, so that none is passed over because a more obvious home exists. What advertisers spend on each kind of screen or format, for example, backs the media types and is also context for which devices advertisers reach people on.
4. how: "value" when it measures the very thing that section shows, about this audience or people much like them. "support" when it backs a choice the section makes, such as a media type, market or message. "context" when it is useful background that proves neither. Figures on what advertisers spend are never a measure of what the audience does: for audience sections they are context.
5. why: under 12 words, for the planner. Say what the link is. No numbers.
6. chart: leave it out of nearly every match. Give it only when the finding could stand in one of the CHARTS below, because it is the same measure. id: the chart. labels: the brackets it covers, spelled as the chart spells them; a finding about incomes under $50,000 covers "<$25k" and "$25k-$50k". people: "this audience" only when the people measured are the ones this plan is for, such as fiber intenders in a plan for fiber intenders. Everyone who lives in a place, all adults or all customers of a category is "wider group". One part of the audience is "part of it". Anyone else is "other people".

unused: every other finding, grouped by reason. why: under 15 words saying what it is about and why that does not bear on this client.

Every finding belongs in exactly one of the two. Do not be generous: a writer who is given a weak finding will use it, and the client will read it. An empty matches list is a correct answer when the research is about something else.`;

const ref = { type: "string", description: "A ref like R3." };
export const matchSchema = {
  type: "object",
  properties: {
    matches: {
      type: "array",
      items: {
        type: "object",
        properties: {
          finding: ref,
          why: { type: "string" },
          chart: {
            type: "object",
            description: "Only for a finding that measures what one of the CHARTS shows.",
            properties: {
              id: { type: "string", enum: COMPARABLE_CHARTS.map((c) => c.id) },
              labels: { type: "array", items: { type: "string" } },
              people: { type: "string", enum: ["this audience", "wider group", "part of it", "other people"] },
            },
            required: ["id", "labels", "people"],
          },
          sections: {
            type: "array",
            items: {
              type: "object",
              properties: { section: { type: "string", enum: PLAN_QUESTIONS.map((q) => q.id) }, how: { type: "string", enum: MATCH_USES } },
              required: ["section", "how"],
            },
          },
        },
        required: ["finding", "why", "sections"],
      },
    },
    unused: { type: "array", items: { type: "object", properties: { findings: { type: "array", items: ref }, why: { type: "string" } }, required: ["findings", "why"] } },
  },
  required: ["matches", "unused"],
};

/** What the model is shown, or null when nothing chosen has an approved figure. */
export function matchInput(datasets: ResearchDataset[], about: { planAdvertiser: string; campaign: string; brief?: PartnerBrief; providers?: PartnerProvider[] }): MatchAsk | null {
  const list = findingRows(datasets, about.brief);
  if (list.length === 0) return null;
  const rows = new Map(list.map((r, i) => [`R${i + 1}`, r]));
  const lines = [...rows].map(([id, { dataset, facts }]) => {
    const scrub = (s: string) => scrubForAdvertiser(s, dataset.advertiserName, about.planAdvertiser);
    const [lead, ...rest] = facts;
    const also = rest.slice(0, ROW_PLACES).map((f) => `${scrub(f.geography) || "same place"}: ${f.figure}`);
    const more = rest.length - also.length;
    const details = [`measure: ${lead.measure}`, lead.population && `people: ${scrub(lead.population)}`, lead.geography && `place: ${scrub(lead.geography)}`, `source: ${creditForPlan(dataset, about.planAdvertiser, about.providers)}`].filter(Boolean);
    return `[${id}] ${scrub(lead.statement)} (${details.join("; ")})${also.length ? ` Also: ${also.join("; ")}${more > 0 ? `; and ${more} more` : ""}.` : ""}`;
  });
  return {
    rows,
    input: [
      `THE BRIEF\n${about.campaign}`,
      `SECTIONS:\n${PLAN_QUESTIONS.map((q) => `- ${q.id} (${q.label}): ${q.question}`).join("\n")}`,
      `CHARTS:\n${COMPARABLE_CHARTS.map((c) => `- ${c.id}: ${c.measures}. Labels: ${c.labels}`).join("\n")}`,
      `FINDINGS:\n${lines.join("\n")}`,
    ].join("\n\n"),
  };
}

const listOf = (value: unknown): any[] => (Array.isArray(value) ? value : []);
const refIn = (value: unknown) => String(value ?? "").replace(/[[\]\s]/g, "").toUpperCase();

/**
 * The model's answer as figures. Null when it is not a usable answer, so the caller falls back to word
 * matching: "nothing matched" must come from a model that considered the findings, not from a blank reply.
 */
export function normalizeMatch(raw: unknown, ask: MatchAsk, datasets: ResearchDataset[], planAdvertiser: string, providers?: PartnerProvider[]): ResearchMatch | null {
  const left = new Map(ask.rows);
  const take = (value: unknown) => {
    const id = refIn(value);
    const row = left.get(id);
    left.delete(id);
    return row;
  };
  const matches: FigureMatch[] = [];
  for (const m of listOf((raw as any)?.matches)) {
    const uses = cleanUses(m?.sections);
    if (uses.length === 0) continue;
    const row = take(m?.finding);
    // A figure about other people is background, however exactly it fits the chart.
    const chart = m?.chart?.people === "this audience" ? cleanChart(m.chart) : null;
    if (row) matches.push({ factIds: row.facts.map((f) => f.id), uses, why: scrubForAdvertiser(clipWhy(m?.why), row.dataset.advertiserName, planAdvertiser), ...(chart ? { chart } : {}) });
  }
  const unmatched: UnmatchedFigures[] = [];
  const addUnmatched = (rows: Row[], why: string) => {
    for (const dataset of datasets) {
      const own = rows.filter((r) => r.dataset.id === dataset.id);
      if (own.length === 0) continue;
      const scrub = (s: string) => scrubForAdvertiser(s, dataset.advertiserName, planAdvertiser);
      unmatched.push({ datasetId: dataset.id, credit: creditForPlan(dataset, planAdvertiser, providers), count: own.reduce((sum, r) => sum + r.facts.length, 0), example: scrub(own[0].facts[0].statement), why: scrub(clipWhy(why)) });
    }
  };
  let explained = 0;
  for (const u of listOf((raw as any)?.unused)) {
    const rows = listOf(u?.findings).flatMap((f) => take(f) ?? []);
    explained += rows.length;
    addUnmatched(rows, u?.why);
  }
  if (matches.length === 0 && explained * 2 < ask.rows.size) return null;
  addUnmatched([...left.values()], "");
  return { matches, unmatched };
}
