import React from "react";
import { ArrowDown, ArrowUp, Check, Lightbulb, Loader2, Pencil, RefreshCw, X } from "lucide-react";
import type { DatasetHighlight, ResearchDataset } from "../research/partnerData";
import { MAX_HIGHLIGHTS, headlineProblem, pairFigures, strengthOf, viewHighlights, type HighlightView } from "../research/partnerHighlights";
import { HighlightCard } from "./HighlightCard";

// The first thing in an open dataset: the few findings worth knowing. Changes are part of the review
// and save with it. They follow the draft, so rejecting a figure takes its highlight away at once.

interface Props {
  dataset: ResearchDataset;
  onChange: (highlights: DatasetHighlight[]) => void;
  /** Opens a figure in the list, with its source beside it. */
  onOpenFigure: (factId: string) => void;
  selectedFactId: string | null;
  onFind: () => void;
  finding: boolean;
  /** Why they cannot be looked for now. */
  findBlocked?: string;
}

export function KeyHighlights({ dataset, onChange, onOpenFigure, selectedFactId, onFind, finding, findBlocked }: Props) {
  const [editing, setEditing] = React.useState<{ id: string; text: string } | null>(null);
  const views = React.useMemo(() => viewHighlights(dataset), [dataset]);
  const pairs = React.useMemo(() => pairFigures(dataset.facts.filter((f) => f.status !== "rejected")), [dataset.facts]);
  const all = dataset.highlights ?? [];
  if (dataset.facts.length === 0) return null;

  // Ones not shown now (their figure was rejected) keep their place in case that is undone.
  const swap = (a: string, b: string) => {
    const next = [...all];
    const [i, j] = [next.findIndex((h) => h.id === a), next.findIndex((h) => h.id === b)];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const save = () => {
    if (!editing) return;
    const headline = editing.text.replace(/\s+/g, " ").trim();
    onChange(all.map((h) => (h.id === editing.id && headline !== h.headline ? { ...h, headline, source: "person" } : h)));
    setEditing(null);
  };
  const wordingProblem = (view: HighlightView) => {
    const h = all.find((x) => x.id === view.id);
    if (!h?.headline || h.source !== "person") return null;
    const cited = h.factIds.flatMap((id) => dataset.facts.find((f) => f.id === id) ?? []);
    return headlineProblem(h.headline, cited, strengthOf(view.lead, pairs), view.visual.kind === "compare");
  };
  const tool = "inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer disabled:opacity-30 disabled:cursor-default";

  return (
    <section aria-label="Key highlights" className="border-b border-slate-100 bg-indigo-50/30 px-5 py-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900"><Lightbulb className="h-4 w-4 text-indigo-600" aria-hidden /> Key highlights</h3>
        <button type="button" onClick={onFind} disabled={finding || Boolean(findBlocked)} title={findBlocked || "Looks for the findings most worth knowing. Ones you starred or reworded stay."} className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:text-indigo-700 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50">
          {finding ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} {finding ? "Finding…" : "Find highlights"}
        </button>
      </div>
      {views.length === 0 ? (
        <p className="text-xs text-slate-500">
          {finding ? "Looking through the figures. This takes up to a minute."
            : dataset.highlights === undefined ? "Nobody has looked for highlights in this research yet."
            : "Nothing here stood out. Star a figure below to make it a highlight."}
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {views.map((view, i) => {
            const problem = wordingProblem(view);
            return (
              <HighlightCard
                key={view.id}
                view={view}
                selected={selectedFactId !== null && view.factIds.includes(selectedFactId)}
                onOpen={() => onOpenFigure(view.lead.id)}
                title={editing?.id === view.id ? (
                  <input
                    autoFocus
                    value={editing.text}
                    maxLength={160}
                    aria-label="Highlight headline"
                    onChange={(e) => setEditing({ id: view.id, text: e.target.value })}
                    onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") { e.stopPropagation(); setEditing(null); } }}
                    onBlur={save}
                    className="min-w-0 flex-1 rounded-md border border-indigo-200 px-2 py-1 text-sm font-bold"
                  />
                ) : undefined}
                actions={(
                  <div className="flex shrink-0">
                    {editing?.id === view.id
                      ? <button type="button" className={tool} onMouseDown={(e) => e.preventDefault()} onClick={save} aria-label="Save headline" title="Save headline"><Check className="h-3.5 w-3.5" /></button>
                      : <button type="button" className={tool} onClick={() => setEditing({ id: view.id, text: view.headline })} aria-label="Edit headline" title="Edit headline"><Pencil className="h-3.5 w-3.5" /></button>}
                    <button type="button" className={tool} disabled={i === 0} onClick={() => swap(view.id, views[i - 1].id)} aria-label="Move highlight earlier" title="Move earlier"><ArrowUp className="h-3.5 w-3.5" /></button>
                    <button type="button" className={tool} disabled={i === views.length - 1} onClick={() => swap(view.id, views[i + 1].id)} aria-label="Move highlight later" title="Move later"><ArrowDown className="h-3.5 w-3.5" /></button>
                    <button type="button" className={tool} onClick={() => onChange(all.filter((h) => h.id !== view.id))} aria-label="Remove highlight" title="Remove highlight. The figure stays"><X className="h-3.5 w-3.5" /></button>
                  </div>
                )}
                badges={(
                  <>
                    {!view.reviewed && <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">Not reviewed yet</span>}
                    {view.sizeUnknown && <span className="text-[10px] text-slate-500">Group size not reported</span>}
                    {problem && <span className="text-[11px] text-amber-800">Check the wording. {problem}.</span>}
                  </>
                )}
              />
            );
          })}
        </div>
      )}
      {views.length >= MAX_HIGHLIGHTS && <p className="mt-2 text-[11px] text-slate-500">{MAX_HIGHLIGHTS} is the most a dataset shows. Remove one to star another figure.</p>}
    </section>
  );
}
