import React from "react";
import { Globe, ShoppingCart, Tv, User } from "lucide-react";
import { MAX_SEGMENTS, TOP_SEGMENTS, personasOnSlide, type PersonaSlideKind, type SlidePersona, type SlideProof } from "../research/personaSlides";
import { SLIDE, card, eyebrow, headline } from "./DataPartnersSlides";

// The persona slides, drawn as layout and captured to PNG or PDF in the Data Partners slides' design:
// a white canvas holding only cards, with no title, footer or company logo, which the deck supplies.
// Inline styles throughout: the capture reads computed styles and must not depend on Tailwind.

interface Props {
  kind: PersonaSlideKind;
  personas: SlidePersona[];
  width: number;
  height: number;
}

/**
 * Words are never cut to fit: a planner can write as much as they like on a card, so the type gets
 * smaller until it all fits. Everything on the slide shrinks together and stays one size.
 */
function useFit(ref: React.RefObject<HTMLDivElement | null>, content: unknown): number {
  const [scale, setScale] = React.useState(1);
  const [fontReady, setFontReady] = React.useState(false);
  const key = `${JSON.stringify(content)}|${fontReady}`;
  const measured = React.useRef(key);
  React.useEffect(() => {
    let live = true;
    // Measured in the fallback font, the fit would be wrong once Lexend arrives.
    Promise.all(["400", "600", "700"].map((w) => document.fonts.load(`${w} 24px Lexend`))).catch(() => undefined).then(() => { if (live) setFontReady(true); });
    return () => { live = false; };
  }, []);
  React.useLayoutEffect(() => {
    if (measured.current !== key) {
      measured.current = key;
      if (scale !== 1) { setScale(1); return; }
    }
    const el = ref.current;
    if (el && scale > 0.5 && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)) setScale((s) => s - 0.04);
  }, [key, scale, ref]);
  return scale;
}

export function PersonaSlide({ kind, personas, width, height }: Props) {
  const ref = React.useRef<HTMLDivElement>(null);
  const shown = personasOnSlide(personas, kind);
  const t = useFit(ref, shown);
  return (
    <div style={{ width, height, boxSizing: "border-box", padding: 56, background: SLIDE.canvas, fontFamily: SLIDE.font, color: SLIDE.ink }}>
      <div ref={ref} style={{ width: "100%", height: "100%", overflow: "hidden", boxSizing: "border-box" }}>
        {kind.startsWith("all-") ? <AllPersonas personas={shown} t={t} /> : shown[0] && <OnePersona persona={shown[0]} t={t} />}
      </div>
    </div>
  );
}

const body = (size: number, color: string = SLIDE.ink): React.CSSProperties => ({ margin: 0, fontSize: size, lineHeight: 1.45, color });

/** A background, since the capture cannot crop an image with object-fit. */
function Photo({ persona, style }: { persona: SlidePersona; style: React.CSSProperties }) {
  return persona.photo
    ? <div role="img" aria-label={persona.name} style={{ ...style, backgroundImage: `url("${persona.photo}")`, backgroundSize: "cover", backgroundPosition: "center 20%", backgroundRepeat: "no-repeat" }} />
    : <div style={{ ...style, background: "#D5ECEA", display: "flex", alignItems: "center", justifyContent: "center" }}><User width={72} height={72} color={SLIDE.teal} strokeWidth={1.5} /></div>;
}

function Chips({ names, max, size }: { names: string[]; max: number; size: number }) {
  // One more name takes the room "+1 more" would.
  const shown = names.length === max + 1 ? names : names.slice(0, max);
  const chip: React.CSSProperties = { display: "inline-block", fontSize: size, lineHeight: 1.3, fontWeight: 400, borderRadius: 999, padding: `${size * 0.3}px ${size * 0.75}px`, background: "#ECEBFD", color: "#3B34A8" };
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: size * 0.45 }}>
      {shown.map((name) => <span key={name} style={chip}>{name}</span>)}
      {shown.length < names.length && <span style={{ ...chip, background: "transparent", color: SLIDE.muted, padding: `${size * 0.3}px 0` }}>+{names.length - shown.length} more</span>}
    </div>
  );
}

function Part({ title, text, t }: { title: string; text: string; t: number }) {
  return (
    <div>
      <div style={{ ...eyebrow(t), marginBottom: 8 * t }}>{title}</div>
      <p style={body(20 * t)}>{text}</p>
    </div>
  );
}

// Each card's parts share rows with its neighbours' (subgrid), so the same heading sits at the same
// height on every card however long the names and summaries are.
function AllPersonas({ personas, t }: { personas: SlidePersona[]; t: number }) {
  const has = { drives: personas.some((p) => p.drives || p.about), reach: personas.some((p) => p.reach), segments: personas.some((p) => p.segments.length > 0) };
  const rows = 2 + Number(has.drives) + Number(has.reach) + Number(has.segments);
  const wide = personas.length <= 2;
  return (
    <div style={{ minHeight: "100%", display: "grid", gridTemplateColumns: `repeat(${personas.length}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows - 1}, auto) 1fr`, columnGap: 24 }}>
      {personas.map((p, i) => (
        <div key={i} style={{ ...card(1, { padding: wide ? 40 : 26 }), display: "grid", gridTemplateRows: "subgrid", gridRow: `span ${rows}`, rowGap: 24 * t, minWidth: 0 }}>
          <div style={{ textAlign: "center" }}>
            <Photo persona={p} style={{ width: 176, height: 176, borderRadius: "50%", margin: "0 auto" }} />
            {personas.some((x) => x.tag) && <div style={{ ...eyebrow(t), marginTop: 16, minHeight: 18 * t }}>{p.tag}</div>}
            <h3 style={{ ...headline(t, 29), lineHeight: 1.15, marginTop: personas.some((x) => x.tag) ? 8 : 18 }}>{p.name}</h3>
          </div>
          <div style={{ ...body(17 * t, SLIDE.body), textAlign: "center", borderTop: `1px solid ${SLIDE.border}`, borderBottom: `1px solid ${SLIDE.border}`, padding: `${12 * t}px 0` }}>
            <div><b style={{ fontWeight: 600, color: SLIDE.ink }}>{p.age}</b>{p.age && p.gender ? " · " : ""}{p.gender}</div>
            {p.income && <div>{p.income} household income</div>}
          </div>
          {has.drives && <div>{p.drives ? <Part title="What drives them" text={p.drives} t={t} /> : p.about ? <Part title="Who they are" text={p.about} t={t} /> : null}</div>}
          {has.reach && <div>{p.reach && <Part title="How this plan reaches them" text={p.reach} t={t} />}</div>}
          {has.segments && (
            <div>
              {p.segments.length > 0 && <><div style={{ ...eyebrow(t), marginBottom: 10 * t }}>Top segments</div><Chips names={p.segments} max={TOP_SEGMENTS} size={16 * t} /></>}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function OnePersona({ persona: p, t }: { persona: SlidePersona; t: number }) {
  const summary = [["What drives them", p.drives], ["Who they are", p.about], ["How this plan reaches them", p.reach]].filter((s): s is [string, string] => Boolean(s[1]));
  const habits = ([[Tv, "Watch", p.watch], [Globe, "Browse", p.browse], [ShoppingCart, "Buy", p.buy]] as const).filter(([, , text]) => text);
  const facts = [["Age", p.age], ["Gender", p.gender], ["Household income", p.income]].filter(([, v]) => v);
  return (
    <div style={{ minHeight: "100%", height: "100%", display: "flex", gap: 28 }}>
      <div style={{ ...card(1, { padding: 28 }), width: "32%", flexShrink: 0, display: "flex", flexDirection: "column", gap: 24 }}>
        <Photo persona={p} style={{ width: "100%", flex: "1 1 0", minHeight: 280, borderRadius: 16 }} />
        <div style={{ flexShrink: 0 }}>
          {p.tag && <div style={{ ...eyebrow(t), marginBottom: 10 * t }}>{p.tag}</div>}
          <h3 style={{ ...headline(t, 40), lineHeight: 1.12 }}>{p.name}</h3>
        </div>
        <div style={{ flexShrink: 0, borderTop: `1px solid ${SLIDE.border}`, paddingTop: 18 * t, display: "flex", flexDirection: "column", gap: 6 * t }}>
          {facts.map(([label, value]) => (
            <div key={label} style={{ display: "flex", justifyContent: "space-between", gap: 16, fontSize: 18 * t, lineHeight: 1.4 }}>
              <span style={{ color: SLIDE.muted, flexShrink: 0 }}>{label}</span><span style={{ fontWeight: 600, textAlign: "right" }}>{value}</span>
            </div>
          ))}
        </div>
        {p.segments.length > 0 && (
          <div style={{ flexShrink: 0 }}>
            <div style={{ ...eyebrow(t), marginBottom: 12 * t }}>Segments to target</div>
            <Chips names={p.segments} max={MAX_SEGMENTS} size={16 * t} />
          </div>
        )}
      </div>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 24 }}>
        {summary.length > 0 && (
          <div style={{ flex: "1 0 auto", display: "flex", gap: 24 }}>
            {summary.map(([title, text]) => (
              <div key={title} style={{ flex: "1 1 0", minWidth: 0, background: SLIDE.deep, borderRadius: 20, padding: 32, boxSizing: "border-box" }}>
                <div style={{ ...eyebrow(t, SLIDE.lime), marginBottom: 14 * t }}>{title}</div>
                <p style={body(26 * t, "#FFFFFF")}>{text}</p>
              </div>
            ))}
          </div>
        )}
        {habits.length > 0 && (
          <div style={{ flex: "1 0 auto", display: "flex", gap: 24 }}>
            {habits.map(([Icon, title, text]) => (
              <div key={title} style={{ ...card(1, { padding: 28 }), flex: "1 1 0", minWidth: 0 }}>
                <Icon width={30} height={30} color={SLIDE.teal} strokeWidth={1.75} />
                <div style={{ ...eyebrow(t), margin: `${12 * t}px 0 ${8 * t}px` }}>{title}</div>
                <p style={body(23 * t)}>{text}</p>
              </div>
            ))}
          </div>
        )}
        {p.proof.length > 0 && (
          <div style={{ flexShrink: 0, display: "flex", gap: 24 }}>
            {p.proof.map((proof) => <Proof key={proof.id} proof={proof} t={t} />)}
          </div>
        )}
      </div>
    </div>
  );
}

function Proof({ proof, t }: { proof: SlideProof; t: number }) {
  return (
    <div style={{ flex: "1 1 0", minWidth: 0, background: proof.context ? "#F6F7F9" : "#EEF9F4", borderLeft: `6px solid ${proof.context ? "#CBD5E1" : SLIDE.teal}`, padding: "24px 28px", boxSizing: "border-box" }}>
      <div style={{ ...eyebrow(t), marginBottom: 8 * t }}>{proof.label}</div>
      <p style={body(21 * t)}>{proof.sentence}</p>
      <div style={{ display: "flex", alignItems: "baseline", flexWrap: "wrap", columnGap: 14, marginTop: 8 * t }}>
        <span style={{ fontSize: 32 * t, fontWeight: 700, lineHeight: 1.2, letterSpacing: "-0.02em" }}>{proof.display}</span>
        {proof.detail && <span style={{ fontSize: 17 * t, lineHeight: 1.4, color: SLIDE.muted }}>{proof.detail}</span>}
      </div>
    </div>
  );
}
