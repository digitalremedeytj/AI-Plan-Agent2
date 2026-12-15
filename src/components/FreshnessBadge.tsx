import React from "react";
import { FRESHNESS_LABELS, STALE_AFTER_MONTHS, freshnessOf, monthLabel } from "../research/libraryHealth";
import type { ResearchDatasetSummary } from "../research/partnerData";

/** When research is old or undated. Current research shows nothing: the badge is the exception. */
export function FreshnessBadge({ dataset }: { dataset: Pick<ResearchDatasetSummary, "provider" | "period" | "periodEnd"> }) {
  const { state, end } = freshnessOf(dataset);
  if (state === "current") return null;
  return (
    <span
      title={state === "old" ? `Its data ends in ${monthLabel(end!)}, more than ${STALE_AFTER_MONTHS[dataset.provider]} months ago. It can still be used.` : "Its period gives no date. Set one in the library."}
      className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-semibold ${state === "old" ? "border-orange-200 bg-orange-50 text-orange-700" : "border-slate-200 bg-slate-50 text-slate-500"}`}
    >
      {FRESHNESS_LABELS[state]}{end ? ` · ${monthLabel(end)}` : ""}
    </span>
  );
}
