import React from "react";
import * as api from "../api/client";
import { DEFAULT_VERTICALS, type Vertical } from "../research/datasetLabels";

// The brief's vertical and subject tags, which decide the partner research it is offered. Filled in
// from the advertiser's last plan or by the AI once the brief names someone; a planner's own choice
// is never overwritten. If the suggestion fails the fields stay empty: nothing waits on them.

export type VerticalsSource = "planner" | "advertiser" | "suggested";
export interface BriefLabels { verticals: string[]; tags: string[]; source: VerticalsSource | null }
const EMPTY: BriefLabels = { verticals: [], tags: [], source: null };
/** Long enough that typing a name or pasting a brief asks once, not per pause. */
const SETTLE_MS = 1800;

export function useBriefLabels({ enabled, advertiserName, url, text, refreshKey }: { enabled: boolean; advertiserName: string; url: string; text: string; refreshKey: number }) {
  const [labels, setLabels] = React.useState<BriefLabels>(EMPTY);
  const [verticals, setVerticals] = React.useState<Vertical[]>(DEFAULT_VERTICALS);
  const [loading, setLoading] = React.useState(false);
  const asked = React.useRef("");
  const source = React.useRef(labels.source);
  source.current = labels.source;

  React.useEffect(() => {
    if (enabled) api.getResearchVerticals().then((r) => setVerticals(r.verticals)).catch(() => {});
  }, [enabled, refreshKey]);

  const name = advertiserName.trim();
  const site = url.trim();
  const about = text.trim();
  // The advertiser decides the vertical; the description only when nobody is named, so that editing
  // it does not ask again.
  const key = name || site ? `${name.toLowerCase()}|${site.toLowerCase()}` : about.length >= 40 ? `|${about.slice(0, 200)}` : "";

  React.useEffect(() => {
    if (!enabled || !key || key === asked.current || source.current === "planner") return;
    let cancelled = false;
    const timer = setTimeout(() => {
      asked.current = key;
      setLoading(true);
      api.suggestBriefLabels({ advertiserName: name, url: site, text: about })
        .then((r) => { if (!cancelled && source.current !== "planner") setLabels({ verticals: r.verticals, tags: r.tags, source: r.verticals.length || r.tags.length ? r.source : null }); })
        .catch(() => {})
        .finally(() => { if (!cancelled) setLoading(false); });
    }, SETTLE_MS);
    return () => { cancelled = true; clearTimeout(timer); setLoading(false); };
    // `about` is read when the request is made; a change to it alone must not restart the wait.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, key]);

  const edit = React.useCallback((patch: Partial<Pick<BriefLabels, "verticals" | "tags">>) => setLabels((l) => ({ ...l, ...patch, source: "planner" })), []);
  const reset = React.useCallback(() => { asked.current = ""; setLabels(EMPTY); }, []);
  /** A suggestion belongs to the advertiser it was made for; a planner's own choice survives a corrected name. */
  const advertiserChanged = React.useCallback(() => setLabels((l) => (l.source === "planner" ? l : EMPTY)), []);
  const restore = React.useCallback((body: { verticals?: unknown; briefTags?: unknown; verticalsSource?: unknown; url?: string }, advertiser: string) => {
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
    const saved = list(body.verticals);
    // A saved answer is kept; a plan from before verticals is asked about like a new brief.
    asked.current = saved.length ? `${advertiser.trim().toLowerCase()}|${(body.url || "").trim().toLowerCase()}` : "";
    setLabels({ verticals: saved, tags: list(body.briefTags), source: saved.length ? ((["planner", "advertiser", "suggested"] as const).find((s) => s === body.verticalsSource) ?? "planner") : null });
  }, []);

  return { ...labels, options: verticals, loading, edit, reset, restore, advertiserChanged };
}
