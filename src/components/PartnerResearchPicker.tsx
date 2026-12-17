import React from "react";
import { ChevronDown, Database, Loader2, ShieldCheck, Sparkles } from "lucide-react";
import * as api from "../api/client";
import { providerById, toAdvertiserKey, type PartnerProvider, type ResearchDatasetSummary } from "../research/partnerData";
import {
  DEFAULT_VERTICALS,
  NO_FILTER,
  audienceOf,
  filterLibrary,
  filterOptions,
  suggestResearch,
  verticalName,
  type LibraryFilter,
  type Vertical,
} from "../research/datasetLabels";
import { briefGap, newestFirst } from "../research/libraryHealth";
import { LabelSummary } from "./DatasetLabelFields";
import { FreshnessBadge } from "./FreshnessBadge";
import { FigurePreview } from "./FigurePreview";
import { PartnerLogo } from "./PartnerLogo";

// In the brief: the partner research to build the plan with. The library is shared, so research
// prepared for one advertiser can back another's plan (the other client is never named in it).
// Until the planner ticks something, the advertiser's own research with approved figures is used
// (selection null), like past campaigns. Research with nothing approved cannot be ticked.
// Other advertisers' research is suggested when its confirmed labels fit the brief (datasetLabels.ts),
// never ticked for the planner: it was made for another client, so using it is the planner's call.
// Research made for one other advertiser only stays hidden until the planner asks to see it.

interface Props {
  advertiserName: string;
  /** null: the advertiser's own approved research. */
  selection: string[] | null;
  onChange: (selection: string[]) => void;
  /** What a null selection resolves to, for the generation request. */
  onDefaults: (ids: string[]) => void;
  /** The library as loaded, so the brief can tell which markets the chosen research covers. */
  onLibrary?: (datasets: ResearchDatasetSummary[]) => void;
  onManage: (datasetId?: string) => void;
  refreshKey: number;
  /** What the brief says, to suggest other advertisers' research that fits it. */
  brief?: { text: string; geography: string; verticals: string[]; tags: string[] };
  /** Figures the planner wants in the plan, by id. */
  pinned: string[];
  onPinnedChange: (pinned: string[]) => void;
  /** Set for a saved plan, whose figures are chosen from the plan rather than the brief form. */
  planId?: string;
}

export function PartnerResearchPicker({ advertiserName, selection, onChange, onDefaults, onLibrary, onManage, refreshKey, brief, pinned, onPinnedChange, planId }: Props) {
  const [datasets, setDatasets] = React.useState<ResearchDatasetSummary[] | null>(null);
  const [providers, setProviders] = React.useState<PartnerProvider[] | undefined>(undefined);
  const [showOthers, setShowOthers] = React.useState(false);
  const [showSameVertical, setShowSameVertical] = React.useState(false);
  const [hideSingle, setHideSingle] = React.useState(true);
  const [filter, setFilter] = React.useState<LibraryFilter>(NO_FILTER);
  const [verticals, setVerticals] = React.useState<Vertical[]>(DEFAULT_VERTICALS);
  const advertiserKey = toAdvertiserKey(advertiserName);

  React.useEffect(() => {
    let cancelled = false;
    api.listResearchDatasets().then((list) => { if (!cancelled) { setDatasets(list); onLibrary?.(list); } }).catch(() => !cancelled && setDatasets([]));
    api.getResearchVerticals().then((r) => !cancelled && setVerticals(r.verticals)).catch(() => {});
    api.getPartnerProviders().then((r) => !cancelled && setProviders(r.providers)).catch(() => {});
    return () => { cancelled = true; };
  }, [refreshKey]);

  // Newer data first; age never hides anything.
  const library = React.useMemo(() => newestFirst(datasets || []), [datasets]);
  const own = library.filter((d) => advertiserKey && d.advertiserKey === advertiserKey);
  const others = library.filter((d) => !own.includes(d));
  const gap = brief && own.every((d) => d.factCounts.approved === 0) ? briefGap(library, brief.verticals) : null;
  const defaults = own.filter((d) => d.factCounts.approved > 0).map((d) => d.id);
  const defaultsKey = defaults.join(",");

  React.useEffect(() => {
    onDefaults(defaults);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultsKey]);

  const current = selection ?? defaults;
  const suggestions = React.useMemo(
    () => (datasets && brief ? suggestResearch(others, { advertiserName, ...brief }, verticals) : { suggested: [], sameVertical: [] }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [datasets, advertiserKey, brief, verticals],
  );
  const offeredIds = new Set([...suggestions.suggested.map((s) => s.id), ...suggestions.sameVertical]);
  const toggle = (id: string) => onChange(current.includes(id) ? current.filter((x) => x !== id) : [...current, id]);
  const rest = others.filter((d) => !offeredIds.has(d.id));
  const singleCount = rest.filter((d) => audienceOf(d) === "advertiser").length;
  const listed = rest.filter((d) => !hideSingle || audienceOf(d) !== "advertiser");
  const matching = new Set(filterLibrary(listed, filter, verticals).map((d) => d.id));
  const options = filterOptions(listed, filter, verticals);
  // Ticked research from the wider library stays visible even when the list is folded or filtered away.
  const othersShown = rest.filter((d) => (showOthers && matching.has(d.id)) || current.includes(d.id));
  const sameVerticalShown = suggestions.sameVertical.filter((id) => showSameVertical || current.includes(id));
  const briefVerticals = (brief?.verticals ?? []).map((id) => verticalName(id, verticals)).join(" & ");
  const tickedCount = current.filter((id) => (datasets || []).some((d) => d.id === id)).length;

  const row = (d: ResearchDatasetSummary, showAdvertiser: boolean, reason?: string, showLabels = false) => {
    const usable = d.factCounts.approved > 0;
    return (
      <li key={d.id}>
        <label className={`flex items-start gap-2 ${usable ? "cursor-pointer" : "opacity-70"}`}>
          <input type="checkbox" disabled={!usable} checked={usable && current.includes(d.id)} onChange={() => toggle(d.id)} className="mt-0.5 h-3.5 w-3.5 accent-indigo-600 cursor-pointer disabled:cursor-not-allowed" />
          <span className="min-w-0 text-[11px] leading-snug text-slate-700">
            <span className="inline-flex align-middle mr-1"><PartnerLogo provider={providerById(d.provider, providers)} size="sm" /></span>
            <span className="font-semibold">{d.title}</span>
            <span className="text-slate-400">
              {showAdvertiser && d.advertiserName ? ` · for ${d.advertiserName}` : ""}
              {usable ? ` · ${d.factCounts.approved} approved figure${d.factCounts.approved === 1 ? "" : "s"}` : ""}
            </span>{" "}
            <FreshnessBadge dataset={d} />
            {d.factCounts.pending > 0 && (
              <button type="button" onClick={(e) => { e.preventDefault(); onManage(d.id); }} className="ml-1 text-amber-700 font-semibold hover:underline cursor-pointer">
                {d.factCounts.pending} to review
              </button>
            )}
            {reason && <span className="block text-[10px] text-indigo-600">{reason}</span>}
            {showLabels && <LabelSummary dataset={d} verticals={verticals} />}
          </span>
        </label>
      </li>
    );
  };

  return (
    <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
          <Database className="w-3.5 h-3.5 text-indigo-500" /> Partner research
          {tickedCount > 0 && <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-100 rounded px-1.5">{tickedCount} in use</span>}
        </span>
        <button type="button" onClick={() => onManage()} className="text-[11px] font-bold text-indigo-700 hover:text-indigo-900 cursor-pointer">
          {datasets && datasets.length ? "Library" : "Upload data"}
        </button>
      </div>
      {datasets === null ? (
        <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-400"><Loader2 className="w-3 h-3 animate-spin" /> Checking the library…</div>
      ) : datasets.length === 0 ? (
        <p className="mt-1 text-[11px] leading-snug text-slate-500">Upload GWI, Resonate, MediaRadar, Statista or Census data and the plan is built on it, credited to the partner.</p>
      ) : (
        <>
          {own.length > 0 && <ul className="mt-1.5 space-y-1">{own.map((d) => row(d, false))}</ul>}
          {own.length === 0 && advertiserKey && <p className="mt-1 text-[11px] text-slate-500">None prepared for {advertiserName.trim()} yet.</p>}
          {gap && (
            <p className="mt-1 text-[11px] text-amber-700">
              {gap.single
                ? `The research for ${gap.verticals.map((id) => verticalName(id, verticals)).join(" or ")} was made for one other advertiser only.`
                : `No research labeled ${gap.verticals.map((id) => verticalName(id, verticals)).join(" or ")} yet.`}{" "}
              <button type="button" onClick={() => onManage()} className="font-bold underline cursor-pointer">Upload some</button>
            </p>
          )}
          {suggestions.suggested.length > 0 && (
            <div className="mt-1.5">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-indigo-700"><Sparkles className="w-3 h-3" /> Suggested for this brief</div>
              <ul className="mt-1 space-y-1">{suggestions.suggested.map((sug) => { const d = others.find((x) => x.id === sug.id); return d ? row(d, true, sug.reason) : null; })}</ul>
            </div>
          )}
          {suggestions.sameVertical.length > 0 && (
            <div className="mt-1.5">
              <button type="button" onClick={() => setShowSameVertical((v) => !v)} aria-expanded={showSameVertical} className="flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer">
                <ChevronDown className={`w-3 h-3 transition-transform ${showSameVertical ? "rotate-180" : ""}`} />
                More in {briefVerticals} ({suggestions.sameVertical.length})
              </button>
              {sameVerticalShown.length > 0 && <ul className="mt-1 space-y-1">{sameVerticalShown.map((id) => { const d = others.find((x) => x.id === id); return d ? row(d, true) : null; })}</ul>}
            </div>
          )}
          {rest.length > 0 && (
            <div className="mt-1.5">
              <button type="button" onClick={() => setShowOthers((v) => !v)} aria-expanded={showOthers} className="flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer">
                <ChevronDown className={`w-3 h-3 transition-transform ${showOthers ? "rotate-180" : ""}`} />
                {advertiserKey ? "Other research in the library" : "Research in the library"} ({listed.length}{hideSingle && singleCount > 0 ? `, ${singleCount} hidden` : ""})
              </button>
              {showOthers && (
                <div className="mt-1 space-y-1">
                  {singleCount > 0 && (
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                      <input type="checkbox" checked={hideSingle} onChange={(e) => setHideSingle(e.target.checked)} className="h-3 w-3 accent-indigo-600 cursor-pointer" />
                      Hide research made for one advertiser only ({singleCount})
                    </label>
                  )}
                  {listed.length > 3 && (
                    <>
                      <div className="grid grid-cols-2 gap-1">
                        {(["vertical", "tag"] as const).map((key) => (
                          <select key={key} value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })} aria-label={`Filter by ${key}`} className="text-[11px] px-1.5 py-1 border border-slate-200 rounded-md bg-white min-w-0">
                            <option value="">{key === "vertical" ? "All verticals" : "All tags"}</option>
                            {options[key].map((o) => <option key={o.value} value={o.value}>{o.label} ({o.count})</option>)}
                          </select>
                        ))}
                      </div>
                      <input value={filter.query} onChange={(e) => setFilter({ ...filter, query: e.target.value })} placeholder="Search partner, market, topic…" className="w-full text-[11px] px-2 py-1 border border-slate-200 rounded-md bg-white" />
                    </>
                  )}
                  {listed.length > 0 && matching.size === 0 && <p className="text-[11px] text-slate-500">Nothing matches those filters.</p>}
                </div>
              )}
              {othersShown.length > 0 && <ul className="mt-1 space-y-1">{othersShown.map((d) => row(d, true, undefined, true))}</ul>}
            </div>
          )}
          {(tickedCount > 0 || pinned.length > 0) && (
            <FigurePreview
              key={refreshKey}
              datasetIds={current}
              pinned={pinned}
              onPinnedChange={onPinnedChange}
              about={planId ? { planId } : { advertiserName, text: brief?.text ?? "", geography: brief?.geography ?? "" }}
            />
          )}
          <p className="pt-1.5 flex items-center gap-1 text-[10px] text-slate-400">
            <ShieldCheck className="w-3 h-3" /> Only approved figures are used. Research prepared for another client never names them in this plan.
          </p>
        </>
      )}
    </div>
  );
}
