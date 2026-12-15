import React from "react";
import { ExternalLink, Loader2, X } from "lucide-react";
import * as api from "../api/client";
import { fileExtension, type ResearchDataset, type ResearchFact } from "../research/partnerData";
import { isSpreadsheet, isTextDocument, pageOf, type SourceView } from "../research/factReview";

// The partner's own file beside the figure being reviewed: a PDF at its page, an image, the sheet
// with the number highlighted, or a write-up's text. Where the figure came from is text the AI
// wrote, so when it names no page or the wrong sheet the file still opens and says so.

const IMAGE_TYPES = new Set(["png", "jpg", "jpeg", "webp"]);

export function FigureSourcePanel({ dataset, fact, onClose }: { dataset: ResearchDataset; fact: ResearchFact; onClose: () => void }) {
  const file = dataset.files.find((f) => f.fileName === fact.fileName) ?? (dataset.files.length === 1 ? dataset.files[0] : undefined);
  const name = file?.fileName ?? "";
  const asRows = isSpreadsheet(name) || isTextDocument(name);
  const isPdf = fileExtension(name) === "pdf";
  const isImage = IMAGE_TYPES.has(fileExtension(name));
  const page = isPdf ? pageOf(fact.location) : null;

  const [blobUrl, setBlobUrl] = React.useState<string | null>(null);
  const [view, setView] = React.useState<SourceView | null>(null);
  const [sheet, setSheet] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const scroller = React.useRef<HTMLDivElement>(null);
  const firstHit = React.useRef<HTMLTableCellElement>(null);

  // One download per file: moving between its figures only changes the page.
  React.useEffect(() => {
    if (!file || !(isPdf || isImage)) return;
    let cancelled = false;
    let url: string | null = null;
    setBlobUrl(null);
    setError(null);
    api.researchFileUrl(dataset.id, file.id)
      .then((u) => {
        url = u;
        if (cancelled) URL.revokeObjectURL(u);
        else setBlobUrl(u);
      })
      .catch((err) => !cancelled && setError(err?.message || "This file could not be opened."));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [dataset.id, file?.id, isPdf, isImage]);

  // A sheet chosen for one figure is not where the next one is.
  React.useEffect(() => setSheet(""), [fact.id]);

  React.useEffect(() => {
    if (!file || !asRows) return;
    let cancelled = false;
    setError(null);
    // Typing a correction changes the figure with every key.
    const timer = setTimeout(() => {
      api.viewResearchSource(dataset.id, file.id, { location: fact.location, figure: fact.figure, sheet })
        .then((v) => !cancelled && setView(v))
        .catch((err) => { if (!cancelled) { setView(null); setError(err?.message || "This file could not be opened."); } });
    }, 150);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [dataset.id, file?.id, asRows, fact.location, fact.figure, sheet]);

  // Scrolled by hand: scrollIntoView would move the list of figures as well.
  React.useLayoutEffect(() => {
    const box = scroller.current;
    const cell = firstHit.current;
    if (!box) return;
    if (!cell) { box.scrollTo(0, 0); return; }
    const [b, c] = [box.getBoundingClientRect(), cell.getBoundingClientRect()];
    box.scrollTo(box.scrollLeft + c.left - b.left - b.width / 2, box.scrollTop + c.top - b.top - b.height / 2);
  }, [view]);

  const hits = new Set((view?.hits ?? []).map(([r, c]) => `${r}:${c}`));
  const firstKey = view?.hits[0] ? `${view.hits[0][0]}:${view.hits[0][1]}` : "";
  const columns = Math.max(0, ...(view?.rows ?? []).map((r) => r.length));
  const note = !file || error ? null
    : isPdf && !page ? "No page was recorded for this figure, so the file opens at the start."
    : asRows && view && view.hits.length === 0
      ? view.foundIn.length > 0 ? `${fact.figure || "This figure"} is not on this sheet. It is on: ${view.foundIn.join(", ")}.` : `${fact.figure || "This figure"} was not found in this file.`
      : null;

  return (
    <div className="flex flex-col h-full rounded-xl border border-slate-200 bg-white overflow-hidden" data-source-panel>
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-100 bg-slate-50">
        <div className="min-w-0">
          <div className="text-[11px] font-bold text-slate-800 truncate" title={name}>{name || fact.fileName || "Source"}</div>
          <div className="text-[10px] text-slate-500 truncate">{fact.location || "No location recorded"}</div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {file && <button type="button" onClick={() => api.openResearchFile(dataset.id, file.id).catch((err) => setError(err?.message))} className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 px-2 py-1 rounded-lg cursor-pointer"><ExternalLink className="w-3 h-3" /> Open</button>}
          <button type="button" onClick={onClose} aria-label="Close source" className="w-6 h-6 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-200 cursor-pointer"><X className="w-3.5 h-3.5" /></button>
        </div>
      </div>
      {asRows && view && view.sheets.length > 1 && (
        <div className="px-3 py-1.5 border-b border-slate-100">
          <select value={view.sheet} onChange={(e) => setSheet(e.target.value)} aria-label="Sheet" className="max-w-full text-[11px] px-1.5 py-1 border border-slate-200 rounded-md bg-white cursor-pointer">
            {view.sheets.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      )}
      {note && <p className="px-3 py-1.5 text-[11px] text-amber-800 bg-amber-50 border-b border-amber-100">{note}</p>}
      <div ref={scroller} className="flex-1 min-h-0 overflow-auto">
        {!file && <p className="p-4 text-xs text-slate-500">The file this figure came from is not in this upload.</p>}
        {error && <p className="p-4 text-xs text-rose-700">{error}</p>}
        {file && !error && !asRows && !isPdf && !isImage && <p className="p-4 text-xs text-slate-500">This type of file cannot be shown here. Open it to check the figure{fact.location ? ` at ${fact.location}` : ""}.</p>}
        {file && !error && ((asRows && !view) || ((isPdf || isImage) && !blobUrl)) && <div className="p-4 flex items-center gap-2 text-xs text-slate-400"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Opening…</div>}
        {/* Keyed by page: changing only the # of an open PDF does not move it. */}
        {isPdf && blobUrl && <iframe key={page ?? 0} src={`${blobUrl}#page=${page ?? 1}&view=FitH`} title={`${name}, page ${page ?? 1}`} className="w-full h-full border-0" />}
        {isImage && blobUrl && <img src={blobUrl} alt={name} className="w-full h-auto" />}
        {asRows && view && !error && (
          <table className="text-[11px] border-collapse">
            <tbody>
              {view.rows.map((row, r) => (
                <tr key={r}>
                  {view.kind === "table" && <th className="sticky left-0 bg-slate-50 border border-slate-200 px-1.5 py-0.5 text-[10px] font-normal text-slate-400 text-right">{view.firstRow + r}</th>}
                  {Array.from({ length: columns }, (_, c) => {
                    const key = `${r}:${c}`;
                    return (
                      <td
                        key={c}
                        ref={key === firstKey ? firstHit : undefined}
                        data-hit={hits.has(key) || undefined}
                        className={`px-2 ${view.kind === "table" ? "py-0.5 border border-slate-200 max-w-[260px] truncate" : "py-1.5 leading-relaxed"} ${hits.has(key) ? "bg-amber-200 font-bold text-slate-900" : "text-slate-600"}`}
                        title={view.kind === "table" ? row[c] ?? undefined : undefined}
                      >
                        {row[c] ?? ""}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {asRows && view && view.totalRows > view.rows.length && <p className="px-3 py-2 text-[10px] text-slate-400">Rows {view.firstRow}–{view.firstRow + view.rows.length - 1} of {view.totalRows}. Open the file to see the rest.</p>}
      </div>
    </div>
  );
}
