import React from "react";
import { ArrowDown, ArrowRight, ArrowUp, Check, Eye, EyeOff, Pencil, X } from "lucide-react";
import { headlineProblem } from "../research/partnerHighlights";
import { clientHighlights, meaningProblem, supportProblem, type PartnerHighlight } from "../research/planHighlights";
import { heldEverywhere } from "../research/partnerConflicts";
import type { PartnerProvider, ResearchFact } from "../research/partnerData";
import { HighlightCard } from "./HighlightCard";
import { PartnerLogo } from "./PartnerLogo";
import { PARTNER_CHARTS_SECTION } from "../research/partnerSections";

// The findings on the plan. A client reads them; a planner can also reword, reorder, hide or remove
// one, but never change a value. What a client would not see is dimmed or explained, never dropped
// without a word.

interface Props {
  profile: any;
  isShareView: boolean;
  providers: Array<Pick<PartnerProvider, "id" | "name" | "logoUrl" | "color">>;
  /** Opens a part of the plan. */
  onGoTo: (section: string) => void;
  /** Absent on a share link. */
  onChange?: (highlights: PartnerHighlight[]) => void;
}

export function PlanHighlights({ profile, isShareView, providers, onGoTo, onChange }: Props) {
  const [editing, setEditing] = React.useState<{ id: string; headline: string; meaning: string } | null>(null);
  const all: PartnerHighlight[] = isShareView ? clientHighlights(profile) : profile?.partnerEvidence?.highlights ?? [];
  if (all.length === 0) return null;
  const change = (id: string, next: Partial<PartnerHighlight>) => onChange?.(all.map((h) => (h.id === id ? { ...h, ...next } : h)));
  const move = (i: number, by: number) => {
    const next = [...all];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onChange?.(next);
  };
  const held = heldEverywhere(profile);
  const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
  const save = () => {
    if (!editing) return;
    const before = all.find((h) => h.id === editing.id);
    const [headline, meaning] = [tidy(editing.headline), tidy(editing.meaning)];
    // Left as the partner's sentence, it stays the partner's sentence.
    const words = { headline: before && !before.headline && headline === before.statement ? "" : headline, meaning };
    if (before && (words.headline !== before.headline || words.meaning !== before.meaning)) {
      change(editing.id, { ...words, edited: true, ...(before.visual.kind === "compare" ? { visual: { kind: "compare", chart: { ...before.visual.chart, title: words.headline || before.visual.chart.title } } } : {}) });
    }
    setEditing(null);
  };
  const tool = "inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer disabled:opacity-30 disabled:cursor-default";
  const showsChart = (id?: string) => Boolean(id) && !(profile?.hiddenSections ?? []).includes(PARTNER_CHARTS_SECTION) && (profile?.partnerEvidence?.charts ?? []).some((c: any) => c.id === id && !c.hidden);

  return (
    <div className="grid gap-3 md:grid-cols-2">
      {all.map((h, i) => {
        const isEditing = editing?.id === h.id;
        // It argues against the plan, so clients do not get it until the text takes it into account.
        const isHeld = h.shownIds.some((id) => held.has(id));
        const stale = isShareView ? null : supportProblem(h, profile);
        const provider = providers.find((p) => p.id === h.provider);
        return (
          <div key={h.id} className={`grid ${all.length % 2 === 1 && i === 0 ? "md:col-span-2" : ""} ${h.hidden ? "opacity-45 hover:opacity-80 transition-opacity" : ""}`}>
            <HighlightCard
              view={{ headline: h.headline || h.statement, statement: h.headline ? h.statement : "", caption: h.caption, visual: h.visual }}
              title={isEditing ? (
                <input
                  autoFocus
                  value={editing.headline}
                  maxLength={160}
                  aria-label="Highlight headline"
                  onChange={(e) => setEditing({ ...editing, headline: e.target.value })}
                  onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setEditing(null); }}
                  className="min-w-0 flex-1 rounded-md border border-indigo-200 px-2 py-1 text-sm font-bold"
                />
              ) : undefined}
              actions={onChange && !isShareView ? (
                <div className="flex shrink-0">
                  {isEditing
                    ? <button type="button" className={tool} onClick={save} aria-label="Save highlight" title="Save"><Check className="h-3.5 w-3.5" /></button>
                    : <button type="button" className={tool} onClick={() => setEditing({ id: h.id, headline: h.headline || h.statement, meaning: h.meaning })} aria-label="Edit highlight" title="Edit the words"><Pencil className="h-3.5 w-3.5" /></button>}
                  <button type="button" className={tool} disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move highlight earlier" title="Move earlier"><ArrowUp className="h-3.5 w-3.5" /></button>
                  <button type="button" className={tool} disabled={i === all.length - 1} onClick={() => move(i, 1)} aria-label="Move highlight later" title="Move later"><ArrowDown className="h-3.5 w-3.5" /></button>
                  <button type="button" className={tool} onClick={() => change(h.id, { hidden: !h.hidden })} aria-label={h.hidden ? "Show highlight to clients" : "Hide highlight from clients"} title={h.hidden ? "Hidden from clients. Click to show" : "Hide from clients"}>{h.hidden ? <EyeOff className="h-3.5 w-3.5 text-amber-600" /> : <Eye className="h-3.5 w-3.5" />}</button>
                  <button type="button" className={tool} onClick={() => onChange(all.filter((x) => x.id !== h.id))} aria-label="Remove highlight" title="Remove"><X className="h-3.5 w-3.5" /></button>
                </div>
              ) : undefined}
              badges={isShareView ? undefined : <Notes h={h} stale={stale} isHeld={isHeld} />}
            >
              {isEditing ? (
                <textarea
                  value={editing.meaning}
                  maxLength={300}
                  rows={2}
                  aria-label="What it means for the plan"
                  placeholder="What it means for the plan"
                  onChange={(e) => setEditing({ ...editing, meaning: e.target.value })}
                  className="mt-3 w-full rounded-md border border-indigo-200 px-2 py-1 text-xs text-slate-800"
                />
              ) : h.meaning ? (
                <div className={`mt-3 rounded-lg border-l-2 border-emerald-400 bg-emerald-50/60 px-3 py-2 ${stale ? "opacity-50" : ""}`}>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">What it means for the plan</div>
                  <p className="mt-0.5 text-xs leading-snug text-slate-800">{h.meaning}</p>
                </div>
              ) : null}
              <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                {provider && <PartnerLogo provider={provider} size="sm" label={h.credit} />}
                {h.supports && !stale && (
                  <button type="button" onClick={() => onGoTo(h.supports!.section)} className="ml-auto inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:underline cursor-pointer">
                    <ArrowRight className="h-3 w-3" aria-hidden /> {h.supports.label}
                  </button>
                )}
                {showsChart(h.chartId) && <button type="button" onClick={() => onGoTo(PARTNER_CHARTS_SECTION)} className="text-[11px] font-semibold text-indigo-700 hover:underline cursor-pointer">See the chart</button>}
              </div>
            </HighlightCard>
          </div>
        );
      })}
    </div>
  );
}

/** What a planner should know before sharing. None of it reaches a client. */
function Notes({ h, stale, isHeld }: { h: PartnerHighlight; stale: string | null; isHeld: boolean }) {
  const lead = { statement: h.statement, figure: figureText(h), measure: "other" } as ResearchFact;
  const strength = h.visual.kind === "average" ? { index: h.visual.index } : h.visual.kind === "share" ? { share: h.visual.value } : {};
  const wording = !h.edited ? null
    : (h.headline && headlineProblem(h.headline, [lead], strength, h.visual.kind === "compare")) || (h.meaning && meaningProblem(h.meaning, lead)) || null;
  if (!h.hidden && !h.sizeUnknown && !stale && !wording && !isHeld) return null;
  return (
    <>
      {isHeld && <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">Clients don't see this: it disagrees with the plan</span>}
      {h.hidden && <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">Hidden from clients</span>}
      {h.sizeUnknown && <span className="text-[10px] text-slate-500">Group size not reported</span>}
      {stale && h.meaning && <span className="text-[11px] text-amber-800">Clients don't see what it means for the plan. {stale}.</span>}
      {wording && <span className="text-[11px] text-amber-800">Check the wording. {wording}.</span>}
    </>
  );
}

const figureText = (h: PartnerHighlight) =>
  h.visual.kind === "compare" ? h.visual.chart.points.map((p) => p.display).join(" ") : h.visual.kind === "average" ? [h.visual.shareText, h.visual.index].filter(Boolean).join(" ") : h.visual.display;
