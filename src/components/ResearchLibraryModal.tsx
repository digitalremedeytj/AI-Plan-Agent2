import React from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, CheckCircle2, Database, FileText, Grid3x3, Loader2, Pencil, RefreshCw, Search, Sparkles, Star, Trash2, Upload, X, XCircle } from "lucide-react";
import * as api from "../api/client";
import {
  FACT_MEASURES,
  FACT_MEASURE_LABELS,
  PARTNER_PROVIDERS,
  RESEARCH_ACCEPT,
  MAX_FACTS_PER_DATASET,
  MAX_RESEARCH_FILES,
  isResearchFileType,
  providerById,
  type FactStatus,
  type PartnerProvider,
  type ResearchDataset,
  type ResearchDatasetSummary,
  type ResearchFact,
} from "../research/partnerData";
import {
  DEFAULT_VERTICALS,
  NO_FILTER,
  filterLibrary,
  filterOptions,
  labelProblem,
  needsLabels,
  tagsInUse,
  type LibraryFilter,
  type Vertical,
} from "../research/datasetLabels";
import { isPeriodEnd, monthLabel, parsePeriodEnd } from "../research/libraryHealth";
import { approveClear, figureWarnings } from "../research/factReview";
import { MAX_HIGHLIGHTS, starredHighlight, viewHighlights } from "../research/partnerHighlights";
import { DatasetLabelFields, LabelSummary } from "./DatasetLabelFields";
import { CoveragePanel } from "./CoveragePanel";
import { FreshnessBadge } from "./FreshnessBadge";
import { FigureSourcePanel } from "./FigureSourcePanel";
import { KeyHighlights } from "./KeyHighlights";
import { PartnerLogo } from "./PartnerLogo";
import { SuggestLabelsPanel } from "./SuggestLabelsPanel";

// The partner research library: upload GWI, Resonate, MediaRadar, Statista and Census files, then
// approve the figures read from them. Only approved figures reach a plan, and the client sees them
// credited to the partner, so this review is the last check before a partner's name goes on a figure.
// Sales, planning and marketing all use it; the server records who approved what.

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** The brief's advertiser: the default "prepared for" on a new upload. */
  advertiserName: string;
  /** Opens straight onto this dataset. */
  initialDatasetId?: string | null;
  /** Called after any change, so pickers can reload. */
  onChanged: () => void;
}

const STATUS_STYLES: Record<FactStatus, string> = {
  pending: "bg-amber-50 text-amber-700 border-amber-200",
  approved: "bg-emerald-50 text-emerald-700 border-emerald-200",
  rejected: "bg-slate-100 text-slate-500 border-slate-200",
};

export function ResearchLibraryModal({ isOpen, onClose, advertiserName, initialDatasetId, onChanged }: Props) {
  const [providers, setProviders] = React.useState<PartnerProvider[]>(PARTNER_PROVIDERS);
  const [datasets, setDatasets] = React.useState<ResearchDatasetSummary[] | null>(null);
  const [filter, setFilter] = React.useState<LibraryFilter>(NO_FILTER);
  const [verticals, setVerticals] = React.useState<Vertical[]>(DEFAULT_VERTICALS);
  const [view, setView] = React.useState<"review" | "labels" | "coverage">("review");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const reload = React.useCallback(async () => {
    try {
      setDatasets(await api.listResearchDatasets());
    } catch (err: any) {
      setError(err?.message || "The library could not be loaded.");
      setDatasets([]);
    }
  }, []);

  React.useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSelectedId(initialDatasetId ?? null);
    setView("review");
    void reload();
    api.getResearchVerticals().then((r) => setVerticals(r.verticals)).catch(() => {});
    api.getPartnerProviders().then((r) => setProviders(r.providers)).catch(() => {});
  }, [isOpen, initialDatasetId, reload]);

  if (!isOpen) return null;

  const all = datasets || [];
  const visible = filterLibrary(all, filter, verticals);
  const options = filterOptions(all, filter, verticals);
  const knownTags = tagsInUse(all);
  const unlabeled = all.filter(needsLabels).length;
  const filtersOn = Object.entries(filter).some(([key, value]) => key !== "query" && value);
  const filterFields = [
    ["vertical", "All verticals"], ["tag", "All tags"], ["audience", "Anyone's"], ["provider", "All partners"], ["market", "All markets"], ["status", "Any status"],
  ] as const;

  // Portalled to the body: opened from the brief sidebar, it would otherwise sit in the sidebar's
  // stacking context, where no z-index lifts it above the app's sticky header.
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs font-sans" onClick={onClose}>
      <div className="w-full max-w-[1400px] h-[90vh] flex flex-col bg-white rounded-2xl shadow-2xl border border-slate-100 overflow-hidden text-left" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Partner research library</h2>
              <p className="text-xs text-slate-500">Upload partner data, approve the figures, and they back the plan with the partner's name on them.</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {all.length > 0 && (
              <button type="button" onClick={() => setView(view === "coverage" ? "review" : "coverage")} aria-pressed={view === "coverage"} className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border cursor-pointer ${view === "coverage" ? "bg-indigo-600 border-indigo-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>
                <Grid3x3 className="w-3.5 h-3.5" /> Coverage
              </button>
            )}
            <button type="button" onClick={onClose} className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer" aria-label="Close">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[380px_1fr]">
          <div className="border-r border-slate-100 flex flex-col min-h-0">
            <UploadCard
              providers={providers}
              advertiserName={advertiserName}
              onUploaded={(dataset) => {
                void reload();
                setView("review");
                setSelectedId(dataset.id);
                onChanged();
              }}
            />
            <div className="px-4 pt-3 pb-2 border-t border-slate-100">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={filter.query}
                  onChange={(e) => setFilter({ ...filter, query: e.target.value })}
                  placeholder="Search by title, partner, advertiser, tag…"
                  className="w-full text-xs pl-8 pr-3 py-2 border border-slate-200 rounded-lg focus:outline-hidden focus:border-indigo-500"
                />
              </div>
              {all.length > 0 && (
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {filterFields.map(([key, label]) => (
                    <select key={key} value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value } as LibraryFilter)} aria-label={`Filter: ${label}`} className={`min-w-0 text-[11px] px-1.5 py-1 border rounded-md bg-white cursor-pointer ${filter[key] ? "border-indigo-400 text-indigo-700 font-semibold" : "border-slate-200 text-slate-600"}`}>
                      <option value="">{label}</option>
                      {options[key].map((o) => <option key={o.value} value={o.value}>{key === "provider" ? providerById(o.value, providers).name : o.label} ({o.count})</option>)}
                    </select>
                  ))}
                </div>
              )}
              <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-400">{visible.length === all.length ? `${all.length} upload${all.length === 1 ? "" : "s"}` : `${visible.length} of ${all.length} uploads`}</span>
                {filtersOn && <button type="button" onClick={() => setFilter({ ...NO_FILTER, query: filter.query })} className="font-semibold text-slate-500 hover:text-slate-800 cursor-pointer">Clear filters</button>}
                {unlabeled > 0 && (
                  <button type="button" onClick={() => setView("labels")} className="inline-flex items-center gap-1 font-bold text-indigo-700 hover:text-indigo-900 cursor-pointer">
                    <Sparkles className="w-3 h-3" /> Suggest labels ({unlabeled})
                  </button>
                )}
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-2 pb-3">
              {datasets === null ? (
                <div className="p-4 flex items-center gap-2 text-xs text-slate-400"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading the library…</div>
              ) : visible.length === 0 ? (
                <p className="p-4 text-xs text-slate-500">{datasets.length === 0 ? "Nothing in the library yet. Upload a partner's export above." : "Nothing matches those filters."}</p>
              ) : (
                visible.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => { setSelectedId(d.id); setView("review"); }}
                    className={`w-full text-left rounded-xl px-3 py-2.5 mb-1 border transition-colors cursor-pointer ${selectedId === d.id && view === "review" ? "border-indigo-200 bg-indigo-50/60" : "border-transparent hover:bg-slate-50"}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <PartnerLogo provider={providerById(d.provider, providers)} size="sm" />
                      <span className="text-[10px] text-slate-400">{new Date(d.createdAt).toLocaleDateString()}</span>
                    </div>
                    <div className="mt-1 text-xs font-semibold text-slate-800 line-clamp-2">{d.title}</div>
                    <div className="mt-0.5 text-[10px] text-slate-500">
                      {d.advertiserName ? `For ${d.advertiserName}` : "General research"}
                      {d.markets.length ? ` · ${d.markets.slice(0, 3).join(", ")}${d.markets.length > 3 ? "…" : ""}` : ""}
                    </div>
                    <LabelSummary dataset={d} verticals={verticals} />
                    <div className="mt-1 empty:hidden"><FreshnessBadge dataset={d} /></div>
                    <FactCounts counts={d.factCounts} failed={d.extraction.status === "failed"} />
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="min-h-0 overflow-y-auto">
            {error && <div className="m-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</div>}
            {view === "coverage" ? (
              <CoveragePanel
                datasets={all}
                verticals={verticals}
                onOpen={(id, vertical) => {
                  setFilter({ ...NO_FILTER, vertical });
                  setSelectedId(id);
                  setView("review");
                }}
                onClose={() => setView("review")}
              />
            ) : view === "labels" ? (
              <SuggestLabelsPanel
                datasets={all}
                verticals={verticals}
                knownTags={knownTags}
                onSaved={() => {
                  void reload();
                  onChanged();
                }}
                onClose={() => setView("review")}
              />
            ) : selectedId ? (
              <DatasetReview
                key={selectedId}
                id={selectedId}
                providers={providers}
                verticals={verticals}
                knownTags={knownTags}
                onSaved={() => {
                  void reload();
                  onChanged();
                }}
                onRemoved={() => {
                  setSelectedId(null);
                  void reload();
                  onChanged();
                }}
              />
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center p-10 text-slate-500">
                <Database className="w-10 h-10 text-slate-300 mb-3" />
                <p className="text-sm font-semibold text-slate-700">Pick an upload to review its figures</p>
                <p className="mt-1 text-xs max-w-md">Each figure is read from the partner's file as it was reported. Approve the ones that are right; only approved figures are used in plans, credited to the partner.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function FactCounts({ counts, failed }: { counts: Record<FactStatus, number>; failed?: boolean }) {
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
      {failed && <span className="px-1.5 py-0.5 rounded border bg-rose-50 text-rose-700 border-rose-200">Could not be read</span>}
      {counts.approved > 0 && <span className={`px-1.5 py-0.5 rounded border ${STATUS_STYLES.approved}`}>{counts.approved} approved</span>}
      {counts.pending > 0 && <span className={`px-1.5 py-0.5 rounded border ${STATUS_STYLES.pending}`}>{counts.pending} to review</span>}
      {counts.rejected > 0 && <span className={`px-1.5 py-0.5 rounded border ${STATUS_STYLES.rejected}`}>{counts.rejected} rejected</span>}
    </div>
  );
}

function UploadCard({ providers, advertiserName, onUploaded }: { providers: PartnerProvider[]; advertiserName: string; onUploaded: (d: ResearchDataset) => void }) {
  const [files, setFiles] = React.useState<File[]>([]);
  const [provider, setProvider] = React.useState("auto");
  const [preparedFor, setPreparedFor] = React.useState(advertiserName);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [dragging, setDragging] = React.useState(false);
  const input = React.useRef<HTMLInputElement>(null);

  const add = (list: FileList | null) => {
    if (!list) return;
    const picked = Array.from(list);
    const unsupported = picked.filter((f) => !isResearchFileType(f.name));
    const next = [...files, ...picked.filter((f) => isResearchFileType(f.name) && !files.some((g) => g.name === f.name && g.size === f.size))].slice(0, MAX_RESEARCH_FILES);
    setFiles(next);
    setMessage(unsupported.length ? { tone: "error", text: `Not a supported type: ${unsupported.map((f) => f.name).join(", ")}` } : null);
  };

  const upload = async () => {
    if (files.length === 0 || busy) return;
    setBusy(true);
    setMessage({ tone: "info", text: "Storing the files…" });
    try {
      const { dataset, duplicates } = await api.uploadResearch(files, { provider, advertiserName: preparedFor.trim() }, (event) => {
        if (event?.status === "highlights") setMessage({ tone: "info", text: `Read ${event.figures} figures. Finding the highlights…` });
        if (event?.status === "reading") setMessage({ tone: "info", text: `Reading ${event.files} file${event.files === 1 ? "" : "s"}: charts, tables and write-ups. This takes a minute or two…` });
      });
      setFiles([]);
      setMessage(
        dataset.extraction.status === "failed"
          ? { tone: "error", text: `The files are saved, but could not be read (${dataset.extraction.error || "unknown error"}).` }
          : { tone: "info", text: `Read ${dataset.facts.length} figure${dataset.facts.length === 1 ? "" : "s"}. Review them on the right.${duplicates.length ? ` Skipped: ${duplicates.join("; ")}.` : ""}` },
      );
      onUploaded(dataset);
    } catch (err: any) {
      setMessage({ tone: "error", text: err?.message || "The upload failed." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-4 space-y-2.5">
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); add(e.dataTransfer.files); }}
        onClick={() => input.current?.click()}
        className={`rounded-xl border-2 border-dashed px-3 py-4 text-center cursor-pointer transition-colors ${dragging ? "border-indigo-400 bg-indigo-50" : "border-slate-200 hover:border-indigo-300 hover:bg-slate-50"}`}
      >
        <Upload className="w-5 h-5 mx-auto text-indigo-500" />
        <p className="mt-1 text-xs font-semibold text-slate-700">Drop partner files here, or click to choose</p>
        <p className="text-[10px] text-slate-400">PDF, Word, Excel, CSV or a chart image · up to {MAX_RESEARCH_FILES} files read together</p>
        <input ref={input} type="file" multiple accept={RESEARCH_ACCEPT} className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      </div>
      {files.length > 0 && (
        <ul className="space-y-1">
          {files.map((f) => (
            <li key={`${f.name}-${f.size}`} className="flex items-center justify-between gap-2 text-[11px] text-slate-700 bg-slate-50 rounded-md px-2 py-1">
              <span className="flex items-center gap-1.5 min-w-0"><FileText className="w-3 h-3 text-slate-400 shrink-0" /><span className="truncate">{f.name}</span></span>
              <button type="button" onClick={() => setFiles(files.filter((g) => g !== f))} className="text-slate-400 hover:text-rose-600 cursor-pointer" aria-label={`Remove ${f.name}`}><X className="w-3 h-3" /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
          Partner
          <select value={provider} onChange={(e) => setProvider(e.target.value)} className="mt-1 w-full text-xs normal-case tracking-normal font-normal px-2 py-1.5 border border-slate-200 rounded-lg bg-white">
            <option value="auto">Detect from files</option>
            {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
          Prepared for
          <input value={preparedFor} onChange={(e) => setPreparedFor(e.target.value)} placeholder="Advertiser (optional)" className="mt-1 w-full text-xs normal-case tracking-normal font-normal px-2 py-1.5 border border-slate-200 rounded-lg" />
        </label>
      </div>
      <button
        type="button"
        onClick={upload}
        disabled={files.length === 0 || busy}
        className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 rounded-lg px-3 py-2 cursor-pointer disabled:cursor-not-allowed"
      >
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
        {busy ? "Reading…" : `Upload and read ${files.length || ""} file${files.length === 1 ? "" : "s"}`.replace("  ", " ")}
      </button>
      {message && <p className={`text-[11px] leading-snug ${message.tone === "error" ? "text-rose-600" : "text-slate-500"}`}>{message.text}</p>}
    </div>
  );
}

type Filter = "all" | "marked" | FactStatus;

/**
 * A month field that can be typed into. Half-typed, it reports "" or the year 0202, and writing the
 * stored value back at that moment would undo the typing, so it is only synced while not in use.
 */
function MonthInput({ value, onChange, className }: { value: string; onChange: (month: string) => void; className: string }) {
  const input = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (input.current && input.current !== document.activeElement) input.current.value = value;
  }, [value]);
  return (
    <input
      ref={input}
      type="month"
      defaultValue={value}
      onChange={(e) => { if (isPeriodEnd(e.target.value)) onChange(e.target.value); }}
      onBlur={(e) => { if (!e.target.value) onChange(""); e.target.value = isPeriodEnd(e.target.value) ? e.target.value : value; }}
      className={className}
    />
  );
}

function DatasetReview({ id, providers, verticals, knownTags, onSaved, onRemoved }: { id: string; providers: PartnerProvider[]; verticals: Vertical[]; knownTags: string[]; onSaved: () => void; onRemoved: () => void }) {
  const [saved, setSaved] = React.useState<ResearchDataset | null>(null);
  const [draft, setDraft] = React.useState<ResearchDataset | null>(null);
  const [filter, setFilter] = React.useState<Filter>("all");
  const [editing, setEditing] = React.useState<string | null>(null);
  /** The figure whose source is open. */
  const [selected, setSelected] = React.useState<string | null>(null);
  /** Figures whose number is not in their spreadsheet. Null until checked. */
  const [notInSource, setNotInSource] = React.useState<Set<string> | null>(null);
  const [checkProblem, setCheckProblem] = React.useState<string | null>(null);
  const [rereading, setRereading] = React.useState(false);
  const [finding, setFinding] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      const d = await api.getResearchDataset(id);
      setSaved(d);
      setDraft(d);
      setError(null);
    } catch (err: any) {
      setError(err?.message || "This research could not be loaded.");
    }
  }, [id]);

  React.useEffect(() => { void load(); }, [load]);

  const savedRevision = saved?.revision;
  React.useEffect(() => {
    if (savedRevision === undefined) return;
    let cancelled = false;
    api.checkResearchFigures(id)
      .then((r) => {
        if (cancelled) return;
        setNotInSource(new Set(r.notInSource));
        setCheckProblem(r.unreadable.length > 0 ? `The figures could not be checked against ${r.unreadable.join(", ")}.` : null);
      })
      .catch(() => { if (!cancelled) { setNotInSource(new Set()); setCheckProblem("The figures could not be checked against their spreadsheets."); } });
    return () => { cancelled = true; };
  }, [id, savedRevision]);

  // Doubtful figures first. Ordered by the saved review, so a figure does not jump as it is decided;
  // the upload's period and markets are the draft's, since filling one in can settle every figure.
  const [draftPeriod, draftMarkets] = [draft?.period, draft?.markets];
  const rank = React.useMemo(() => {
    const marked = saved ? figureWarnings({ ...saved, period: draftPeriod ?? "", markets: draftMarkets ?? [] }, notInSource ?? undefined) : new Map();
    return new Map((saved?.facts ?? []).map((f, i) => [f.id, marked.has(f.id) ? i - 1e6 : i]));
  }, [saved, notInSource, draftPeriod, draftMarkets]);

  const onKey = React.useRef<(e: KeyboardEvent) => void>(() => {});
  React.useEffect(() => {
    const listen = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  if (error && !draft) return <div className="m-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</div>;
  if (!draft || !saved) return <div className="p-6 flex items-center gap-2 text-xs text-slate-400"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading…</div>;

  const labelIssue = labelProblem(draft);
  const readEnd = parsePeriodEnd(draft.period);
  // Complete labels nobody has confirmed are worth a save on their own: it confirms them.
  const edited = JSON.stringify(draft) !== JSON.stringify(saved);
  const dirty = edited || (needsLabels(saved) && !labelIssue);
  const set = (patch: Partial<ResearchDataset>) => setDraft({ ...draft, ...patch });
  const setFact = (factId: string, patch: Partial<ResearchFact>) => setDraft({ ...draft, facts: draft.facts.map((f) => (f.id === factId ? { ...f, ...patch } : f)) });
  // A corrected figure is the reviewer's own; it is checked again once saved.
  const unchanged = new Set(saved.facts.filter((f) => draft.facts.some((d) => d.id === f.id && d.figure === f.figure)).map((f) => f.id));
  const warnings = figureWarnings(draft, new Set([...(notInSource ?? [])].filter((x) => unchanged.has(x))));
  const counts = { all: draft.facts.length, marked: warnings.size, pending: 0, approved: 0, rejected: 0 } as Record<Filter, number>;
  for (const f of draft.facts) counts[f.status]++;
  const shown = draft.facts
    .filter((f) => filter === "all" || (filter === "marked" ? warnings.has(f.id) : f.status === filter))
    .sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
  const clear = counts.pending - warnings.size;
  const selectedFact = draft.facts.find((f) => f.id === selected);
  const highlights = viewHighlights(draft);
  // Only what leads a highlight is starred: a bar in someone else's comparison is not its own.
  const starred = new Map(highlights.map((h) => [h.lead.id, h.id]));
  const toggleStar = (fact: ResearchFact) => {
    const id = starred.get(fact.id);
    const all = draft.highlights ?? [];
    set({ highlights: id ? all.filter((h) => h.id !== id) : [...all, starredHighlight(fact, crypto.randomUUID())] });
  };

  const select = (factId: string | null) => {
    // The first one opened goes to the top, where its source has the whole height beside it.
    const block = selected ? "nearest" : "start";
    setSelected(factId);
    if (factId) requestAnimationFrame(() => document.getElementById(`figure-${factId}`)?.scrollIntoView({ block }));
  };
  const decide = (fact: ResearchFact, status: FactStatus) => {
    setFact(fact.id, { status });
    // Reviewing with the source open moves straight on to the next figure.
    if (selected === fact.id && status !== "pending") {
      const next = shown[shown.findIndex((f) => f.id === fact.id) + 1];
      if (next) select(next.id);
    }
  };

  onKey.current = (e) => {
    const target = e.target as HTMLElement;
    if (!selectedFact || editing || busy || e.metaKey || e.ctrlKey || e.altKey || target.closest?.("input, textarea, select, [contenteditable], [data-source-panel]")) return;
    const index = shown.findIndex((f) => f.id === selected);
    const key = e.key.toLowerCase();
    if (key === "arrowdown" || key === "arrowup") {
      const next = shown[index + (key === "arrowdown" ? 1 : -1)];
      if (next) select(next.id);
    } else if (key === "a") decide(selectedFact, "approved");
    else if (key === "r") decide(selectedFact, "rejected");
    else if (key === "e") setEditing(selectedFact.id);
    else return;
    e.preventDefault();
  };

  const findHighlights = async () => {
    setFinding(true);
    setError(null);
    try {
      const before = draft;
      const next = await api.findResearchHighlights(before.id);
      setSaved(next);
      // This takes up to a minute, so whatever was changed meanwhile is kept.
      setDraft((now) => ({ ...next, ...(now ? Object.fromEntries(Object.entries(now).filter(([key, value]) => key !== "highlights" && value !== before[key as keyof ResearchDataset])) : {}) }));
    } catch (err: any) {
      setError(err?.message || "The highlights could not be found. Try again in a minute.");
    } finally {
      setFinding(false);
    }
  };

  const reread = async () => {
    setRereading(true);
    setNotice(null);
    setError(null);
    try {
      const r = await api.rereadResearch(draft.id);
      setSaved(r.dataset);
      setDraft(r.dataset);
      setNotice(`${r.added > 0 ? `${r.added} new figure${r.added === 1 ? "" : "s"} to review.` : "No new figures were found."}${r.overLimit > 0 ? ` ${r.overLimit} more did not fit: an upload holds ${MAX_FACTS_PER_DATASET}.` : ""}`);
      if (r.added > 0) setFilter("pending");
      onSaved();
    } catch (err: any) {
      setError(err?.message || "The files could not be read again.");
    } finally {
      setRereading(false);
    }
  };
  const rereadButton = (
    <button type="button" onClick={reread} disabled={rereading || finding || busy || edited || draft.facts.length >= MAX_FACTS_PER_DATASET} title={edited ? "Save your review first." : draft.facts.length >= MAX_FACTS_PER_DATASET ? `This upload already holds the most figures it can (${MAX_FACTS_PER_DATASET}).` : "Looks for figures the first reading missed. Nothing you reviewed changes."} className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-indigo-700 border border-slate-200 bg-white rounded-md px-2 py-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
      <RefreshCw className={`w-3 h-3 ${rereading ? "animate-spin" : ""}`} /> {rereading ? "Reading…" : "Read again"}
    </button>
  );

  const save = async () => {
    setBusy(true);
    try {
      const next = await api.updateResearchDataset(draft.id, saved.revision, {
        title: draft.title, provider: draft.provider, providerLabel: draft.providerLabel, advertiserName: draft.advertiserName,
        category: draft.category, markets: draft.markets, period: draft.period, periodEnd: draft.periodEnd ?? "", description: draft.description, notes: draft.notes, facts: draft.facts, ...(draft.highlights ? { highlights: draft.highlights } : {}),
        audience: draft.audience, verticals: draft.verticals ?? [], tags: draft.tags ?? [], confirmLabels: !labelIssue,
      });
      setSaved(next);
      setDraft(next);
      setEditing(null);
      setError(null);
      onSaved();
    } catch (err: any) {
      setError(err?.status === 409 ? "Someone else changed this research while you were reviewing. Reload it to see their changes (yours will be lost)." : err?.message || "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Remove "${draft.title}" from the library? Plans already built with it keep their figures.`)) return;
    setBusy(true);
    try {
      await api.archiveResearchDataset(draft.id);
      onRemoved();
    } catch (err: any) {
      setError(err?.message || "Could not remove it.");
      setBusy(false);
    }
  };

  const field = "mt-1 w-full text-xs px-2 py-1.5 border border-slate-200 rounded-lg focus:outline-hidden focus:border-indigo-500";
  const labelCls = "text-[10px] font-semibold text-slate-500 uppercase tracking-wider";

  return (
    <div className="flex flex-col min-h-full">
      <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-slate-100 px-5 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <PartnerLogo provider={providerById(draft.provider, providers)} />
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 truncate">{draft.title}</div>
            <div className="text-[11px] text-slate-500">Uploaded by {draft.createdBy} · {new Date(draft.createdAt).toLocaleDateString()}{draft.updatedBy !== draft.createdBy ? ` · last reviewed by ${draft.updatedBy}` : ""}</div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button type="button" onClick={remove} disabled={busy} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-rose-600 px-2 py-1.5 rounded-lg cursor-pointer"><Trash2 className="w-3.5 h-3.5" /> Remove</button>
          {dirty && <button type="button" onClick={() => setDraft(saved)} disabled={busy} className="text-xs font-semibold text-slate-600 hover:bg-slate-100 px-3 py-1.5 rounded-lg cursor-pointer">Discard</button>}
          <button type="button" onClick={save} disabled={!dirty || busy || finding} className="inline-flex items-center gap-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 px-3 py-1.5 rounded-lg cursor-pointer disabled:cursor-not-allowed">
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save review
          </button>
        </div>
      </div>

      {error && (
        <div className="mx-5 mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={load} className="font-bold underline cursor-pointer">Reload</button>
        </div>
      )}
      {draft.extraction.status === "failed" && (
        <div className="mx-5 mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 flex items-start gap-2">
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span className="flex-1">The files are saved but could not be read ({draft.extraction.error || "unknown error"}). Read them again, or upload the original export instead of a scan.</span>
          {rereadButton}
        </div>
      )}
      {(rereading || notice) && (
        <div className="mx-5 mt-3 rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-2 text-xs text-indigo-800">
          {rereading ? "Reading the files again. This takes a few minutes, and it carries on if you close this." : notice}
        </div>
      )}

      <KeyHighlights
        key={draft.id}
        dataset={draft}
        onChange={(next) => set({ highlights: next })}
        onOpenFigure={(factId) => { setFilter("all"); select(factId); }}
        selectedFactId={selected}
        onFind={findHighlights}
        finding={finding}
        findBlocked={edited ? "Save your review first." : rereading || busy ? "Wait for the current step to finish." : undefined}
      />

      <div className={`px-5 py-4 border-b ${needsLabels(saved) ? "bg-amber-50/40 border-amber-100" : "border-slate-100"}`}>
        {needsLabels(saved) && (
          <p className="mb-2.5 text-[11px] text-amber-800">
            {labelIssue ? `These labels aren't finished: ${labelIssue} Until then this is never suggested for another brief.` : "Check these labels. Saving confirms them."}
          </p>
        )}
        <DatasetLabelFields value={draft} advertiserName={draft.advertiserName} onChange={(labels) => set({ audience: labels.audience, verticals: labels.verticals, tags: labels.tags })} verticals={verticals} knownTags={knownTags} />
      </div>

      <div className="px-5 py-4 grid grid-cols-1 md:grid-cols-3 gap-3 border-b border-slate-100">
        <label className={labelCls}>Partner
          <select value={draft.provider} onChange={(e) => set({ provider: e.target.value as ResearchDataset["provider"] })} className={`${field} bg-white normal-case tracking-normal font-normal`}>
            {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className={labelCls}>Credit on the plan
          <input value={draft.providerLabel} onChange={(e) => set({ providerLabel: e.target.value })} placeholder={providerById(draft.provider, providers).name} className={`${field} normal-case tracking-normal font-normal`} />
        </label>
        <label className={labelCls}>Prepared for
          <input value={draft.advertiserName} onChange={(e) => set({ advertiserName: e.target.value })} placeholder="General research" className={`${field} normal-case tracking-normal font-normal`} />
        </label>
        <label className={labelCls}>Internal title
          <input value={draft.title} onChange={(e) => set({ title: e.target.value })} className={`${field} normal-case tracking-normal font-normal`} />
        </label>
        <label className={labelCls}>Topic
          <input value={draft.category} onChange={(e) => set({ category: e.target.value })} placeholder="e.g. Home internet / fiber" className={`${field} normal-case tracking-normal font-normal`} />
        </label>
        <label className={labelCls}>Markets
          <input value={draft.markets.join(", ")} onChange={(e) => set({ markets: e.target.value.split(",").map((m) => m.trim()).filter(Boolean) })} className={`${field} normal-case tracking-normal font-normal`} />
        </label>
        <label className={labelCls}>Period
          <input value={draft.period} onChange={(e) => set({ period: e.target.value })} className={`${field} normal-case tracking-normal font-normal`} />
        </label>
        <div>
          <label className={`${labelCls} block`}>Data ends
            <MonthInput value={draft.periodEnd ?? readEnd ?? ""} onChange={(month) => set({ periodEnd: month && month !== readEnd ? month : undefined })} className={`${field} normal-case tracking-normal font-normal`} />
          </label>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
            <FreshnessBadge dataset={draft} />
            {draft.periodEnd && draft.periodEnd !== readEnd
              ? <button type="button" onClick={() => set({ periodEnd: undefined })} className="font-semibold text-indigo-700 hover:underline cursor-pointer">{readEnd ? `Use ${monthLabel(readEnd)} from the period` : "Clear"}</button>
              : readEnd ? "Read from the period" : null}
          </div>
        </div>
        <label className={`${labelCls} md:col-span-3`}>What it measures (shown to clients, never names whom it was prepared for)
          <input value={draft.description} onChange={(e) => set({ description: e.target.value })} className={`${field} normal-case tracking-normal font-normal`} />
        </label>
        <label className={`${labelCls} md:col-span-3`}>Reviewer notes (internal only)
          <textarea value={draft.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} rows={2} placeholder="Caveats about the data: pages that could not be read, totals that disagree…" className={`${field} normal-case tracking-normal font-normal bg-amber-50/40`} />
        </label>
        <div className="md:col-span-3 flex flex-wrap items-center gap-1.5">
          {draft.files.map((f) => (
            <button key={f.id} type="button" onClick={() => api.openResearchFile(draft.id, f.id).catch((err) => setError(err?.message))} className="inline-flex items-center gap-1 text-[11px] text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-100 rounded-md px-2 py-1 cursor-pointer">
              <FileText className="w-3 h-3" /> {f.fileName}{f.role === "summary" ? " (write-up)" : ""}
            </button>
          ))}
          {draft.extraction.status !== "failed" && rereadButton}
        </div>
      </div>

      <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          {(["all", "marked", "pending", "approved", "rejected"] as Filter[]).filter((f) => f !== "marked" || counts.marked > 0 || filter === "marked").map((f) => (
            <button key={f} type="button" onClick={() => setFilter(f)} className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg cursor-pointer ${filter === f ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
              {f === "all" ? "All" : f === "marked" ? "Look closely" : f === "pending" ? "To review" : f[0].toUpperCase() + f.slice(1)} ({counts[f]})
            </button>
          ))}
        </div>
        {counts.pending > 0 && (
          <button
            type="button"
            onClick={() => setDraft({ ...draft, facts: approveClear(draft.facts, warnings) })}
            disabled={notInSource === null || clear === 0}
            title={notInSource === null ? "Checking the figures against their spreadsheets…" : clear === 0 ? "Every figure left to review needs a closer look." : undefined}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {notInSource === null ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
            {clear > 0 ? `Approve all ${clear} clear figure${clear === 1 ? "" : "s"}` : "No clear figures to approve"}
          </button>
        )}
        <p className="w-full text-[11px] text-slate-400">
          {checkProblem && counts.pending > 0 && <span className="text-amber-700">{checkProblem} </span>}
          {selectedFact ? <>Keys: <b>A</b> approve · <b>R</b> reject · <b>E</b> edit · <b>↑ ↓</b> move</> : "Click a figure to see it in the partner's file."}
        </p>
      </div>

      <div className={`px-5 pb-6 ${selectedFact ? "grid grid-cols-1 lg:grid-cols-2 gap-3 items-start" : ""}`}>
      {selectedFact && (
        <div className="h-[50vh] lg:h-[calc(90vh-150px)] lg:sticky lg:top-[68px] lg:order-2">
          <FigureSourcePanel dataset={saved} fact={selectedFact} onClose={() => setSelected(null)} />
        </div>
      )}
      <ul className="space-y-2 min-w-0">
        {shown.length === 0 && <li className="text-xs text-slate-500 py-6 text-center">No figures here.</li>}
        {shown.map((fact) => (
          <li
            key={fact.id}
            id={`figure-${fact.id}`}
            onClick={(e) => { if (!(e.target as HTMLElement).closest("button, input, textarea, select")) select(fact.id); }}
            className={`scroll-mt-20 scroll-mb-4 rounded-xl border px-3 py-2.5 cursor-pointer ${fact.status === "rejected" ? "bg-slate-50/60 opacity-70" : "bg-white"} ${selected === fact.id ? "border-indigo-400 ring-1 ring-indigo-400" : fact.status === "rejected" ? "border-slate-100" : "border-slate-200 hover:border-slate-300"}`}
          >
            {editing === fact.id ? (
              <div className="space-y-2">
                <textarea value={fact.statement} onChange={(e) => setFact(fact.id, { statement: e.target.value })} rows={2} className={field} />
                <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                  <input value={fact.figure} onChange={(e) => setFact(fact.id, { figure: e.target.value })} placeholder="Figure" className={field} />
                  <select value={fact.measure} onChange={(e) => setFact(fact.id, { measure: e.target.value as ResearchFact["measure"] })} className={`${field} bg-white`}>
                    {FACT_MEASURES.map((m) => <option key={m} value={m}>{FACT_MEASURE_LABELS[m]}</option>)}
                  </select>
                  <input value={fact.population} onChange={(e) => setFact(fact.id, { population: e.target.value })} placeholder="Population" className={field} />
                  <input value={fact.geography} onChange={(e) => setFact(fact.id, { geography: e.target.value })} placeholder="Geography" className={field} />
                  <input value={fact.period} onChange={(e) => setFact(fact.id, { period: e.target.value })} placeholder="Period" className={field} />
                </div>
                <button type="button" onClick={() => setEditing(null)} className="text-[11px] font-bold text-indigo-700 cursor-pointer">Done editing</button>
              </div>
            ) : (
              <div className={selectedFact ? "space-y-2" : "flex items-start justify-between gap-3"}>
                <div className="min-w-0">
                  <p className="text-xs text-slate-800 leading-snug">{fact.statement}</p>
                  {warnings.has(fact.id) && (
                    <p className="mt-1 flex items-start gap-1 text-[11px] text-amber-800">
                      <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />
                      <span><b>Look closely.</b> {warnings.get(fact.id)!.join(". ")}.</span>
                    </p>
                  )}
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                    {fact.figure && <span className="font-mono font-bold text-slate-700">{fact.figure}</span>}
                    <span className="px-1.5 py-0.5 rounded bg-slate-100">{FACT_MEASURE_LABELS[fact.measure]}</span>
                    {fact.population && <span>· {fact.population}</span>}
                    {fact.geography && <span>· {fact.geography}</span>}
                    {fact.period && <span>· {fact.period}</span>}
                    {fact.location && <span className="text-slate-400">· {fact.fileName} {fact.location}</span>}
                    {fact.fromSummary && <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-100" title="Read from a written summary of the data, not the partner's export. Check it against the source if you can.">From a write-up</span>}
                    {fact.edited && <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">Edited</span>}
                    {fact.reviewedBy && <span className="text-slate-400">· {fact.status} by {fact.reviewedBy}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {fact.status !== "rejected" && fact.figure && (
                    <button
                      type="button"
                      onClick={() => toggleStar(fact)}
                      disabled={!starred.has(fact.id) && highlights.length >= MAX_HIGHLIGHTS}
                      aria-pressed={starred.has(fact.id)}
                      aria-label={starred.has(fact.id) ? "Remove from key highlights" : "Add to key highlights"}
                      title={starred.has(fact.id) ? "Remove from key highlights" : highlights.length >= MAX_HIGHLIGHTS ? `There are already ${MAX_HIGHLIGHTS} key highlights. Remove one first.` : "Add to key highlights"}
                      className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${starred.has(fact.id) ? "text-amber-500 hover:bg-amber-50" : "text-slate-400 hover:text-amber-500 hover:bg-amber-50"}`}
                    ><Star className="w-3.5 h-3.5" fill={starred.has(fact.id) ? "currentColor" : "none"} /></button>
                  )}
                  <button type="button" onClick={() => setEditing(fact.id)} className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 cursor-pointer" aria-label="Edit figure"><Pencil className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => decide(fact, fact.status === "approved" ? "pending" : "approved")} className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg border cursor-pointer ${fact.status === "approved" ? STATUS_STYLES.approved : "border-slate-200 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700"}`}>
                    <CheckCircle2 className="w-3.5 h-3.5" /> {fact.status === "approved" ? "Approved" : "Approve"}
                  </button>
                  <button type="button" onClick={() => decide(fact, fact.status === "rejected" ? "pending" : "rejected")} className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg border cursor-pointer ${fact.status === "rejected" ? STATUS_STYLES.rejected : "border-slate-200 text-slate-600 hover:bg-rose-50 hover:text-rose-700"}`}>
                    <XCircle className="w-3.5 h-3.5" /> {fact.status === "rejected" ? "Rejected" : "Reject"}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      </div>
    </div>
  );
}
