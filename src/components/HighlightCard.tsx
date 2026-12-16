import React from "react";
import { captionBeside, type HighlightView, type HighlightVisual } from "../research/partnerHighlights";
import { timesAverage } from "../research/partnerCharts";
import { Bars } from "./PartnerChartsPanel";

// One finding from partner research: what was found, drawn the way its figures allow, and the
// partner's own sentence under it. The caller adds what can be done with it.

/** An index reads as a length from zero, with a line where average sits. Past 3x the bar is full. */
const INDEX_FULL = 300;

function AgainstAverage({ index, shareText }: { index: number; shareText?: string }) {
  const width = Math.min(index, INDEX_FULL) / INDEX_FULL * 100;
  const average = 100 / INDEX_FULL * 100;
  return (
    <div role="img" aria-label={`${shareText ? `${shareText}, ` : ""}index ${index}, ${timesAverage(index)}`}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-2xl font-display font-extrabold leading-none text-indigo-700 tabular-nums">{shareText ?? timesAverage(index)}</span>
        <span className="text-xs font-semibold text-slate-600">{shareText ? timesAverage(index) : `index ${index}`}</span>
      </div>
      <div className="relative mt-2 h-2 rounded-full bg-slate-100">
        <span className={`absolute inset-y-0 left-0 rounded-full ${index < 100 ? "bg-amber-600" : "bg-indigo-500"}`} style={{ width: `${width}%` }} />
        <span className="absolute -inset-y-1 w-px bg-slate-500" style={{ left: `${average}%` }} />
      </div>
      <div className="relative mt-1 h-3 text-[10px] text-slate-500"><span className="absolute -translate-x-1/2" style={{ left: `${average}%` }}>Average</span></div>
    </div>
  );
}

export function HighlightFigure({ visual }: { visual: HighlightVisual }) {
  switch (visual.kind) {
    case "compare":
      return <Bars chart={visual.chart} />;
    case "average":
      return <AgainstAverage index={visual.index} shareText={visual.shareText} />;
    case "share":
      return (
        <div role="img" aria-label={visual.display}>
          <div className="text-2xl font-display font-extrabold leading-none text-indigo-700 tabular-nums">{visual.display}</div>
          <div className="mt-2 h-2 rounded-full bg-slate-100"><span className="block h-full rounded-full bg-indigo-500" style={{ width: `${Math.max(1, visual.value)}%` }} /></div>
        </div>
      );
    case "number":
      // As the partner wrote it, so it can be a phrase: long ones take a smaller size.
      return <div className={`font-display font-extrabold leading-tight text-indigo-700 tabular-nums break-words ${visual.display.length > 16 ? "text-lg" : "text-2xl"}`}>{visual.display}</div>;
  }
}

interface Props {
  view: Pick<HighlightView, "headline" | "statement" | "caption" | "visual">;
  /** Replaces the headline while it is being edited. */
  title?: React.ReactNode;
  badges?: React.ReactNode;
  /** Under the partner's sentence: on a plan, what the finding means for it. */
  children?: React.ReactNode;
  actions?: React.ReactNode;
  selected?: boolean;
  onOpen?: () => void;
}

export function HighlightCard({ view, title, badges, actions, children, selected, onOpen }: Props) {
  const caption = captionBeside(view.caption, view.statement || view.headline);
  return (
    <article className={`flex min-w-0 flex-col rounded-xl border bg-white p-3.5 ${selected ? "border-indigo-400 ring-1 ring-indigo-400" : "border-slate-200"}`}>
      <div className="flex items-start justify-between gap-2">
        {title ?? <h4 className="min-w-0 text-sm font-display font-bold leading-snug text-slate-900">{view.headline}</h4>}
        {actions}
      </div>
      <div className="my-3"><HighlightFigure visual={view.visual} /></div>
      <div className="mt-auto">
        {view.statement && <p className="text-xs leading-snug text-slate-600">{view.statement}</p>}
        {caption && <p className="mt-1 text-[11px] leading-snug text-slate-500">{caption}</p>}
        {children}
        {(badges || onOpen) && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {badges}
            {onOpen && <button type="button" onClick={onOpen} className="ml-auto text-[11px] font-semibold text-indigo-700 hover:underline cursor-pointer">See it in the file</button>}
          </div>
        )}
      </div>
    </article>
  );
}
