import React from "react";
import type { Persona } from "../types";
import { clientReach, hasTwoPartSummary, reachProblem } from "../research/personaSummary";

// The end of an open persona card: what drives them and how this plan reaches them. A planner also
// sees, and a client does not, a sentence the plan has since outgrown. Older plans keep their paragraph.

export function PersonaSummary({ persona, profile, isShareView }: { persona: Persona; profile: unknown; isShareView: boolean }) {
  if (!hasTwoPartSummary(persona)) {
    return persona.narrative ? (
      <div className="text-xs text-slate-600 italic bg-slate-50/50 p-3 rounded-xl border border-slate-100/80 leading-relaxed">
        "{persona.narrative}"
      </div>
    ) : null;
  }
  // The share response has already left out what the plan no longer does.
  const problem = isShareView ? null : reachProblem(persona.reach, profile);
  const reach = isShareView || problem ? persona.reach : clientReach(persona, profile);
  return (
    <div className="space-y-2.5 rounded-xl border border-indigo-100/80 bg-indigo-50/30 p-3 text-xs leading-relaxed text-slate-700">
      {persona.narrative && <Part title="What drives them">{persona.narrative}</Part>}
      {reach && (
        <div>
          <div className={problem ? "opacity-50" : ""}><Part title="How this plan reaches them">{reach}</Part></div>
          {problem && <p className="mt-1 text-[11px] text-amber-800">Clients don't see this part. {problem}.</p>}
        </div>
      )}
    </div>
  );
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] font-semibold text-indigo-900">{title}</div>
      <p>{children}</p>
    </div>
  );
}
