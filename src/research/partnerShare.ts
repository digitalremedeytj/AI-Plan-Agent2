// What a share link may carry. The page never shows these, but the response did, and anyone with the
// link can read a response: the research text holds every licensed figure the model was given, cited
// or not, and the internal notices are written for planners. Pure, so it is tested without a server.

import { COMPETITIVE_SECTION, DATA_PARTNERS_SECTION } from "./partnerSections";
import { clientCharts } from "./partnerCharts";
import { basedOn, clientProof, figureUse } from "./citedFigures";
import { highlightsForShare } from "./planHighlights";
import { proofForShare } from "./partnerProof";
import type { PartnerEvidence } from "./partnerData";

const INTERNAL_FIELDS = ["researchSnapshot", "generationAlerts", "generationLog", "auditResult"] as const;

/**
 * The profile as a client may receive it. Returns a copy; the saved plan is untouched. Run it last,
 * on the profile with everything else hidden already removed: the figures sent are the ones that
 * profile cites, and a figure the client is not shown is licensed data they should not get.
 */
export function withoutInternalResearch<T extends Record<string, any>>(profile: T): T {
  const next: Record<string, any> = { ...profile };
  for (const field of INTERNAL_FIELDS) delete next[field];
  const evidence = profile.partnerEvidence as PartnerEvidence | undefined;
  if (evidence) {
    const hidden = new Set<string>(Array.isArray(profile.hiddenSections) ? profile.hiddenSections : []);
    const { competitive, charts: _charts, highlights: _highlights, proof: _proof, pinned: _pinned, matches: _matches, unmatched: _unmatched, conflicts: _conflicts, allocationChanges, ...kept } = evidence;
    // Who applied a budget move is for the team; the client reads only what moved and why.
    const given: PartnerEvidence = allocationChanges
      ? { ...kept, allocationChanges: allocationChanges.map(({ by: _by, ...change }) => change) }
      : kept;
    const charts = clientCharts(profile);
    const highlights = highlightsForShare(profile);
    const proof = proofForShare(clientProof(profile));
    const use = figureUse(profile);
    const rest: PartnerEvidence = use
      ? { ...given, figures: use.cited.map((c) => c.figure), factCount: use.cited.length, datasets: given.datasets.map((d) => ({ ...d, factCount: use.byDataset[d.id] ?? 0 })) }
      : given;
    next.partnerEvidence = {
      ...(hidden.has(DATA_PARTNERS_SECTION) ? creditsOnly(rest, new Set([...basedOn(profile).values()].flatMap((b) => b.figures.map((f) => f.id)))) : rest),
      ...(competitive && !hidden.has(COMPETITIVE_SECTION) ? { competitive } : {}),
      ...(charts.length ? { charts } : {}),
      ...(highlights.length ? { highlights } : {}),
      ...(proof.length ? { proof } : {}),
    };
  }
  return next as T;
}

/**
 * With the panel hidden, charts and proof still credit their partner, which needs only names and logos.
 * A number in the plan's own words keeps its credit too, which needs that figure.
 */
function creditsOnly(evidence: PartnerEvidence, credited: Set<string>): PartnerEvidence {
  const figures = (evidence.figures ?? []).filter((f) => credited.has(f.id));
  return {
    capturedAt: evidence.capturedAt,
    providers: evidence.providers,
    datasets: evidence.datasets.map((d) => ({ id: d.id, provider: d.provider, providerLabel: d.providerLabel, description: "", markets: [], period: "", factCount: 0 })),
    factCount: 0,
    ...(figures.length ? { figures } : {}),
  };
}
