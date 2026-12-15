import React from "react";
import { Check, Loader2, Sparkles, X } from "lucide-react";
import * as api from "../api/client";
import type { ResearchDatasetSummary } from "../research/partnerData";
import { labelProblem, type LabelProposal, type Vertical } from "../research/datasetLabels";
import { DatasetLabelFields } from "./DatasetLabelFields";

// Labels for research nobody has labelled yet, proposed by the AI in one pass. Each is confirmed (and
// corrected) by a person before it is saved, since labels decide whose plans the research reaches.

interface Props {
  datasets: ResearchDatasetSummary[];
  verticals: Vertical[];
  knownTags: string[];
  onSaved: () => void;
  onClose: () => void;
}

export function SuggestLabelsPanel({ datasets, verticals, knownTags, onSaved, onClose }: Props) {
  const [proposals, setProposals] = React.useState<LabelProposal[] | null>(null);
  const [saving, setSaving] = React.useState<string | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [failed, setFailed] = React.useState<string | null>(null);

  const load = React.useCallback(() => {
    setProposals(null);
    setFailed(null);
    api.suggestResearchLabels().then(setProposals).catch((err) => { setFailed(err?.message || "Labels could not be suggested."); setProposals([]); });
  }, []);
  React.useEffect(load, [load]);

  const confirm = async (proposal: LabelProposal, dataset: ResearchDatasetSummary) => {
    setSaving(proposal.id);
    try {
      const { id, ...labels } = proposal;
      await api.updateResearchDataset(id, dataset.revision, { ...labels, confirmLabels: true });
      setProposals((list) => (list ?? []).filter((p) => p.id !== id));
      setErrors(({ [id]: _, ...rest }) => rest);
      onSaved();
    } catch (err: any) {
      setErrors((e) => ({ ...e, [proposal.id]: err?.status === 409 ? "Someone else just changed this one. The list has been reloaded; confirm again." : err?.message || "Could not save." }));
      if (err?.status === 409) onSaved();
    } finally {
      setSaving(null);
    }
  };

  const rows = (proposals ?? []).flatMap((p) => { const d = datasets.find((x) => x.id === p.id); return d ? [{ p, d }] : []; });

  return (
    <div className="p-5 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900"><Sparkles className="w-4 h-4 text-indigo-500" /> Suggested labels</h3>
          <p className="text-xs text-slate-500">Check each one, then confirm it. Nothing is suggested to planners until its labels are confirmed.</p>
        </div>
        <button type="button" onClick={onClose} className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-100 cursor-pointer" aria-label="Close suggested labels"><X className="w-4 h-4" /></button>
      </div>
      {proposals === null && <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Reading titles and descriptions…</div>}
      {failed && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 flex justify-between gap-2"><span>{failed}</span><button type="button" onClick={load} className="font-bold underline cursor-pointer">Try again</button></div>}
      {proposals !== null && !failed && rows.length === 0 && <p className="py-10 text-center text-xs text-slate-500">Everything in the library is labeled.</p>}
      <ul className="space-y-3">
        {rows.map(({ p, d }) => {
          const problem = labelProblem({ ...p, advertiserName: d.advertiserName });
          return (
            <li key={p.id} className="rounded-xl border border-slate-200 p-3.5">
              <div className="text-xs font-bold text-slate-800">{d.title}</div>
              <div className="mb-2.5 text-[11px] text-slate-500">{d.providerLabel || d.provider}{d.advertiserName ? ` · prepared for ${d.advertiserName}` : ""}{d.category ? ` · ${d.category}` : ""}</div>
              <DatasetLabelFields value={p} advertiserName={d.advertiserName} onChange={(labels) => setProposals((list) => (list ?? []).map((x) => (x.id === p.id ? { ...x, ...labels } : x)))} verticals={verticals} knownTags={knownTags} />
              <div className="mt-3 flex items-center justify-end gap-2">
                {(errors[p.id] || problem) && <span className="text-[11px] text-rose-600">{errors[p.id] || problem}</span>}
                <button type="button" onClick={() => confirm(p, d)} disabled={Boolean(problem) || saving !== null} className="inline-flex items-center gap-1 text-[11px] font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 px-3 py-1.5 rounded-lg cursor-pointer disabled:cursor-not-allowed">
                  {saving === p.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />} Confirm labels
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
