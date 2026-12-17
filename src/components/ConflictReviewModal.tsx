import React from "react";
import { AlertTriangle, ArrowRight, Loader2, Scale, ShieldCheck, X } from "lucide-react";
import * as api from "../api/client";
import { NUMBER_CHOICES, startingChoice, type NumberChoice, type StoryChoice, type TextChange } from "../research/partnerConflicts";
import { admitsConflict, shownConflicts, type ShownConflict } from "../research/partnerConflictFind";
import { describePath } from "./PlanAuditModal";

// Where the partner research and the plan disagree, for the planner to settle. Opens once when a new plan's
// research has been read, and from the Data Partners panel after that. Clients never see any of it.
//
// Two steps at most: choose, then read the text that follows from the choices. When nothing has to be
// rewritten, choosing is enough.

interface Props {
  planId: string;
  profile: any;
  /** What Settings picks for disagreeing numbers, offered where nothing has been chosen yet. */
  defaultChoice: NumberChoice;
  /** Saves pending edits, then returns the plan's revision. */
  getRevision: () => Promise<number>;
  onClose: () => void;
  onApplied: (plan: api.StoredPlan) => void;
}

const STORY_CHOICES: Array<{ value: StoryChoice; label: string; description: string }> = [
  { value: "adjust", label: "Adjust the message", description: "ScoutAI rewrites this text to account for the finding. You read it before it is saved." },
  { value: "keep", label: "Keep it as is", description: "The text stays, and this figure stays out of the notes and highlights clients see." },
];

/** `check` is set on text the writer left alone that still gives a figure the chart does not. */
type ShownText = TextChange & { check?: string[] };
type Step = { kind: "choose" } | { kind: "preparing" } | { kind: "review"; revision: number; texts: ShownText[] } | { kind: "saving"; revision: number; texts: ShownText[] };

export function ConflictReviewModal({ planId, profile, defaultChoice, getRevision, onClose, onApplied }: Props) {
  // As they were when the window opened: saving moves them about underneath.
  const [conflicts] = React.useState<ShownConflict[]>(() => shownConflicts(profile).sort((a, b) => Number(Boolean(a.conflict.reviewedAt)) - Number(Boolean(b.conflict.reviewedAt))));
  const [choices, setChoices] = React.useState<Record<string, string>>(() => Object.fromEntries(conflicts.flatMap(({ conflict: c }) => {
    const choice = c.choice ?? (c.kind === "number" ? startingChoice(c.chart, defaultChoice) : null);
    return choice ? [[c.id, choice]] : [];
  })));
  const [step, setStep] = React.useState<Step>({ kind: "choose" });
  const [error, setError] = React.useState<string | null>(null);

  const unreviewed = conflicts.filter((c) => !c.conflict.reviewedAt).length;
  // A reviewed one left alone is not decided again.
  const picked = Object.fromEntries(conflicts.filter(({ conflict: c }) => choices[c.id] && (!c.reviewedAt || choices[c.id] !== c.choice)).map(({ conflict: c }) => [c.id, choices[c.id]]));
  const count = Object.keys(picked).length;
  const busy = step.kind === "preparing" || step.kind === "saving";

  const save = async (revision: number, texts: ShownText[]) => {
    setError(null);
    setStep({ kind: "saving", revision, texts });
    try {
      onApplied((await api.applyConflictChoices(planId, { expectedRevision: revision, choices: picked, texts: texts.filter((t) => t.after !== t.before).map(({ path, before, after }) => ({ path, before, after })) })).plan);
    } catch (err: any) {
      setError(err?.status === 409 ? "The plan changed while this was being prepared. Go back and apply it again." : err?.message || "The choices could not be saved.");
      setStep(texts.length ? { kind: "review", revision, texts } : { kind: "choose" });
    }
  };

  const prepare = async () => {
    setError(null);
    setStep({ kind: "preparing" });
    try {
      const expectedRevision = await getRevision();
      const { revision, texts: changed, check } = await api.previewConflictChoices(planId, { expectedRevision, choices: picked });
      const texts: ShownText[] = [...changed, ...check.map((c) => ({ path: c.path, before: c.text, after: c.text, check: c.figures }))];
      if (texts.length === 0) await save(revision, []);
      else setStep({ kind: "review", revision, texts });
    } catch (err: any) {
      setError(err?.message || "The changes could not be prepared.");
      setStep({ kind: "choose" });
    }
  };

  const reviewing = step.kind === "review" || (step.kind === "saving" && step.texts.length > 0);
  const unfit = step.kind === "review" && step.texts.some((t) => !t.after.trim() || (admitsConflict(t.after) && !admitsConflict(t.before)));

  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/40 backdrop-blur-sm flex items-start md:items-center justify-center p-3 md:p-6 overflow-y-auto">
      <div role="dialog" aria-modal="true" aria-labelledby="conflict-title" className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[92vh]">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2 text-amber-700 text-xs font-bold uppercase tracking-wider"><Scale className="w-4 h-4" /> Partner research</div>
            <h2 id="conflict-title" className="mt-0.5 text-base font-display font-bold text-slate-900">
              {reviewing ? "Check the new text" : unreviewed > 0 ? `Review ${unreviewed} conflict${unreviewed === 1 ? "" : "s"}` : "Conflicts you reviewed"}
            </h2>
            <p className="text-xs text-slate-500">{reviewing
              ? "This is what the plan will say. Edit anything before you save it."
              : `Your research disagrees with this plan in ${conflicts.length === 1 ? "one place" : `${conflicts.length} places`}. Clients are never shown this.`}</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-100 cursor-pointer disabled:opacity-40" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 overflow-y-auto flex-1 space-y-4">
          {error && <div role="alert" className="flex items-start gap-2 rounded-lg bg-rose-50 border border-rose-100 px-3 py-2 text-xs text-rose-700"><AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />{error}</div>}
          {step.kind === "review" || (step.kind === "saving" && step.texts.length > 0)
            ? step.texts.map((t, i) => (
              <div key={t.path} className="rounded-xl border border-slate-200 px-4 py-3">
                <div className="text-xs font-bold text-slate-800">{describePath(t.path)}</div>
                {t.check
                  ? <p className="mt-1.5 text-[11px] leading-relaxed text-amber-900">This was left as it is, but it says {t.check.join(" and ")}, which doesn't match the chart you chose. Edit it if it describes the same thing.</p>
                  : <p className="mt-1.5 text-xs leading-relaxed text-slate-500"><span className="font-semibold">Now:</span> {t.before}</p>}
                <label className="mt-2 block text-xs font-semibold text-slate-700" htmlFor={`conflict-text-${i}`}>{t.check ? "Text" : "New"}</label>
                <textarea
                  id={`conflict-text-${i}`}
                  value={t.after}
                  disabled={busy}
                  rows={Math.min(9, Math.max(2, Math.ceil(t.after.length / 85)))}
                  onChange={(e) => { const after = e.target.value; setStep((s) => (s.kind === "review" ? { ...s, texts: s.texts.map((x, j) => (j === i ? { ...x, after } : x)) } : s)); }}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs leading-relaxed text-slate-800 focus:border-indigo-400 focus:outline-hidden"
                />
                {admitsConflict(t.after) && !admitsConflict(t.before) && <p className="mt-1 text-[11px] text-rose-700">Clients read this, so it can't mention that figures disagree.</p>}
              </div>
            ))
            : conflicts.map((c) => <ConflictCard key={c.conflict.id} shown={c} choice={choices[c.conflict.id]} disabled={busy} onChoose={(choice) => setChoices((all) => ({ ...all, [c.conflict.id]: choice }))} />)}
        </div>

        <div className="flex items-center justify-between gap-2 px-5 py-3 border-t border-slate-100 bg-slate-50/60 rounded-b-2xl">
          <p className="flex items-center gap-1 text-[10px] text-slate-500"><ShieldCheck className="w-3 h-3 shrink-0" /> {step.kind === "preparing" ? "Writing the text can take a minute." : "A version is saved in History first, so this can be undone."}</p>
          <div className="flex items-center gap-2 shrink-0">
            {reviewing
              ? <button type="button" onClick={() => { setError(null); setStep({ kind: "choose" }); }} disabled={busy} className="text-xs font-semibold text-slate-600 hover:bg-slate-100 px-3 py-2 rounded-lg cursor-pointer disabled:opacity-40">Back</button>
              : <button type="button" onClick={onClose} disabled={busy} className="text-xs font-semibold text-slate-600 hover:bg-slate-100 px-3 py-2 rounded-lg cursor-pointer disabled:opacity-40">{unreviewed > 0 ? "Later" : "Close"}</button>}
            <button
              type="button"
              onClick={() => (step.kind === "review" ? save(step.revision, step.texts) : prepare())}
              disabled={busy || count === 0 || unfit}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 px-4 py-2 rounded-lg cursor-pointer disabled:cursor-not-allowed"
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {reviewing ? "Save to plan" : "Apply"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ConflictCard({ shown, choice, disabled, onChoose }: { shown: ShownConflict; choice?: string; disabled: boolean; onChoose: (choice: string) => void }) {
  const { conflict: c, rows, title, ours, place } = shown;
  const unit = c.chart?.id === "domains" ? "" : "%";
  const options = c.kind === "number" ? NUMBER_CHOICES.filter((o) => o.value !== "partner" || !c.chart?.fixed) : STORY_CHOICES;
  return (
    <fieldset disabled={disabled} className="rounded-xl border border-slate-200 px-4 py-3">
      <legend className="sr-only">{title}</legend>
      <div className="flex flex-wrap items-center gap-x-2 text-xs">
        <strong className="text-slate-900">{title}</strong>
        {c.reviewedAt && <span className="text-[10px] text-slate-500">Reviewed by {c.reviewedBy}</span>}
      </div>
      {rows.length > 0 ? (
        <table className="mt-2 w-full text-left text-xs">
          <thead><tr className="text-[10px] text-slate-500"><th className="py-1 pr-3 font-semibold">Group</th><th className="py-1 pr-3 font-semibold">{ours}</th><th className="py-1 font-semibold">{c.credit}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-t border-slate-100 text-slate-700"><td className="py-1.5 pr-3">{r.label}</td><td className="py-1.5 pr-3 tabular-nums">{r.ours}{unit}</td><td className="py-1.5 font-bold tabular-nums text-slate-900">{r.theirs}{unit}</td></tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="mt-2 space-y-1.5 text-xs leading-relaxed text-slate-700">
          <p><span className="font-semibold">{c.credit}:</span> {c.statement} {c.caption && <span className="text-slate-500">({c.caption})</span>}</p>
          <p className="text-slate-600"><span className="font-semibold">The plan says:</span> {place.says.length > 260 ? `${place.says.slice(0, 257)}…` : place.says}</p>
          <p className="flex items-start gap-1.5 text-amber-900"><ArrowRight className="mt-0.5 h-3 w-3 shrink-0" /> {c.note}</p>
        </div>
      )}
      {rows.length > 0 && <p className="mt-1 text-[11px] text-slate-500">{c.statement} {c.caption}</p>}
      <div className="mt-3 space-y-1.5">
        {options.map((o) => (
          <label key={o.value} className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-xs ${choice === o.value ? "border-indigo-300 bg-indigo-50/50" : "border-slate-200 hover:bg-slate-50"}`}>
            <input type="radio" name={c.id} checked={choice === o.value} onChange={() => onChoose(o.value)} className="mt-0.5" />
            <span><span className="font-semibold text-slate-900">{o.value === "partner" ? `Use ${c.credit}'s figure${rows.length === 1 ? "" : "s"}` : o.label}</span><span className="block text-[11px] text-slate-500">{o.description}</span></span>
          </label>
        ))}
        {c.chart?.fixed && <p className="text-[11px] text-slate-500">{c.credit}'s figures can't be drawn in this chart with the rest of its values.</p>}
        {c.chart?.published && <p className="text-[11px] text-slate-500">This chart uses published figures. If you use {c.credit}'s, any other value that has to change to fit is labeled as our estimate.</p>}
      </div>
    </fieldset>
  );
}
