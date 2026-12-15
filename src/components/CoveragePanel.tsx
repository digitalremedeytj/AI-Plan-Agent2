import React from "react";
import { Loader2, X } from "lucide-react";
import * as api from "../api/client";
import type { ResearchDatasetSummary } from "../research/partnerData";
import { needsLabels, type Vertical } from "../research/datasetLabels";
import { COVERAGE_DAYS, COVERAGE_KINDS, coverage, type CoverageState } from "../research/libraryHealth";

// What the library holds for each vertical, and what it lacks. The verticals planned for most come
// first, so the gap most worth filling is at the top.

const CELL: Record<CoverageState, { label: string; className: string; title: string }> = {
  current: { label: "Current", className: "bg-emerald-50 text-emerald-700 border-emerald-200", title: "" },
  unknown: { label: "Date unknown", className: "bg-slate-50 text-slate-600 border-slate-200", title: "Its period gives no date." },
  old: { label: "Out of date", className: "bg-orange-50 text-orange-700 border-orange-200", title: "Older than we would like. It can still be used." },
  single: { label: "One advertiser only", className: "bg-white text-slate-500 border-slate-200 border-dashed", title: "Made for one advertiser, so it is not offered to others." },
  none: { label: "None", className: "", title: "" },
};

export function CoveragePanel({ datasets, verticals, onOpen, onClose }: { datasets: ResearchDatasetSummary[]; verticals: Vertical[]; onOpen: (datasetId: string, vertical: string) => void; onClose: () => void }) {
  const [counts, setCounts] = React.useState<{ plans: Record<string, number>; noVertical: number } | null>(null);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    api.getPlanVerticals().then(setCounts).catch(() => { setFailed(true); setCounts({ plans: {}, noVertical: 0 }); });
  }, []);

  const unlabeled = datasets.filter(needsLabels).length;
  const unreviewed = datasets.filter((d) => !needsLabels(d) && d.factCounts.approved === 0).length;
  return (
    <div className="p-5 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Coverage</h3>
          <p className="text-xs text-slate-500">What we have to back a plan in each vertical. Plans are those made in the last {COVERAGE_DAYS} days.</p>
        </div>
        <button type="button" onClick={onClose} className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-100 cursor-pointer" aria-label="Close coverage"><X className="w-4 h-4" /></button>
      </div>
      {(unlabeled > 0 || unreviewed > 0) && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Not counted: {[unlabeled > 0 && `${unlabeled} upload${unlabeled === 1 ? "" : "s"} without confirmed labels`, unreviewed > 0 && `${unreviewed} with no approved figures`].filter(Boolean).join(", ")}.
        </p>
      )}
      {failed && <p className="text-xs text-rose-600">The plans could not be counted, so verticals are in alphabetical order.</p>}
      {counts === null ? (
        <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400"><Loader2 className="w-4 h-4 animate-spin" /> Counting plans…</div>
      ) : (
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-wider text-slate-500">
              <th className="py-1.5 pr-2 font-semibold">Vertical</th>
              {COVERAGE_KINDS.map((kind) => <th key={kind.id} className="py-1.5 px-2 font-semibold" title={`Tags: ${kind.tags.join(", ")}`}>{kind.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {coverage(datasets, verticals, counts.plans).map((row) => (
              <tr key={row.vertical || "any"} className="border-t border-slate-100">
                <th className="py-2 pr-2 text-left font-semibold text-slate-800">
                  {row.name}
                  {row.plans > 0 && <span className="font-normal text-slate-500"> · {row.plans} plan{row.plans === 1 ? "" : "s"}</span>}
                </th>
                {COVERAGE_KINDS.map((kind) => {
                  const cell = row.cells[kind.id];
                  const look = CELL[cell.state];
                  if (cell.state === "none") return <td key={kind.id} className={`py-2 px-2 ${row.plans > 0 ? "font-bold text-rose-700" : "text-slate-300"}`}>None</td>;
                  return (
                    <td key={kind.id} className="py-2 px-2">
                      <button type="button" onClick={() => onOpen(cell.datasets[0].id, row.vertical)} title={[look.title, ...cell.datasets.map((d) => d.title)].filter(Boolean).join("\n")} className={`px-2 py-0.5 rounded border text-[11px] font-semibold cursor-pointer hover:brightness-95 ${look.className}`}>
                        {look.label}{cell.datasets.length > 1 ? ` (${cell.datasets.length})` : ""}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {counts !== null && counts.noVertical > 0 && <p className="text-[11px] text-slate-500">{counts.noVertical} more plan{counts.noVertical === 1 ? "" : "s"} from the last {COVERAGE_DAYS} days {counts.noVertical === 1 ? "has" : "have"} no vertical, so {counts.noVertical === 1 ? "it isn't" : "they aren't"} counted.</p>}
    </div>
  );
}
