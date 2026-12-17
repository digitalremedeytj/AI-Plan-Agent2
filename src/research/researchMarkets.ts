import { resolvePickerDma } from "../planning/reach/briefGeography";
import type { GeographyTargetConfig, GeographyType } from "../types";
import { NIELSEN_DMAS, US_STATES } from "../utils/geoReference";
import { toAdvertiserKey, type ResearchDatasetSummary } from "./partnerData";

// Before a plan is generated: which markets its research covers, and whether to ask about targeting them.
//
// A planner is asked, never answered for: research can cover places the client does not serve, and markets
// change reach and budget. Nothing here uses AI or waits for anything.

/** A market as the Geography field holds it. */
export interface ResearchMarket {
  /** DMA code or state code. */
  id: string;
  /** Exactly what picking it by hand would store. */
  target: string;
  states: string[];
}

export interface MarketsQuestion {
  /** The same research markets against the same geography: answered once, it is not asked again. */
  key: string;
  /** "national": the plan has no markets. "apart": it has some, and the research covers none of them. */
  kind: "national" | "apart";
  type: Extract<GeographyType, "State" | "DMA">;
  markets: ResearchMarket[];
  /** False when the research names DMAs and the plan holds states, or the other way round: one brief holds one kind. */
  adds: boolean;
}

/** More than this is a breakdown of the whole country, such as revenue by state, and not a set of markets. */
const MAX_MARKETS = 25;

const clean = (s: string) => s.toLowerCase().replace(/\bsaint\b/g, "st").replace(/\bfort\b/g, "ft").replace(/[.']/g, "").replace(/\s+/g, " ").trim();
const STATES = US_STATES.map((s) => ({ id: s.code, target: `${s.name} (${s.code})`, name: clean(s.name) }));
const stateCode = (s: string) => STATES.find((x) => x.id === s.trim().toUpperCase() || x.name === clean(s))?.id;

const DMAS = NIELSEN_DMAS.map((d) => {
  const [, places, suffix] = d.name.match(/^(.*?)(?:,\s*([A-Z]{2}(?:-[A-Z]{2})*))?$/)!;
  const own = suffix?.split("-") ?? [];
  return { id: String(d.code), target: d.name, aliases: (d.aliases ?? []).map(clean), own, cities: cities(places), states: [...new Set([...own, ...(resolvePickerDma(d.name)?.states ?? [])])] };
});

function cities(text: string): string[] {
  return text.split(/[-–—/&(),]/).map(clean).filter(Boolean);
}

/**
 * The one market a name means, or null. "Boston, MA", "Boston - Manchester DMA" and "Boston (DMA)" are all
 * Boston. The state, or the other cities in the name, settle "Springfield" and "Albany"; a name that still
 * fits two markets is not guessed at.
 */
export function marketNamed(raw: string): { type: "State" | "DMA"; market: ResearchMarket } | null {
  const exact = DMAS.find((d) => clean(d.target) === clean(raw));
  if (exact) return { type: "DMA", market: exact };
  // One ZIP code, or several places at once, is not a market.
  if (/\d{5}|;|\band\b/i.test(raw)) return null;

  const isMarket = /\b(?:dma|metro|city)\b/i.test(raw);
  const name = raw.replace(/\b(?:dma|metro(?:politan)?(?: area)?|market|greater|state of)\b/gi, " ").replace(/\(\s*\)/g, " ").replace(/\s+/g, " ").trim();
  const state = STATES.find((s) => s.name === clean(name.replace(/\s*\([A-Za-z]{2}\)$/, "")));
  // "New York" alone is as likely the state as the city, and the state is what it names in full.
  if (state && !isMarket) return { type: "State", market: { id: state.id, target: state.target, states: [state.id] } };

  const parts = name.split(/,\s*/);
  const codes = parts.length > 1 ? parts[parts.length - 1].split(/[-/\s]+(?=[A-Za-z]{2}\b)/).map(stateCode) : [];
  const inStates = codes.length > 0 && codes.every(Boolean) ? (codes as string[]) : [];
  const named = cities((inStates.length ? parts.slice(0, -1) : parts).join(","));
  if (named.length === 0) return null;
  const scored = DMAS
    .filter((d) => d.cities.includes(named[0]) && (inStates.length === 0 || inStates.some((s) => d.states.includes(s))))
    .map((d) => ({ d, score: named.filter((c) => d.cities.includes(c)).length * 2 + (inStates.some((s) => d.own.includes(s)) ? 1 : 0) }))
    .sort((a, b) => b.score - a.score);
  if (scored.length === 0) {
    // "New York City", "Chicagoland".
    const known = DMAS.filter((d) => d.aliases.includes(clean(name)));
    return known.length === 1 ? { type: "DMA", market: known[0] } : null;
  }
  if (scored[1]?.score === scored[0].score) return null;
  return { type: "DMA", market: scored[0].d };
}

/** The plan's markets, as ids with the states they are in. Empty for a national plan. */
const planMarkets = (geo: Pick<GeographyTargetConfig, "type" | "targets">): ResearchMarket[] =>
  geo.type !== "State" && geo.type !== "DMA" ? [] : geo.targets.map((target) => {
    const found = marketNamed(target);
    return found?.type === geo.type ? found.market : { id: target, target, states: [] };
  });

/**
 * What to ask before generating, or null. Only this advertiser's own research counts, and research made for
 * nobody in particular: another client's markets should not steer this plan.
 */
export function marketsQuestion(
  datasets: Array<Pick<ResearchDatasetSummary, "id" | "advertiserKey" | "markets" | "factCounts">>,
  brief: { advertiserName: string; researchIds: string[]; geography: Pick<GeographyTargetConfig, "type" | "targets">; answered?: string | null },
): MarketsQuestion | null {
  const own = toAdvertiserKey(brief.advertiserName);
  const found = datasets
    .filter((d) => brief.researchIds.includes(d.id) && d.factCounts.approved > 0 && (!d.advertiserKey || d.advertiserKey === own))
    .flatMap((d) => {
      const markets = d.markets.flatMap((m) => marketNamed(m) ?? []);
      return new Set(markets.map((m) => m.market.id)).size > MAX_MARKETS ? [] : markets;
    });
  if (found.length === 0) return null;

  const mine = planMarkets(brief.geography);
  // A state holds its markets, so research on Detroit covers part of a Michigan plan.
  const meets = (a: ResearchMarket, aType: string, b: ResearchMarket, bType: string) => (aType === bType ? a.id === b.id : a.states.some((s) => b.states.includes(s)));
  if (mine.some((m) => found.some((f) => meets(m, brief.geography.type, f.market, f.type)))) return null;

  // One brief holds one kind. The plan's own, when the research has it, so markets can be added to it.
  const kinds = mine.length > 0 ? [brief.geography.type, "DMA", "State"] : ["DMA", "State"];
  const type = kinds.find((k) => found.some((f) => f.type === k)) as MarketsQuestion["type"];
  const markets = [...new Map(found.filter((f) => f.type === type).map((f) => [f.market.id, { id: f.market.id, target: f.market.target, states: f.market.states }])).values()]
    .sort((a, b) => a.target.localeCompare(b.target));
  const key = `${type}:${markets.map((m) => m.id).sort().join(",")}>${brief.geography.type}:${mine.map((m) => m.id).sort().join(",")}`;
  if (brief.answered === key) return null;
  return { key, kind: mine.length > 0 ? "apart" : "national", type, markets, adds: mine.length > 0 && brief.geography.type === type };
}

/** The plan's geography with the chosen markets: added to its own where it can hold both. */
export function withMarkets(question: MarketsQuestion, targets: string[], chosen: string[]): { type: MarketsQuestion["type"]; targets: string[] } {
  const picked = question.markets.filter((m) => chosen.includes(m.id)).map((m) => m.target);
  return { type: question.type, targets: question.adds ? [...new Set([...targets, ...picked])] : picked };
}
