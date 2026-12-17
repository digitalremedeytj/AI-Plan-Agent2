import React from "react";
import type { UnmatchedFigures } from "../research/partnerMatch";

// Approved figures a plan was not given because they help no part of it, by reason. Planners only. One
// figure stands for each group: the reason is what they need, and the library has the rest.

export const unmatchedCount = (unmatched: UnmatchedFigures[]) => unmatched.reduce((sum, u) => sum + u.count, 0);

export function UnmatchedList({ unmatched }: { unmatched: UnmatchedFigures[] }) {
  return (
    <ul className="mt-2 max-h-60 overflow-y-auto space-y-1.5">
      {unmatched.map((u, i) => (
        <li key={i} className="text-xs leading-snug text-slate-600">
          {u.why || "Does not relate to this brief."}
          <span className="block text-[10px] text-slate-500">
            <span className="font-semibold">{u.credit}</span> · {u.count === 1 ? "1 figure" : `${u.count} figures, such as`}: {u.example}
          </span>
        </li>
      ))}
    </ul>
  );
}
