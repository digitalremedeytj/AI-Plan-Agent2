import React from "react";
import { MapPin } from "lucide-react";
import { joinNames, shortPlaceName } from "../planning/geoFootprint";
import type { MarketsQuestion } from "../research/researchMarkets";

// Asked before a run starts, when the research covers markets the plan does not. Nothing is ticked: research
// can cover places the client does not serve, so choosing is the planner's call.

interface Props {
  question: MarketsQuestion;
  /** The markets or states the plan has now. */
  targets: string[];
  onTarget: (ids: string[]) => void;
  onKeep: () => void;
  /** Back to the brief, with nothing started. */
  onCancel: () => void;
}

export function ResearchMarketsModal({ question, targets, onTarget, onKeep, onCancel }: Props) {
  const [chosen, setChosen] = React.useState<string[]>([]);
  const { markets, kind, adds } = question;
  const noun = question.type === "State" ? (markets.length === 1 ? "state" : "states") : markets.length === 1 ? "market" : "markets";
  const names = targets.map(shortPlaceName);
  const planned = joinNames(names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names);
  const all = chosen.length === markets.length;

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-900/40 p-4 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="research-markets-title" className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-600"><MapPin className="h-4 w-4" aria-hidden /> Partner research</div>
          <h2 id="research-markets-title" className="mt-0.5 font-display text-base font-bold text-slate-900">
            {kind === "national" ? `Your research covers ${markets.length} ${noun}, but this plan is set to National` : "Your research covers none of this plan's markets"}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            {kind === "national"
              ? "Choose any the client serves to plan for those only. Markets change the plan's reach and budget."
              : adds
                ? `The plan targets ${planned}. Choose any the client also serves to add them. Markets change the plan's reach and budget.`
                : `The plan targets ${planned}. Choosing here replaces that, because a plan holds either states or DMAs.`}
          </p>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {markets.length > 2 && (
            <button type="button" onClick={() => setChosen(all ? [] : markets.map((m) => m.id))} className="mb-2 cursor-pointer text-[11px] font-semibold text-indigo-700 hover:underline">{all ? "Clear all" : "Select all"}</button>
          )}
          <ul className="grid gap-2 sm:grid-cols-2">
            {markets.map((m) => (
              <li key={m.id}>
                <label className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium text-slate-800 ${chosen.includes(m.id) ? "border-indigo-300 bg-indigo-50/50" : "border-slate-200 hover:bg-slate-50"}`}>
                  <input type="checkbox" checked={chosen.includes(m.id)} onChange={() => setChosen((c) => (c.includes(m.id) ? c.filter((x) => x !== m.id) : [...c, m.id]))} className="h-3.5 w-3.5 accent-indigo-600" />
                  {m.target}
                </label>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11px] leading-relaxed text-slate-500">If you keep {kind === "national" ? "National" : "the plan's markets"}, the research is still used, with each figure labeled by where it was measured.</p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-b-2xl border-t border-slate-100 bg-slate-50/60 px-5 py-3">
          <button type="button" onClick={onCancel} className="cursor-pointer rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100">Back to brief</button>
          <div className="flex gap-2">
            <button type="button" onClick={onKeep} className="cursor-pointer rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">{kind === "national" ? "Keep National" : "Keep my markets"}</button>
            <button type="button" onClick={() => onTarget(chosen)} disabled={chosen.length === 0} className="cursor-pointer rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300">{adds ? "Add" : "Target"} selected {question.type === "State" ? "states" : "markets"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
