import React from "react";
import { ArrowDown, ArrowUp, BarChart3, Check, Download, Eye, EyeOff, Pencil, Table2, Trash2 } from "lucide-react";
import type { PartnerEvidence, PartnerProvider } from "../research/partnerData";
import { CHART_KIND_LABELS, chartCaption, chartGeometry, timesAverage, type PartnerChart } from "../research/partnerCharts";
import { PARTNER_CHARTS_SECTION } from "../research/partnerSections";
import { PartnerLogo } from "./PartnerLogo";
import { SectionVisibilityButton } from "./SectionVisibilityButton";

// "What the data shows": partner figures as charts a client reads at a glance. Every value was read
// from an approved figure by code (partnerCharts.ts). Planners can retitle, reorder, hide or remove a
// chart, but never change a value: the point of the section is that the numbers are the partner's.

interface Props {
  charts: PartnerChart[];
  providers: Array<Pick<PartnerProvider, "id" | "name" | "logoUrl" | "color">>;
  isShareView: boolean;
  isHidden: boolean;
  onToggleHidden: (sectionKey: string, inactive: boolean) => void;
  /** Absent on a share link. */
  onChange?: (charts: PartnerChart[]) => void;
  onExport?: () => void;
}

export function PartnerChartsPanel({ charts, providers, isShareView, isHidden, onToggleHidden, onChange, onExport }: Props) {
  const shown = isShareView ? charts.filter((c) => !c.hidden) : charts;
  if (shown.length === 0) return null;
  const edit = (id: string, change: Partial<PartnerChart>) => onChange?.(charts.map((c) => (c.id === id ? { ...c, ...change } : c)));
  const move = (index: number, by: number) => {
    const next = [...charts];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    onChange?.(next);
  };
  return (
    <div
      data-plan-section={PARTNER_CHARTS_SECTION}
      className={`group relative rounded-2xl border p-5 md:p-6 transition-all ${
        isHidden ? "border-dashed border-slate-300 bg-slate-100/70 opacity-40 hover:opacity-70" : "border-slate-200 bg-white shadow-xs"
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2 text-indigo-600 text-xs font-bold uppercase tracking-wider"><BarChart3 className="w-4 h-4" /> What the data shows</div>
        <div className="flex items-center gap-1">
          {onExport && shown.some((c) => !c.hidden) && (
            <button type="button" onClick={onExport} className="p-1.5 text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200/90 rounded-lg inline-flex items-center justify-center cursor-pointer" title="Export presentation slides" aria-label="Export chart slides">
              <Download className="w-4 h-4" />
            </button>
          )}
          {!isShareView && <SectionVisibilityButton sectionKey={PARTNER_CHARTS_SECTION} isInactive={isHidden} onToggle={onToggleHidden} />}
        </div>
      </div>
      <div className={`grid gap-5 ${shown.length > 1 ? "lg:grid-cols-2" : ""}`}>
        {shown.map((chart, i) => (
          <ChartCard
            key={chart.id}
            chart={chart}
            provider={providers.find((p) => p.id === chart.provider)}
            controls={onChange && !isShareView ? {
              onRetitle: (title) => edit(chart.id, { title }),
              onHide: () => edit(chart.id, { hidden: !chart.hidden }),
              onUp: i > 0 ? () => move(i, -1) : undefined,
              onDown: i < charts.length - 1 ? () => move(i, 1) : undefined,
              onRemove: () => onChange(charts.filter((c) => c.id !== chart.id)),
            } : undefined}
          />
        ))}
      </div>
    </div>
  );
}

interface Controls {
  onRetitle: (title: string) => void;
  onHide: () => void;
  onUp?: () => void;
  onDown?: () => void;
  onRemove: () => void;
}

function ChartCard({ chart, provider, controls }: { chart: PartnerChart; provider?: Props["providers"][number]; controls?: Controls }) {
  const [editing, setEditing] = React.useState<string | null>(null);
  const [asTable, setAsTable] = React.useState(false);
  const save = () => {
    const title = editing?.trim().slice(0, 100);
    if (title && title !== chart.title) controls?.onRetitle(title);
    setEditing(null);
  };
  const tool = "h-6 w-6 inline-flex items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer disabled:opacity-30 disabled:cursor-default";
  return (
    <figure className={`min-w-0 rounded-xl border p-4 flex flex-col ${chart.hidden ? "border-dashed border-slate-300 bg-slate-50 opacity-60" : "border-slate-100"}`}>
      <figcaption className="mb-3">
        <div className="flex items-start justify-between gap-2">
          {editing === null ? (
            <h3 className="text-sm font-display font-bold text-slate-900 leading-snug">{chart.title}</h3>
          ) : (
            <input
              autoFocus
              value={editing}
              maxLength={100}
              aria-label="Chart title"
              onChange={(e) => setEditing(e.target.value)}
              onBlur={save}
              onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setEditing(null); }}
              className="flex-1 min-w-0 text-sm font-bold px-2 py-1 border border-indigo-200 rounded-md"
            />
          )}
          {controls && (
            <div className="flex shrink-0">
              {editing === null
                ? <button type="button" className={tool} onClick={() => setEditing(chart.title)} aria-label="Edit title" title="Edit title"><Pencil className="w-3.5 h-3.5" /></button>
                : <button type="button" className={tool} onMouseDown={(e) => e.preventDefault()} onClick={save} aria-label="Save title" title="Save title"><Check className="w-3.5 h-3.5" /></button>}
              <button type="button" className={tool} disabled={!controls.onUp} onClick={controls.onUp} aria-label="Move chart earlier" title="Move earlier"><ArrowUp className="w-3.5 h-3.5" /></button>
              <button type="button" className={tool} disabled={!controls.onDown} onClick={controls.onDown} aria-label="Move chart later" title="Move later"><ArrowDown className="w-3.5 h-3.5" /></button>
              <button type="button" className={tool} onClick={controls.onHide} aria-label={chart.hidden ? "Show chart to client" : "Hide chart from client"} title={chart.hidden ? "Hidden from the client. Click to show" : "Hide from the client"}>{chart.hidden ? <EyeOff className="w-3.5 h-3.5 text-amber-600" /> : <Eye className="w-3.5 h-3.5" />}</button>
              <button type="button" className={tool} onClick={controls.onRemove} aria-label="Remove chart" title="Remove from the plan. History can bring it back"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
          )}
        </div>
        <p className="mt-0.5 text-[11px] text-slate-500 leading-snug">{chartCaption(chart)}</p>
      </figcaption>

      {asTable ? (
        <table className="w-full text-xs flex-1">
          <thead><tr className="text-left text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-100"><th className="py-1 pr-2 font-semibold">As the partner reported it</th><th className="py-1 font-semibold text-right">{chart.kind === "index" ? "Index" : "Value"}</th></tr></thead>
          <tbody>{chart.points.map((p) => <tr key={p.factId} className="border-b border-slate-50 last:border-0"><td className="py-1.5 pr-2 text-slate-600 leading-snug">{p.statement}</td><td className="py-1.5 text-right tabular-nums font-semibold text-slate-700 align-top">{p.display}</td></tr>)}</tbody>
        </table>
      ) : <Bars chart={chart} />}

      <div className="mt-3 pt-2 flex items-center justify-between gap-2 border-t border-slate-50">
        <button type="button" onClick={() => setAsTable((v) => !v)} aria-pressed={asTable} className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-indigo-700 cursor-pointer">
          {asTable ? <><BarChart3 className="w-3 h-3" /> Show chart</> : <><Table2 className="w-3 h-3" /> Show figures</>}
        </button>
        <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Source {provider ? <PartnerLogo provider={provider} size="sm" label={chart.providerLabel} /> : <span>{chart.providerLabel}</span>}
        </span>
      </div>
    </figure>
  );
}

/** A chart's bars alone: also what a comparison highlight shows. */
export function Bars({ chart }: { chart: PartnerChart }) {
  const { average, bars } = chartGeometry(chart);
  return (
    <div className="flex-1" role="img" aria-label={`${CHART_KIND_LABELS[chart.kind]}: ${chart.points.map((p) => `${p.label} ${p.display}`).join(", ")}`}>
      <ul className="space-y-1">
        {chart.points.map((p, i) => (
          <li key={p.factId} className="relative group/bar grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-2 py-1 text-xs rounded-md hover:bg-slate-50">
            <span className="text-slate-700 leading-tight">{p.label}</span>
            <span className="relative h-3">
              <span className={`absolute inset-y-0 ${average === null ? "rounded-r" : bars[i].below ? "rounded-l bg-amber-600" : "rounded-r"} ${bars[i].below ? "" : "bg-indigo-500"}`} style={{ left: `${bars[i].left}%`, width: `max(2px, ${bars[i].width}%)` }} />
              {average !== null && <span className="absolute -inset-y-2 w-px bg-slate-400" style={{ left: `${average}%` }} />}
            </span>
            <span className="text-right tabular-nums font-semibold text-slate-700 min-w-[3.25rem]">
              {p.display}
              {chart.kind === "index" && <span className="block text-[10px] font-normal text-slate-500">{timesAverage(p.value)}</span>}
            </span>
            <span role="tooltip" className="pointer-events-none absolute left-0 bottom-full z-10 mb-1 hidden max-w-full rounded-md bg-slate-900 px-2 py-1 text-[11px] leading-snug text-white shadow-lg group-hover/bar:block">{p.statement}</span>
          </li>
        ))}
      </ul>
      {average !== null && <p className="mt-2 text-[10px] text-slate-500"><span className="inline-block w-px h-2.5 bg-slate-400 mr-1 align-middle" />The line is the average, an index of 100. An index compares likelihood; it is not a share of people.</p>}
    </div>
  );
}
