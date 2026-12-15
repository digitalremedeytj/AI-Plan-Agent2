import React from "react";
import { Tag, X } from "lucide-react";
import {
  DATASET_AUDIENCES,
  DATASET_AUDIENCE_LABELS,
  DATA_TYPE_TAGS,
  MAX_DATASET_VERTICALS,
  MAX_TAGS,
  audienceOf,
  normalizeTags,
  verticalName,
  type DatasetAudience,
  type DatasetLabels,
  type Vertical,
} from "../research/datasetLabels";

// The controls that label partner research: who it is for, its verticals and its tags. Shared by the
// library's review page, its "Suggest labels" pass and the brief.

const AUDIENCE_HELP: Record<DatasetAudience, string> = {
  advertiser: "Never suggested for anyone else.",
  vertical: "Suggested to others in its verticals when the topic or market fits too.",
  any: "Suggested to any brief it fits on topic or market.",
};

const CHIP = "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold";

function Chip({ label, onRemove, tone = "indigo" }: { label: string; onRemove?: () => void; tone?: "indigo" | "slate"; key?: React.Key }) {
  return (
    <span className={`${CHIP} ${tone === "indigo" ? "bg-indigo-50 text-indigo-700 border-indigo-100" : "bg-slate-100 text-slate-600 border-slate-200"}`}>
      {label}
      {onRemove && <button type="button" onClick={onRemove} aria-label={`Remove ${label}`} className="text-current opacity-60 hover:opacity-100 cursor-pointer"><X className="w-3 h-3" /></button>}
    </span>
  );
}

export function VerticalPicker({ value, onChange, verticals, max, compact }: { value: string[]; onChange: (ids: string[]) => void; verticals: Vertical[]; max: number; compact?: boolean }) {
  const available = verticals.filter((v) => !v.retired && !value.includes(v.id));
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((id) => <Chip key={id} label={verticalName(id, verticals)} onRemove={() => onChange(value.filter((v) => v !== id))} />)}
      {value.length < max && (
        <select value="" onChange={(e) => e.target.value && onChange([...value, e.target.value])} aria-label="Add a vertical" className={`text-[11px] border border-slate-200 rounded-md bg-white px-1.5 py-1 text-slate-600 cursor-pointer ${compact ? "max-w-[170px]" : ""}`}>
          <option value="">{value.length ? "Add another…" : "Choose a vertical…"}</option>
          {available.map((v) => <option key={v.id} value={v.id} title={v.hint}>{v.name}</option>)}
        </select>
      )}
    </div>
  );
}

export function TagPicker({ value, onChange, known, max = MAX_TAGS }: { value: string[]; onChange: (tags: string[]) => void; known: string[]; max?: number }) {
  const [text, setText] = React.useState("");
  const listId = React.useId();
  const add = (raw: string) => {
    const next = normalizeTags([...value, ...raw.split(",")], max);
    if (next.length !== value.length) onChange(next);
    setText("");
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((tag) => <Chip key={tag} label={tag} tone={DATA_TYPE_TAGS.includes(tag) ? "slate" : "indigo"} onRemove={() => onChange(value.filter((t) => t !== tag))} />)}
      {value.length < max && (
        <span className="inline-flex items-center gap-1 border border-slate-200 rounded-md bg-white px-1.5 py-1">
          <Tag className="w-3 h-3 text-slate-400" />
          <input
            value={text}
            list={listId}
            onChange={(e) => {
              // Choosing from the list arrives as a change, not a key press.
              if (known.includes(e.target.value) && (e.nativeEvent as InputEvent).inputType !== "insertText") add(e.target.value);
              else setText(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(text); }
              else if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1));
            }}
            onBlur={() => text.trim() && add(text)}
            placeholder="Add a tag"
            aria-label="Add a tag"
            className="w-24 text-[11px] normal-case tracking-normal font-normal focus:outline-hidden"
          />
          <datalist id={listId}>{known.filter((t) => !value.includes(t)).map((t) => <option key={t} value={t} />)}</datalist>
        </span>
      )}
    </div>
  );
}

export function DatasetLabelFields({ value, advertiserName, onChange, verticals, knownTags }: {
  value: DatasetLabels;
  advertiserName: string;
  onChange: (labels: DatasetLabels) => void;
  verticals: Vertical[];
  knownTags: string[];
}) {
  const audience = audienceOf({ ...value, advertiserName });
  const heading = "text-[10px] font-semibold text-slate-500 uppercase tracking-wider";
  return (
    <div className="space-y-2.5">
      <div>
        <div className={heading}>Who it's for</div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Who it's for">
          {DATASET_AUDIENCES.map((a) => {
            const blocked = a === "advertiser" && !advertiserName.trim();
            return (
              <button
                key={a}
                type="button"
                role="radio"
                aria-checked={audience === a}
                disabled={blocked}
                title={blocked ? "Add the advertiser it was prepared for first." : AUDIENCE_HELP[a]}
                onClick={() => onChange({ ...value, audience: a })}
                className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${audience === a ? "bg-indigo-600 border-indigo-600 text-white" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
              >
                {a === "advertiser" && advertiserName.trim() ? `${advertiserName.trim()} only` : DATASET_AUDIENCE_LABELS[a]}
              </button>
            );
          })}
          <span className="text-[11px] text-slate-400">{audience ? AUDIENCE_HELP[audience] : "Not chosen yet."}</span>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        <div>
          <div className={`${heading} mb-1`}>Verticals</div>
          <VerticalPicker value={value.verticals ?? []} onChange={(ids) => onChange({ ...value, verticals: ids })} verticals={verticals} max={MAX_DATASET_VERTICALS} />
        </div>
        <div>
          <div className={`${heading} mb-1`}>Tags</div>
          <TagPicker value={value.tags ?? []} onChange={(tags) => onChange({ ...value, tags })} known={knownTags} />
        </div>
      </div>
    </div>
  );
}

/** Who a dataset is for and its verticals, as read in a list. */
export function LabelSummary({ dataset, verticals }: { dataset: DatasetLabels & { advertiserName: string; labelsConfirmedAt?: string }; verticals: Vertical[] }) {
  const audience = audienceOf(dataset);
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
      {dataset.labelsConfirmedAt && audience
        ? <span className="px-1.5 py-0.5 rounded border border-slate-200 bg-white text-slate-600 font-semibold">{DATASET_AUDIENCE_LABELS[audience]}</span>
        : <span className="px-1.5 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-700 font-semibold">Needs labels</span>}
      {(dataset.verticals ?? []).map((id) => <span key={id} className="px-1.5 py-0.5 rounded border border-indigo-100 bg-indigo-50 text-indigo-700 font-semibold">{verticalName(id, verticals)}</span>)}
    </div>
  );
}
