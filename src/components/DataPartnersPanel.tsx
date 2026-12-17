import React from "react";
import { ArrowRightLeft, ChevronDown, Download, Eye, EyeOff, Lightbulb, Loader2, MapPin, Pin, RefreshCw, Scale, ShieldCheck } from "lucide-react";
import { planCallouts, type Callouts, type FigureUse } from "../research/citedFigures";
import { clientPeriod, type PartnerEvidence, type PartnerProvider } from "../research/partnerData";
import { clientHighlights, sourceLines, type PartnerHighlight } from "../research/planHighlights";
import { DATA_PARTNERS_SECTION, PARTNER_PROOF_SECTION } from "../research/partnerSections";
import { shownConflicts } from "../research/partnerConflictFind";
import { matchedTo } from "../research/partnerMatch";
import { PartnerLogo } from "./PartnerLogo";
import { UnmatchedList, unmatchedCount } from "./UnmatchedList";
import { PlanHighlights } from "./PlanHighlights";
import { SectionVisibilityButton } from "./SectionVisibilityButton";

// What the partner research says about this plan, who it came from, and any budget it moved. A client
// is not shown how many figures or datasets there are: that says nothing about their plan. Planners
// also see which figures the plan cites. Everything comes from the plan's partnerEvidence, which never
// names the client a dataset was first prepared for.

interface Props {
  profile: any;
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
  onChangeHighlights?: (highlights: PartnerHighlight[]) => void;
  /** Looks for highlights. Absent when the plan kept no figures to look through. */
  onFind?: () => void;
  finding?: boolean;
  /** Opens whatever is folded around a proof, before the page scrolls to it. */
  onRevealProof?: (place: string) => void;
  findError?: string | null;
  /** Opens the window for where the research and the plan disagree. Planners only. */
  onReviewConflicts?: () => void;
}

export { DATA_PARTNERS_SECTION };

export function DataPartnersPanel({ profile, evidence, use, liveProviders, isShareView, isHidden, onToggleHidden, onUpdate, onExport, onChangeHighlights, onFind, onRevealProof, finding = false, findError, onReviewConflicts }: Props) {
  const providers = evidence.providers.map((p) => {
    const live = liveProviders?.find((l) => l.id === p.id);
    return { ...p, logoUrl: live?.logoUrl || p.logoUrl };
  });
  const conflicts = React.useMemo(() => (onReviewConflicts ? shownConflicts(profile) : []), [profile, onReviewConflicts]);
  const unreviewed = conflicts.filter((c) => !c.conflict.reviewedAt).length;
  const visible = isShareView ? clientHighlights(profile) : evidence.highlights ?? [];

  const callouts = React.useMemo(() => (isShareView ? [] : [...planCallouts(profile, "team")]), [profile, isShareView]);
  const proofOff = (profile?.hiddenSections ?? []).includes(PARTNER_PROOF_SECTION);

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
              {/* Highlights that arrive while changes are being prepared would make saving them a conflict. */}
              {onUpdate && (
                <button type="button" onClick={onUpdate} disabled={finding} title={finding ? "Available once the search for highlights is done" : undefined} className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 px-2 py-1 rounded-lg cursor-pointer disabled:cursor-default disabled:opacity-50">
                  <RefreshCw className="w-3 h-3" /> Update research
                </button>
              )}
              <SectionVisibilityButton sectionKey={DATA_PARTNERS_SECTION} isInactive={isHidden} onToggle={onToggleHidden} />
            </div>
          )}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-display font-bold text-slate-900 leading-snug">{visible.length > 0 ? "What the research says" : "Backed by licensed research"}</h3>
          <div className="flex flex-wrap items-center gap-2">
            {providers.map((p) => <PartnerLogo key={p.id} provider={p} size="md" framed />)}
          </div>
        </div>
      </div>

      <div className="px-5 md:px-6 py-4 space-y-3">
        {conflicts.length > 0 && onReviewConflicts && (
          <div className={`flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs ${unreviewed > 0 ? "border border-amber-200 bg-amber-50 text-amber-900" : "bg-slate-50 text-slate-600"}`}>
            <span className="flex items-start gap-1.5"><Scale className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {unreviewed > 0
                ? <span><b className="font-semibold">Unreviewed conflicts ({unreviewed}).</b> The research disagrees with this plan in {unreviewed === 1 ? "one place" : `${unreviewed} places`}. Clients do not see this.</span>
                : <span>You reviewed {conflicts.length} conflict{conflicts.length === 1 ? "" : "s"} with this research. Clients do not see this.</span>}
            </span>
            <button type="button" onClick={onReviewConflicts} disabled={finding} className="shrink-0 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 cursor-pointer disabled:cursor-default disabled:opacity-50">{unreviewed > 0 ? "Review" : "Change"}</button>
          </div>
        )}
        <PlanHighlights profile={profile} isShareView={isShareView} providers={providers} onGoTo={(section) => goTo(section)} onChange={onChangeHighlights} />
        {!isShareView && (finding || findError || onFind) && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            {onFind && (
              <button type="button" onClick={onFind} disabled={finding} title="Ones you reworded or hid stay" className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:text-indigo-700 cursor-pointer disabled:cursor-default disabled:opacity-60">
                {finding ? <Loader2 className="h-3 w-3 animate-spin" /> : <Lightbulb className="h-3 w-3" />} {finding ? "Finding…" : "Find highlights"}
              </button>
            )}
            {finding ? <span>Looking for what the research says about this plan. This takes about a minute.</span>
              : findError ? <span className="text-rose-700">{findError}</span>
              : evidence.highlights === undefined ? <span>Nobody has looked for highlights on this plan yet.</span>
              : evidence.highlights.length === 0 ? <span>No figure stood out for this plan.</span> : null}
          </div>
        )}
        {!isShareView && (callouts.length > 0 || (evidence.proof?.length ?? 0) > 0) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-emerald-50/60 px-3 py-2 text-xs text-slate-600">
            <span>{calloutText(callouts)}</span>
            {(evidence.proof?.length ?? 0) > 0 && <button type="button" onClick={() => onToggleHidden(PARTNER_PROOF_SECTION, !proofOff)} aria-pressed={proofOff} className={`inline-flex items-center gap-1 font-semibold cursor-pointer hover:underline ${proofOff ? "text-amber-800" : "text-slate-600"}`}>
              {proofOff ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />} {proofOff ? "All proof and context is hidden from clients. Show it" : "Hide all proof and context from clients"}
            </button>}
            {callouts.length > 0 && (
              <span className="flex basis-full flex-wrap gap-x-3 gap-y-0.5">
                {callouts.map(([key, { place, proofs }]) => {
                  const changed = proofs.some((p) => p.changed);
                  return <button key={key} type="button" onClick={() => { onRevealProof?.(key); goToProof(key, place.target.section); }} className={`text-[11px] font-semibold hover:underline cursor-pointer ${changed ? "text-amber-800" : "text-indigo-700"}`}>{place.target.label}{changed ? " (check it)" : ""}</button>;
                })}
              </span>
            )}
          </div>
        )}
        <Sources evidence={evidence} providers={providers} />
      </div>

      {use && !isShareView && <PlanFigures use={use} evidence={evidence} />}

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

function calloutText(callouts: Array<[string, Callouts]>): string {
  const parts = callouts.length;
  if (parts === 0) return "The parts of the plan this proof was written for are gone.";
  const count = (is: (c: Callouts) => boolean, what: string) => { const n = callouts.filter(([, c]) => is(c)).length; return n ? [`${n} ${what}`] : []; };
  const kinds = [...count((c) => c.based.length > 0, "based on it"), ...count((c) => c.proofs.some((p) => !p.proof.level), "supported by it"), ...count((c) => c.proofs.some((p) => p.proof.level), "with context")];
  return `Partner research is called out in ${parts} part${parts === 1 ? "" : "s"} of this plan: ${kinds.join(", ")}.`;
}

/** To the proof itself, or to its section when that is folded. */
function goToProof(key: string, section: string) {
  goTo(section, document.querySelector<HTMLElement>(`[data-proof="${CSS.escape(key)}"]`));
}

/** Scrolls to where a figure is cited. The section may be folded, so it is outlined for a moment. */
function goTo(section: string, at?: HTMLElement | null) {
  const el = at ?? document.querySelector<HTMLElement>(`[data-plan-section="${section}"]`);
  if (!el) return;
  el.style.scrollMarginTop = "96px"; // clear of the page's fixed header
  el.scrollIntoView({ behavior: "smooth", block: "start" });
  el.animate([{ outline: "3px solid #6366f1", outlineOffset: "4px" }, { outline: "3px solid transparent", outlineOffset: "4px" }], { duration: 2200 });
}

/**
 * The figures themselves, for planners: those the plan cites and where, and what it was given and did
 * not use, so they can add one or pin it.
 */
function PlanFigures({ use, evidence }: { use: FigureUse; evidence: PartnerEvidence }) {
  const pinned = evidence.pinned ?? [];
  const unmatched = evidence.unmatched ?? [];
  const [showUnmatched, setShowUnmatched] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const [showUnused, setShowUnused] = React.useState(false);
  if (use.cited.length === 0 && use.uncited.length === 0 && unmatched.length === 0) return null;
  const helps = (id: string) => matchedTo(id, { matches: evidence.matches ?? [] });
  const source = (f: FigureUse["uncited"][number]) => [f.credit, f.period].filter(Boolean).join(", ");
  const toggle = "flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:text-indigo-900 cursor-pointer";
  return (
    <div className="px-5 md:px-6 pb-4 space-y-2">
      {use.missedPins.length > 0 && (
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
              {pinned.includes(f.id) && <Pin className="inline w-3 h-3 mr-1 text-indigo-600" aria-label="Pinned" />}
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
      {use.uncited.length > 0 && (
        <>
          <button type="button" onClick={() => setShowUnused((v) => !v)} aria-expanded={showUnused} className={`${toggle} text-slate-500 hover:text-slate-800`}>
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showUnused ? "rotate-180" : ""}`} /> Given to the plan but not cited ({use.uncited.length})
          </button>
          {showUnused && (
            <>
              <p className="text-[10px] text-slate-400">Only your team sees these. A figure reworded or rounded heavily, or only in a hidden section, is listed here too.</p>
              <ul className="max-h-60 overflow-y-auto space-y-1">
                {use.uncited.map((f) => (
                  <li key={f.id} className="text-xs leading-snug text-slate-600">
                    {f.statement} <span className="text-[10px] text-slate-400">{source(f)}{helps(f.id) ? ` · could help ${helps(f.id)}` : ""}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      {unmatched.length > 0 && (
        <>
          <button type="button" onClick={() => setShowUnmatched((v) => !v)} aria-expanded={showUnmatched} className={`${toggle} text-slate-500 hover:text-slate-800`}>
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showUnmatched ? "rotate-180" : ""}`} /> Not related to this plan ({unmatchedCount(unmatched)})
          </button>
          {showUnmatched && (
            <>
              <p className="text-[10px] text-slate-400">Only your team sees these. To use one, pin it under Update research.</p>
              <UnmatchedList unmatched={unmatched} />
            </>
          )}
        </>
      )}
    </div>
  );
}

/** Where the findings come from: one line, opened for what each source measured. */
function Sources({ evidence, providers }: { evidence: PartnerEvidence; providers: Array<PartnerEvidence["providers"][number]> }) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="border-t border-slate-100 pt-3">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex items-start gap-1 text-left text-xs text-slate-600 hover:text-slate-900 cursor-pointer">
        <ChevronDown className={`mt-0.5 w-3.5 h-3.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
        <span><b className="font-semibold">Sources:</b> {sourceLines(evidence, clientPeriod).join("; ")}. Each figure was checked by our team against the partner's data.</span>
      </button>
      {open && (
        <ul className="mt-3 space-y-3">
          {evidence.datasets.map((d) => {
            const provider = providers.find((p) => p.id === d.provider) ?? providers[0];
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
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
