import React from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import * as api from "../api/client";
import type { PartnerProvider, PartnerProviderOverride } from "../research/partnerData";
import { conflictChoiceOf, NUMBER_CHOICES, type NumberChoice } from "../research/partnerConflicts";
import { PartnerLogo } from "./PartnerLogo";

// Settings -> Data Partners: each partner's logo and the line a client reads under it on a plan.
// Logos are stored as images (/api/images), which a share link can show without a session; a plan
// shows the logo as it is here today, so uploading one later updates plans already shared.

const MAX_LOGO_BYTES = 2 * 1024 * 1024;

/** Part of the planning settings, so it is saved with the drawer's own button, not the one below the logos. */
export function ConflictDefaultSetting({ value, onChange }: { value?: NumberChoice; onChange: (choice: NumberChoice) => void }) {
  const chosen = conflictChoiceOf(value);
  return (
    <fieldset>
      <legend className="text-sm font-bold text-slate-900">When partner figures and our estimates disagree</legend>
      <p className="text-xs text-slate-500 mt-0.5">New plans start with this, and planners can choose differently on each plan. Saved plans don't change. Charts built on published figures keep them until a planner chooses otherwise.</p>
      <div className="mt-2 grid gap-2 md:grid-cols-3">
        {NUMBER_CHOICES.map((o) => (
          <label key={o.value} className={`flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${chosen === o.value ? "border-indigo-300 bg-indigo-50/50" : "border-slate-200 bg-white hover:bg-slate-50"}`}>
            <input type="radio" name="partner-conflict-choice" checked={chosen === o.value} onChange={() => onChange(o.value)} className="mt-0.5" />
            <span><span className="font-semibold text-slate-900">{o.label}</span><span className="mt-0.5 block text-[11px] leading-snug text-slate-500">{o.description}</span></span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function ResearchMarketsSetting({ ask, onChange }: { ask: boolean; onChange: (ask: boolean) => void }) {
  return (
    <fieldset>
      <legend className="text-sm font-bold text-slate-900">When research covers markets the plan does not</legend>
      <p className="text-xs text-slate-500 mt-0.5">Asked after someone clicks Generate. Nothing is chosen for them.</p>
      <div className="mt-2 grid gap-2 md:grid-cols-3">
        {[
          { value: true, label: "Ask before generating", description: "The planner can target those markets or keep the plan as it is." },
          { value: false, label: "Don't ask", description: "The plan keeps its geography, and the research is still used." },
        ].map((o) => (
          <label key={o.label} className={`flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${ask === o.value ? "border-indigo-300 bg-indigo-50/50" : "border-slate-200 bg-white hover:bg-slate-50"}`}>
            <input type="radio" name="ask-research-markets" checked={ask === o.value} onChange={() => onChange(o.value)} className="mt-0.5" />
            <span><span className="font-semibold text-slate-900">{o.label}</span><span className="mt-0.5 block text-[11px] leading-snug text-slate-500">{o.description}</span></span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function DataPartnersSettings({ readOnly }: { readOnly: boolean }) {
  const [providers, setProviders] = React.useState<PartnerProvider[] | null>(null);
  const [revision, setRevision] = React.useState(0);
  const [saving, setSaving] = React.useState(false);
  const [uploading, setUploading] = React.useState<string | null>(null);
  // `id` puts the message on that partner's row: at the foot of a long list it went unseen.
  const [message, setMessage] = React.useState<{ tone: "ok" | "error"; text: string; id?: string } | null>(null);
  const [dirty, setDirty] = React.useState(false);

  const load = React.useCallback(() => {
    api.getPartnerProviders()
      .then((r) => { setProviders(r.providers); setRevision(r.revision); setDirty(false); })
      .catch((err) => setMessage({ tone: "error", text: err?.message || "The data partners could not be loaded." }));
  }, []);
  React.useEffect(load, [load]);

  if (!providers) return <div className="p-6 flex items-center gap-2 text-xs text-slate-400"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading…</div>;

  const update = (id: string, patch: Partial<PartnerProvider>) => {
    setProviders(providers.map((p) => (p.id === id ? { ...p, ...patch } : p)));
    setDirty(true);
  };

  // A logo change is saved the moment it is made. The new logo shows here as soon as it uploads,
  // which read as saved, so a logo left waiting for the Save button was lost on refresh. Unsaved
  // description edits go with it; they are what the button is for.
  const saveLogo = async (id: string, logoUrl: string) => {
    const next = providers.map((p) => (p.id === id ? { ...p, logoUrl } : p));
    setProviders(next);
    await persist(next, "Logo saved. Plans show it straight away, including shared links.", id);
  };

  const uploadLogo = async (id: string, file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return setMessage({ tone: "error", text: `That file is ${file.type || "not an image the browser recognises"}; use a PNG, JPEG or WebP logo.`, id });
    if (file.size > MAX_LOGO_BYTES) return setMessage({ tone: "error", text: "That logo is over 2 MB.", id });
    setUploading(id);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      const res = await api.authFetch("/api/images", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dataUrl }) });
      const body = await res.json().catch(() => null);
      if (!res.ok || typeof body?.url !== "string") throw new Error(body?.error || "The logo could not be stored.");
      await saveLogo(id, body.url);
    } catch (err: any) {
      setMessage({ tone: "error", text: err?.message || "The logo could not be stored.", id });
    } finally {
      setUploading(null);
    }
  };

  const persist = async (list: PartnerProvider[], okText: string, id?: string) => {
    setSaving(true);
    try {
      const overrides: PartnerProviderOverride[] = list.map((p) => ({ id: p.id, logoUrl: p.logoUrl, description: p.description }));
      const r = await api.savePartnerProviders(overrides, revision);
      setProviders(r.providers);
      setRevision(r.revision);
      setDirty(false);
      setMessage({ tone: "ok", text: okText, id });
    } catch (err: any) {
      setDirty(true);
      setMessage({ tone: "error", text: err?.status === 409 ? "Someone else changed the data partners. Reload to see their changes." : err?.message || "Could not save.", id });
    } finally {
      setSaving(false);
    }
  };
  const save = () => persist(providers, "Saved. Plans show the new logos straight away, including shared links.");

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-bold text-slate-900">Data partners</h3>
        <p className="text-xs text-slate-500 mt-0.5">The logos and descriptions clients see on plans built with partner research. Until a logo is uploaded, the partner's name is shown in its colour.</p>
      </div>
      <ul className="space-y-2">
        {providers.filter((p) => p.id !== "other").map((p) => (
          <li key={p.id} className="rounded-xl border border-slate-200 bg-white p-3 flex flex-col md:flex-row md:items-center gap-3">
            <div className="shrink-0 flex items-center"><PartnerLogo provider={p} size="lg" framed /></div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-bold text-slate-800">{p.name}</div>
              <input
                value={p.description}
                disabled={readOnly}
                onChange={(e) => update(p.id, { description: e.target.value })}
                className="mt-1 w-full text-xs px-2 py-1.5 border border-slate-200 rounded-lg disabled:bg-slate-50"
              />
              {message?.id === p.id && <p className={`mt-1 text-[11px] font-semibold ${message.tone === "error" ? "text-rose-600" : "text-emerald-700"}`}>{message.text}</p>}
            </div>
            {!readOnly && (
              <div className="flex items-center gap-1.5 shrink-0">
                <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 border border-indigo-100 px-2.5 py-1.5 rounded-lg cursor-pointer">
                  {uploading === p.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
                  {p.logoUrl ? "Replace logo" : "Upload logo"}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={Boolean(uploading) || saving} onChange={(e) => { void uploadLogo(p.id, e.target.files?.[0]); e.target.value = ""; }} />
                </label>
                {p.logoUrl && (
                  <button type="button" onClick={() => { if (confirm(`Remove the ${p.name} logo? Plans will show its name instead, including shared links.`)) void saveLogo(p.id, ""); }} disabled={saving} className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer" aria-label={`Remove ${p.name} logo`}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {message && !message.id && <p className={`text-xs ${message.tone === "error" ? "text-rose-600" : "text-emerald-700"}`}>{message.text}</p>}
      {!readOnly && (
        <div className="flex items-center justify-end gap-2">
          {dirty && <span className="mr-auto text-[11px] font-semibold text-amber-700">Unsaved description changes</span>}
          {dirty && <button type="button" onClick={load} className="text-xs font-semibold text-slate-600 hover:bg-slate-100 px-3 py-1.5 rounded-lg cursor-pointer">Discard</button>}
          <button type="button" onClick={save} disabled={!dirty || saving} className="inline-flex items-center gap-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 px-4 py-2 rounded-lg cursor-pointer disabled:cursor-not-allowed">
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save data partners
          </button>
        </div>
      )}
    </div>
  );
}
