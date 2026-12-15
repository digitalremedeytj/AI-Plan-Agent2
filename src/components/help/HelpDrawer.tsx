import React from "react";
import { CircleHelp, X } from "lucide-react";
import { PARTNER_RESEARCH_TOPICS, PartnerResearchGuide } from "./PartnerResearchGuide";
import type { HelpGuide } from "./helpParts";

// How to use the app, for the sales and planning teams. It opens like Settings. Each tab is one
// guide: to add one, write its component and topics beside PartnerResearchGuide and list it here.

const GUIDES: HelpGuide[] = [
  { id: "partner-research", label: "Partner Research", topics: PARTNER_RESEARCH_TOPICS, Content: PartnerResearchGuide },
];

export function HelpDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [guideId, setGuideId] = React.useState(GUIDES[0].id);
  const [topic, setTopic] = React.useState("");
  const scroller = React.useRef<HTMLDivElement>(null);
  const closeButton = React.useRef<HTMLButtonElement>(null);
  const guide = GUIDES.find((g) => g.id === guideId) ?? GUIDES[0];

  const close = React.useRef(onClose);
  close.current = onClose;
  React.useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); opener?.focus?.(); };
  }, [open]);

  if (!open) return null;

  const goTo = (id: string) => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    scroller.current?.querySelector(`#help-${id}`)?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  };
  // The topic being read is the last one whose heading has passed the top of the window.
  const onScroll = () => {
    const box = scroller.current;
    if (!box) return;
    const top = box.getBoundingClientRect().top + 80;
    const atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 4;
    const passed = guide.topics.filter((t) => (box.querySelector(`#help-${t.id}`)?.getBoundingClientRect().top ?? Infinity) <= top);
    setTopic((atEnd ? guide.topics[guide.topics.length - 1] : passed[passed.length - 1])?.id ?? "");
  };
  const current = topic || guide.topics[0].id;

  return (
    <div className="fixed inset-0 z-[100] flex justify-end" role="dialog" aria-modal="true" aria-label="Help">
      <button type="button" tabIndex={-1} className="absolute inset-0 bg-slate-950/40 backdrop-blur-xs transition-opacity" aria-label="Close help" onClick={onClose} />
      <aside className="relative flex h-full w-full max-w-5xl flex-col bg-white shadow-2xl animate-in slide-in-from-right duration-200">
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4 md:px-7 bg-white">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-indigo-50 p-2.5 text-indigo-700"><CircleHelp className="h-5 w-5" /></div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Help</h2>
              <p className="text-xs text-slate-500">How to use AI Plan Agent, for sales and planning</p>
            </div>
          </div>
          <button ref={closeButton} type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors cursor-pointer" aria-label="Close help">
            <X className="h-5 w-5" />
          </button>
        </header>

        <nav className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50/80 px-4 py-2 md:px-7" aria-label="Guides">
          {GUIDES.map((g) => (
            <button
              key={g.id}
              type="button"
              aria-current={g.id === guide.id ? "page" : undefined}
              onClick={() => { setGuideId(g.id); setTopic(""); scroller.current?.scrollTo(0, 0); }}
              className={`whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-bold transition-all cursor-pointer ${g.id === guide.id ? "bg-white text-indigo-700 shadow-sm ring-1 ring-slate-200" : "text-slate-600 hover:bg-white/60"}`}
            >
              {g.label}
            </button>
          ))}
        </nav>

        <div className="flex min-h-0 flex-1">
          <nav className="hidden w-56 shrink-0 overflow-y-auto border-r border-slate-100 p-4 md:block" aria-label="In this guide">
            <p className="px-2.5 pb-2 text-[11px] font-semibold text-slate-500">In this guide</p>
            <ul className="space-y-0.5">
              {guide.topics.map((t) => (
                <li key={t.id}>
                  <button type="button" onClick={() => goTo(t.id)} aria-current={current === t.id ? "location" : undefined} className={`w-full rounded-lg px-2.5 py-1.5 text-left text-xs cursor-pointer ${current === t.id ? "bg-indigo-50 font-bold text-indigo-700" : "font-medium text-slate-600 hover:bg-slate-50"}`}>
                    {t.title}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <div ref={scroller} onScroll={onScroll} className="min-w-0 flex-1 overflow-y-auto px-5 py-6 md:px-8">
            <div className="mx-auto max-w-3xl pb-10"><guide.Content goTo={goTo} /></div>
          </div>
        </div>
      </aside>
    </div>
  );
}
