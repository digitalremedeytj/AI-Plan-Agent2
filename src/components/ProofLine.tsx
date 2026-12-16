import React from "react";
import { Check, ChevronDown, Eye, EyeOff, Pencil, X } from "lucide-react";
import { captionBeside } from "../research/partnerHighlights";
import { sentenceProblem, type PartnerProof, type PlacedProof, type ProofFigure } from "../research/partnerProof";
import type { ResearchFact } from "../research/partnerData";

// The partner figure behind one part of the plan, beside it. A client reads it; a planner can also
// reword, hide or remove it, and is told when the words it backs up have changed. The same line is
// used everywhere proof appears.

interface Props {
  proofs: PlacedProof[] | undefined;
  isShareView: boolean;
  /** Every proof is turned off for clients, from the Data Partners section. */
  allHidden?: boolean;
  /** Names what it backs up, where the line is not directly beside it. */
  label?: string;
  className?: string;
  /** Changes one proof, or removes it with null. Absent on a share link. */
  onChange?: (id: string, next: Partial<PartnerProof> | null) => void;
  /** Keeps a proof whose words changed. */
  onKeep?: (placed: PlacedProof) => void;
}

const tool = "inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-white hover:text-slate-700 cursor-pointer";

/** Drawn inside cards and rows that open on a click, so its own clicks stop here. */
const contained = { onClick: (e: React.MouseEvent) => e.stopPropagation(), onKeyDown: (e: React.KeyboardEvent) => e.stopPropagation() };

export function ProofLine({ proofs, isShareView, allHidden = false, label, className = "", onChange, onKeep }: Props) {
  const [open, setOpen] = React.useState(false);
  if (!proofs?.length) return null;
  const [first, ...rest] = proofs;
  // With the AI's sentence shown, the partner's own is worth being able to read; so is a second figure.
  const more = rest.length > 0 || first.proof.figures.length > 1 || Boolean(first.proof.sentence);
  return (
    <div {...contained} className={`cursor-default rounded-lg border-l-2 border-emerald-400 bg-emerald-50/60 px-3 py-2 text-left ${className}`}>
      {label && <div className="mb-0.5 text-[11px] font-bold text-slate-800">{label}</div>}
      <One placed={first} isShareView={isShareView} allHidden={allHidden} open={open} onChange={onChange} onKeep={onKeep} />
      {open && rest.map((p) => (
        <div key={p.proof.id} className="mt-2 border-t border-emerald-200/70 pt-2">
          <One placed={p} isShareView={isShareView} allHidden={allHidden} open onChange={onChange} onKeep={onKeep} />
        </div>
      ))}
      {more && (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="mt-1 inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-800 hover:underline cursor-pointer">
          {open ? "Less" : "More"} <ChevronDown className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
        </button>
      )}
    </div>
  );
}

function One({ placed, isShareView, allHidden, open, onChange, onKeep }: { placed: PlacedProof; open: boolean } & Pick<Props, "isShareView" | "allHidden" | "onChange" | "onKeep">) {
  const { proof, changed } = placed;
  const [draft, setDraft] = React.useState<string | null>(null);
  const [lead, ...others] = proof.figures;
  const shown = proof.sentence || lead.statement;
  const save = () => {
    const words = (draft ?? "").replace(/\s+/g, " ").trim();
    // Left as, or emptied back to, the partner's sentence, it stays theirs.
    const sentence = words === lead.statement ? "" : words;
    if (draft !== null && sentence !== proof.sentence) onChange?.(proof.id, { sentence, edited: true });
    setDraft(null);
  };
  const offForClients = proof.hidden || allHidden;
  const wording = !isShareView && proof.edited && proof.sentence ? wordingProblem(proof) : null;
  return (
    <div className={offForClients && !isShareView ? "opacity-50 hover:opacity-90 transition-opacity" : ""}>
      <div className="flex items-start justify-between gap-2">
        {draft !== null ? (
          <textarea
            autoFocus
            value={draft}
            maxLength={240}
            rows={2}
            aria-label="Proof sentence"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(); } if (e.key === "Escape") setDraft(null); }}
            className="min-w-0 flex-1 rounded-md border border-emerald-300 bg-white px-2 py-1 text-xs text-slate-800"
          />
        ) : (
          <p className="min-w-0 text-xs leading-snug text-slate-700"><span className="font-bold text-emerald-800">Supported by {proof.credit}:</span> {shown}</p>
        )}
        {onChange && !isShareView && (
          <div className="-mr-1.5 -mt-1 flex shrink-0">
            {draft !== null
              ? <button type="button" className={tool} onClick={save} aria-label="Save proof" title="Save"><Check className="h-3.5 w-3.5" /></button>
              : <button type="button" className={tool} onClick={() => setDraft(shown)} aria-label="Edit proof" title="Edit the words"><Pencil className="h-3 w-3" /></button>}
            <button type="button" className={tool} onClick={() => onChange(proof.id, { hidden: !proof.hidden })} aria-label={proof.hidden ? "Show proof to clients" : "Hide proof from clients"} title={proof.hidden ? "Hidden from clients. Click to show" : "Hide from clients"}>
              {proof.hidden ? <EyeOff className="h-3.5 w-3.5 text-amber-600" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
            <button type="button" className={tool} onClick={() => onChange(proof.id, null)} aria-label="Remove proof" title="Remove"><X className="h-3.5 w-3.5" /></button>
          </div>
        )}
      </div>
      <Figure figure={lead} sentence={shown} />
      {open && proof.sentence && <p className="mt-1 text-[11px] leading-snug text-slate-600">{lead.statement}</p>}
      {open && others.map((f) => (
        <div key={f.statement} className="mt-1.5">
          <p className="text-[11px] leading-snug text-slate-600">{f.statement}</p>
          <Figure figure={f} sentence={f.statement} />
        </div>
      ))}
      {!isShareView && changed && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-amber-800">
          <span>{changed}, so clients don't see this. Does it still fit?</span>
          {onKeep && <button type="button" onClick={() => onKeep(placed)} className="font-semibold underline cursor-pointer">Keep</button>}
          {onChange && <button type="button" onClick={() => onChange(proof.id, null)} className="font-semibold underline cursor-pointer">Remove</button>}
        </div>
      )}
      {!isShareView && (offForClients || proof.sizeUnknown || wording) && (
        <div className="mt-1 flex flex-wrap gap-x-2 text-[10px] text-slate-500">
          {offForClients && <span className="font-semibold text-amber-800">Hidden from clients</span>}
          {proof.sizeUnknown && <span>Group size not reported</span>}
          {wording && <span className="text-amber-800">Check the wording. {wording}.</span>}
        </div>
      )}
    </div>
  );
}

function Figure({ figure, sentence }: { figure: ProofFigure; sentence: string }) {
  return (
    <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-[11px] leading-snug text-slate-500">
      <span className="text-sm font-extrabold text-slate-900 tabular-nums">{figure.display}</span>
      {[figure.note, captionBeside(figure.caption, sentence)].filter(Boolean).map((part) => <span key={part}>· {part}</span>)}
    </p>
  );
}

/** The check the AI's words get, on a planner's. It warns and never blocks. */
function wordingProblem(proof: PartnerProof): string | null {
  const [lead] = proof.figures;
  const text = [lead.display, lead.note].filter(Boolean).join(" ");
  const share = lead.display.match(/^(\d+(?:\.\d+)?)%$/);
  const times = text.match(/(\d+(?:\.\d+)?)x average/);
  return sentenceProblem(proof.sentence, [{ statement: lead.statement, figure: text, measure: "other", geography: "", population: "" } as ResearchFact], {
    ...(share ? { share: Number(share[1]) } : {}),
    ...(times ? { index: Number(times[1]) * 100 } : {}),
  });
}
