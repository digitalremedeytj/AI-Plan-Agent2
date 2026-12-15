import React from "react";
import { ArrowRightLeft, ChevronDown, Database, Download, MapPin, Pin, RefreshCw, ShieldCheck } from "lucide-react";
import { figureCounts, type FigureUse } from "../research/citedFigures";
import { clientPeriod, type PartnerEvidence, type PartnerProvider } from "../research/partnerData";
import { DATA_PARTNERS_SECTION } from "../research/partnerSections";
import { PartnerLogo } from "./PartnerLogo";
import { SectionVisibilityButton } from "./SectionVisibilityButton";

// The client-facing proof that the plan rests on named data partners, not on AI alone: their logos,
// how many checked figures the plan uses, and what each dataset measured. Everything shown comes from
// the plan's partnerEvidence, which never names the client a dataset was first prepared for.

interface Props {
  evidence: PartnerEvidence;
  /** Which figures the plan cites; null on plans that keep no record of them. */
  use: FigureUse | null;
  /** The partners as an admin has them now, so a logo uploaded after the plan was made still shows. */
  liveProviders?: PartnerProvider[];
  isShareView: boolean;
  isHidden: boolean;
  onToggleHidden: (sectionKey: string, inactive: boolean) => void;
  /** Planners only: add or change the plan's partner research. */
  onUpdate?: () => void;
  /** Opens the slide export; offered on share links too, like the persona slides. */
  onExport?: () => void;
}

export { DATA_PARTNERS_SECTION };

export function DataPartnersPanel({ evidence, use, liveProviders, isShareView, isHidden, onToggleHidden, onUpdate, onExport }: Props) {
  const providers = evidence.providers.map((p) => {
    const live = liveProviders?.find((l) => l.id === p.id);
    return { ...p, logoUrl: live?.logoUrl || p.logoUrl };
  });
  const providerFor = (id: string) => providers.find((p) => p.id === id) ?? providers[0];
  const credits = [...new Set(evidence.datasets.map((d) => d.providerLabel))];

  const counts = figureCounts(evidence, use);

  return (
    <div
      data-plan-section={DATA_PARTNERS_SECTION}
      className={`group relative rounded-2xl border overflow-hidden transition-all ${
        isHidden ? "border-dashed border-slate-300 bg-slate-100/70 opacity-40 hover:opacity-70" : "border-indigo-100 bg-white shadow-xs"
      }`}
    >
      <div className="bg-gradient-to-r from-indigo-50 via-white to-emerald-50/60 px-5 md:px-6 pt-5 pb-4 border-b border-indigo-100/60">
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2 text-indigo-600 text-xs font-bold uppercase tracking-wider">
            <ShieldCheck className="w-4 h-4" />
            <span>Data Partners</span>
          </div>
          <div className="flex items-center gap-1">
            {onExport && (
              <button type="button" onClick={onExport} className="p-1.5 text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200/90 rounded-lg inline-flex items-center justify-center cursor-pointer" title="Export presentation slides" aria-label="Export Data Partners slides">
                <Download className="w-4 h-4" />
              </button>
            )}
          {!isShareView && (
            <div className="flex items-center gap-1">
              {onUpdate && (
                <button type="button" onClick={onUpdate} className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 px-2 py-1 rounded-lg cursor-pointer">
                  <RefreshCw className="w-3 h-3" /> Update research
                </button>
              )}
              <SectionVisibilityButton sectionKey={DATA_PARTNERS_SECTION} isInactive={isHidden} onToggle={onToggleHidden} />
            </div>
          )}
          </div>
        </div>
        <h3 className="text-lg font-display font-bold text-slate-900 leading-snug">Built on licensed research from our data partners</h3>
        <p className="mt-1 text-sm text-slate-600 leading-relaxed">
          The audience, market and competitive figures in this plan are taken from {credits.length === 1 ? credits[0] : `${credits.slice(0, -1).join(", ")} and ${credits[credits.length - 1]}`}.
          Each was checked against the partner's data by our team before it was used.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {providers.map((p) => <PartnerLogo key={p.id} provider={p} size="lg" framed />)}
        </div>
      </div>

      <div className={`grid ${counts.total || !isShareView ? "grid-cols-3" : "grid-cols-2"} divide-x divide-slate-100 border-b border-slate-100 text-center`}>
        {/* A client is not shown "0 cited"; a planner needs to know. */}
        {(counts.total > 0 || !isShareView) && <Stat value={counts.total} label={counts.label} />}
        <Stat value={evidence.datasets.length} label={`partner dataset${evidence.datasets.length === 1 ? "" : "s"}`} />
        <Stat value={providers.length} label={`data partner${providers.length === 1 ? "" : "s"}`} />
      </div>

      <ul className="px-5 md:px-6 py-4 space-y-3">
        {evidence.datasets.map((d) => {
          const provider = providerFor(d.provider);
          return (
            <li key={d.id} className="flex items-center gap-4">
              {/* A fixed tile, so every description starts at the same point whatever the logo's shape. */}
              {provider && <PartnerLogo provider={provider} size="sm" label={d.providerLabel} framed />}
              <div className="min-w-0">
                <p className="text-xs text-slate-700 leading-snug">{d.description}</p>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500">
                  <span className="font-semibold text-slate-600">{d.providerLabel}</span>
                  {clientPeriod(d.period) && <span>· {clientPeriod(d.period)}</span>}
                  {d.markets.length > 0 && (
                    <span className="inline-flex items-center gap-0.5"><MapPin className="w-2.5 h-2.5" />{d.markets.slice(0, 5).join(", ")}{d.markets.length > 5 ? ` +${d.markets.length - 5} more` : ""}</span>
                  )}
                  {counts.forDataset(d) && <span className="inline-flex items-center gap-0.5"><Database className="w-2.5 h-2.5" />{counts.forDataset(d)}</span>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {use && <PlanFigures use={use} isShareView={isShareView} pinned={evidence.pinned ?? []} />}

      {/* A budget move the data made is the one place partner data changed the plan, not just
          supported it, so the client sees what moved and the figure that moved it. */}
      {evidence.allocationChanges && evidence.allocationChanges.length > 0 && (
        <div className="mx-5 md:mx-6 mb-5 rounded-xl border border-emerald-100 bg-emerald-50/50 px-4 py-3">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700 mb-1.5">
            <ArrowRightLeft className="w-3.5 h-3.5" /> What the partner data changed
          </div>
          <ul className="space-y-2">
            {evidence.allocationChanges.map((c) => (
              <li key={`${c.appliedAt}-${c.title}`}>
                <p className="text-xs font-semibold text-slate-800">{c.title}</p>
                <p className="text-xs text-slate-600 leading-snug">{c.reason}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Scrolls to where a figure is cited. The section may be folded, so it is outlined for a moment. */
function goTo(section: string) {
  const el = document.querySelector<HTMLElement>(`[data-plan-section="${section}"]`);
  if (!el) return;
  el.style.scrollMarginTop = "96px"; // clear of the page's fixed header
  el.scrollIntoView({ behavior: "smooth", block: "start" });
  el.animate([{ outline: "3px solid #6366f1", outlineOffset: "4px" }, { outline: "3px solid transparent", outlineOffset: "4px" }], { duration: 2200 });
}

/**
 * The figures themselves. Clients see only those the plan cites; planners also see what it was given
 * and did not use, so they can add one or pin it.
 */
function PlanFigures({ use, isShareView, pinned }: { use: FigureUse; isShareView: boolean; pinned: string[] }) {
  const [open, setOpen] = React.useState(false);
  const [showUnused, setShowUnused] = React.useState(false);
  if (use.cited.length === 0 && (isShareView || use.uncited.length === 0)) return null;
  const source = (f: FigureUse["uncited"][number]) => [f.credit, f.period].filter(Boolean).join(", ");
  const toggle = "flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:text-indigo-900 cursor-pointer";
  return (
    <div className="px-5 md:px-6 pb-4 space-y-2">
      {!isShareView && use.missedPins.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <div className="flex items-center gap-1 font-semibold"><Pin className="w-3 h-3" /> Pinned but not used</div>
          <ul className="mt-1 space-y-0.5">{use.missedPins.map((f) => <li key={f.id}>{f.statement} <span className="text-amber-700">{f.credit}</span></li>)}</ul>
        </div>
      )}
      {use.cited.length > 0 && (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={toggle}>
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? "rotate-180" : ""}`} /> Partner figures in this plan ({use.cited.length})
        </button>
      )}
      {open && (
        <ul className="max-h-80 overflow-y-auto divide-y divide-slate-100 border-y border-slate-100">
          {use.cited.map(({ figure: f, places }) => (
            <li key={f.id} className="py-1.5 text-xs leading-snug text-slate-700">
              {!isShareView && pinned.includes(f.id) && <Pin className="inline w-3 h-3 mr-1 text-indigo-600" aria-label="Pinned" />}
              {f.statement}
              <span className="block text-[10px] text-slate-500">
                <span className="font-semibold">{source(f)}</span>
                {places.map((p) => (
                  <React.Fragment key={p.label}> · <button type="button" onClick={() => goTo(p.section)} className="text-indigo-600 hover:underline cursor-pointer">{p.label}</button></React.Fragment>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
      {!isShareView && use.uncited.length > 0 && (
        <>
          <button type="button" onClick={() => setShowUnused((v) => !v)} aria-expanded={showUnused} className={`${toggle} text-slate-500 hover:text-slate-800`}>
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showUnused ? "rotate-180" : ""}`} /> Given to the plan but not cited ({use.uncited.length})
          </button>
          {showUnused && (
            <>
              <p className="text-[10px] text-slate-400">Only your team sees these. A figure reworded or rounded heavily, or only in a hidden section, is listed here too.</p>
              <ul className="max-h-60 overflow-y-auto space-y-1">
                {use.uncited.map((f) => <li key={f.id} className="text-xs leading-snug text-slate-600">{f.statement} <span className="text-[10px] text-slate-400">{source(f)}</span></li>)}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="py-3 px-2">
      <div className="text-2xl font-display font-extrabold text-indigo-700 leading-none">{value.toLocaleString()}</div>
      <div className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{label}</div>
    </div>
  );
}
