import React from "react";
import { Loader2, Plus } from "lucide-react";
import * as api from "../api/client";
import { OTHER_VERTICAL, type Vertical } from "../research/datasetLabels";

// Settings -> Data Partners: the verticals partner research and briefs are labelled with. Verticals
// are retired, not deleted, because datasets and plans refer to them.

export function VerticalsSettings({ readOnly }: { readOnly: boolean }) {
  const [saved, setSaved] = React.useState<Vertical[] | null>(null);
  const [list, setList] = React.useState<Vertical[]>([]);
  const [revision, setRevision] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const take = (r: { verticals: Vertical[]; revision: number }) => { setSaved(r.verticals); setList(r.verticals); setRevision(r.revision); };
  React.useEffect(() => {
    api.getResearchVerticals().then(take).catch((err) => setMessage({ tone: "error", text: err?.message || "The verticals could not be loaded." }));
  }, []);

  const update = (index: number, patch: Partial<Vertical>) => setList(list.map((v, i) => (i === index ? { ...v, ...patch } : v)));
  const names = list.map((v) => v.name.trim().toLowerCase());
  const problem = names.some((n) => !n) ? "Every vertical needs a name." : new Set(names).size !== names.length ? "Two verticals have the same name." : null;
  const dirty = saved !== null && JSON.stringify(list) !== JSON.stringify(saved);

  const save = async () => {
    setBusy(true);
    try {
      take(await api.saveResearchVerticals(list, revision));
      setMessage({ tone: "ok", text: "Verticals saved." });
    } catch (err: any) {
      setMessage({ tone: "error", text: err?.status === 409 ? "Someone else changed the verticals. Reopen Settings to see their changes." : err?.message || "Could not save." });
    } finally {
      setBusy(false);
    }
  };

  const field = "w-full text-xs px-2 py-1.5 border border-slate-200 rounded-lg disabled:bg-slate-50";
  return (
    <div className="space-y-3 pt-6 border-t border-slate-100">
      <div>
        <h3 className="text-sm font-bold text-slate-900">Verticals</h3>
        <p className="text-xs text-slate-500 mt-0.5">Used to label partner research and match it to a brief. The note tells the AI what belongs where. Clients never see these.</p>
      </div>
      {saved === null && !message && <div className="flex items-center gap-2 text-xs text-slate-400"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading…</div>}
      <ul className="space-y-1.5">
        {list.map((v, i) => (
          <li key={v.id || `new-${i}`} className={`grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] items-center gap-2 ${v.retired ? "opacity-50" : ""}`}>
            <input value={v.name} disabled={readOnly || v.id === OTHER_VERTICAL} onChange={(e) => update(i, { name: e.target.value })} aria-label="Vertical name" placeholder="Name" className={field} />
            <input value={v.hint} disabled={readOnly || v.id === OTHER_VERTICAL} onChange={(e) => update(i, { hint: e.target.value })} aria-label={`What belongs in ${v.name || "this vertical"}`} placeholder="What belongs here (optional)" className={field} />
            {!readOnly && v.id !== OTHER_VERTICAL ? (
              <button type="button" onClick={() => (v.id ? update(i, { retired: !v.retired }) : setList(list.filter((_, j) => j !== i)))} className="w-16 text-[11px] font-semibold text-slate-500 hover:text-indigo-700 cursor-pointer">
                {!v.id ? "Remove" : v.retired ? "Restore" : "Retire"}
              </button>
            ) : <span className="w-16" />}
          </li>
        ))}
      </ul>
      {!readOnly && saved !== null && (
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setList([...list, { id: "", name: "", hint: "" }])} className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 px-2 py-1.5 rounded-lg cursor-pointer"><Plus className="w-3.5 h-3.5" /> Add a vertical</button>
          <span className={`ml-auto text-[11px] ${problem || message?.tone === "error" ? "text-rose-600" : "text-emerald-700"}`}>{problem || (dirty ? "" : message?.text)}</span>
          {dirty && !problem && message?.tone === "error" && <span className="text-[11px] text-rose-600">{message.text}</span>}
          {dirty && <button type="button" onClick={() => setList(saved)} className="text-xs font-semibold text-slate-600 hover:bg-slate-100 px-3 py-1.5 rounded-lg cursor-pointer">Discard</button>}
          <button type="button" onClick={save} disabled={!dirty || busy || Boolean(problem)} className="inline-flex items-center gap-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 px-4 py-2 rounded-lg cursor-pointer disabled:cursor-not-allowed">{busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save verticals</button>
        </div>
      )}
      {readOnly && message && <p className="text-xs text-rose-600">{message.text}</p>}
    </div>
  );
}
