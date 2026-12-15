import React from "react";
import { Lightbulb } from "lucide-react";

// The pieces every help guide is built from, so guides written later look like one set.

export interface HelpTopic { id: string; title: string }
export interface HelpGuide {
  id: string;
  label: string;
  topics: HelpTopic[];
  Content: React.ComponentType<{ goTo: (topicId: string) => void }>;
}

export function Topic({ id, title, intro, children }: { id: string; title: string; intro?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={`help-${id}`} className="scroll-mt-6 border-t border-slate-100 pt-8 mt-10 first:mt-0 first:border-0 first:pt-0">
      <h3 className="font-display text-xl font-bold text-slate-900 text-balance">{title}</h3>
      {intro && <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{intro}</p>}
      <div className="mt-4 space-y-5 text-sm leading-relaxed text-slate-700">{children}</div>
    </section>
  );
}

export function Subhead({ children }: { children: React.ReactNode }) {
  return <h4 className="text-sm font-bold text-slate-900">{children}</h4>;
}

export function Steps({ children }: { children: React.ReactNode }) {
  return (
    <ol className="space-y-3">
      {React.Children.toArray(children).map((child, i) => (
        <li key={i} className="flex gap-3">
          <span aria-hidden className="mt-px flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">{i + 1}</span>
          <div className="min-w-0 pt-0.5">{child}</div>
        </li>
      ))}
    </ol>
  );
}

/** The name of a button or field, exactly as it reads on screen. */
export function Ui({ children }: { children: React.ReactNode }) {
  return <span className="whitespace-nowrap rounded border border-slate-200 bg-slate-50 px-1.5 py-px text-[0.8125rem] font-semibold text-slate-800">{children}</span>;
}

/** A picture of part of the screen. Its numbers are invented, and it says so. */
export function Example({ caption, children }: { caption: React.ReactNode; children: React.ReactNode }) {
  return (
    <figure className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 sm:p-4">
      {children}
      <figcaption className="mt-3 text-xs text-slate-500"><span className="font-semibold text-slate-600">Example, with made-up numbers.</span> {caption}</figcaption>
    </figure>
  );
}

export function Tip({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-2.5 rounded-xl border border-indigo-100 bg-indigo-50/50 px-4 py-3 text-sm text-slate-700">
      <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" aria-hidden />
      <div>{children}</div>
    </div>
  );
}

export function Question({ ask, children }: { ask: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-xl border border-slate-200 px-4 py-3 open:bg-slate-50/60">
      <summary className="cursor-pointer text-sm font-semibold text-slate-800 marker:text-slate-400">{ask}</summary>
      <div className="mt-2 text-sm text-slate-600">{children}</div>
    </details>
  );
}
