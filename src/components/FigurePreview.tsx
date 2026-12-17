import React from "react";
import { AlertTriangle, ChevronDown, Loader2, Pin, PinOff } from "lucide-react";
import * as api from "../api/client";
import { MAX_PINNED_FIGURES, type PlanFigure } from "../research/partnerData";

// Which approved figures the plan is expected to use, before it is built. A plan holds only so many,
// chosen by how close they are to the brief; a pin is how a planner overrules that choice. Pinned
// figures are always given to the writer, but never forced into the plan.

interface Props {
  datasetIds: string[];
  pinned: string[];
  onPinnedChange: (pinned: string[]) => void;
  /** What the plan is about: a saved plan, or the brief as it stands. */
  about: { planId: string } | { advertiserName: string; text: string; geography: string };
}

const MANY = 8;

export function FigurePreview({ datasetIds, pinned, onPinnedChange, about }: Props) {
  const [open, setOpen] = React.useState(false);
  const [selection, setSelection] = React.useState<api.FigureSelection | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const request = JSON.stringify({ datasetIds, pinned, ...about });

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    // Waits for typing in the brief to settle.
    const timer = window.setTimeout(() => {
      api.previewFigureSelection(JSON.parse(request))
        .then((s) => { if (!cancelled) { setSelection(s); setError(null); } })
        .catch((err: any) => { if (!cancelled) setError(err?.message || "The figures could not be loaded."); })
        .finally(() => { if (!cancelled) setLoading(false); });
    }, 350);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [open, request]);

  const full = pinned.length >= MAX_PINNED_FIGURES;
  const toggle = (id: string) => onPinnedChange(pinned.includes(id) ? pinned.filter((x) => x !== id) : [...pinned, id].slice(0, MAX_PINNED_FIGURES));
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (f: PlanFigure) => words.every((w) => `${f.statement} ${f.credit} ${f.geography}`.toLowerCase().includes(w));
  const all = selection ? [...selection.used, ...selection.leftOut] : [];
  const isPinned = (f: PlanFigure) => pinned.includes(f.id);

  const row = (f: PlanFigure) => {
    const on = isPinned(f);
    return (
      <li key={f.id} className="flex items-start gap-1.5 text-[11px] leading-snug text-slate-700">
        <button
          type="button"
          onClick={() => toggle(f.id)}
          disabled={!on && full}
          aria-pressed={on}
          aria-label={`${on ? "Unpin" : "Pin"}: ${f.statement}`}
          title={on ? "Unpin" : full ? `Up to ${MAX_PINNED_FIGURES} figures can be pinned` : "Pin: ask for this figure in the plan"}
          className={`mt-px shrink-0 rounded p-0.5 cursor-pointer disabled:cursor-not-allowed disabled:opacity-30 ${on ? "bg-indigo-100 text-indigo-700" : "text-slate-400 hover:text-indigo-600 hover:bg-indigo-50"}`}
        >
          {on ? <PinOff className="w-3 h-3" /> : <Pin className="w-3 h-3" />}
        </button>
        <span className="min-w-0">{f.statement} <span className="text-slate-400">{f.credit}</span></span>
      </li>
    );
  };
  const list = (title: string, figures: PlanFigure[], note?: string) => {
    const shown = figures.filter(matches);
    return shown.length === 0 ? null : (
      <div>
        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{title} ({words.length ? `${shown.length} of ${figures.length}` : figures.length})</div>
        {note && <p className="text-[10px] text-slate-400">{note}</p>}
        <ul className="mt-1 max-h-44 overflow-y-auto space-y-1 pr-1">{shown.map(row)}</ul>
      </div>
    );
  };

  return (
    <div className="mt-2 border-t border-slate-200/70 pt-1.5">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 cursor-pointer">
        <ChevronDown className={`w-3 h-3 transition-transform ${open ? "rotate-180" : ""}`} />
        Preview figures{pinned.length > 0 ? ` (${pinned.length} pinned)` : ""}
        {open && loading && <Loader2 className="w-3 h-3 animate-spin text-slate-400" />}
      </button>
      {open && (
        <div className="mt-1.5 space-y-2">
          {error && <p className="text-[11px] text-rose-700">{error}</p>}
          {selection && (
            <>
              {selection.droppedPins > 0 && (
                <p className="flex items-start gap-1 text-[11px] text-amber-700">
                  <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />
                  <span>
                    {selection.droppedPins} pinned figure{selection.droppedPins === 1 ? " is" : "s are"} no longer approved, or from research not ticked here.{" "}
                    <button type="button" onClick={() => onPinnedChange(selection.pinned)} className="font-bold underline cursor-pointer">Remove</button>
                  </span>
                </p>
              )}
              {all.length > MANY && <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search these figures…" aria-label="Search these figures" className="w-full text-[11px] px-2 py-1 border border-slate-200 rounded-md bg-white" />}
              {list("Pinned", all.filter(isPinned))}
              {list("Likely figures", selection.used.filter((f) => !isPinned(f)), "The final choice is made when the plan runs: figures that do not relate to it are left out.")}
              {list("May not be used", selection.leftOut.filter((f) => !isPinned(f)), "Pin one to make sure it is.")}
              {words.length > 0 && !all.some(matches) && <p className="text-[11px] text-slate-500">Nothing matches that search.</p>}
              <p className="text-[10px] text-slate-400">
                Pin up to {MAX_PINNED_FIGURES}. The writer is asked to use pinned figures and you are told if one is missed.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
