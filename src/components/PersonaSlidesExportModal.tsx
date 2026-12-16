import type { AudienceProfile } from "../types";
import { personaSlideFileName, personaSlides, slidePersonas } from "../research/personaSlides";
import { PersonaSlide } from "./PersonaSlides";
import { SlideExportModal } from "./SlideExportModal";

// Export the personas as presentation slides. Offered on share links too: nothing leaves the browser.

interface Props {
  profile: AudienceProfile;
  advertiserName: string;
  /** The plan came from an RFP or media plan, so personas are tagged with where they came from. */
  uploadedPlan: boolean;
  /** For planners: the plan's summaries are out of date, and "Update summaries" would help. */
  updateFirst: boolean;
  isShareView: boolean;
  onClose: () => void;
  onExported: (format: string) => void;
}

const loadPhoto = (src: string) => new Promise<void>((resolve) => {
  const img = new Image();
  img.onload = img.onerror = () => resolve();
  img.src = src;
});

export function PersonaSlidesExportModal({ profile, advertiserName, uploadedPlan, updateFirst, isShareView, onClose, onExported }: Props) {
  const personas = slidePersonas(profile, { uploadedPlan });
  const left = isShareView ? 0 : (profile.personas ?? []).length - personas.length;
  const notices = isShareView ? [] : [
    updateFirst && "Some summaries are out of date. Close this and click Update summaries first for the best slides.",
    left > 0 && personas.length > 0 && `${left === 1 ? "1 persona is" : `${left} personas are`} hidden from clients and left out.`,
  ].filter(Boolean);
  return (
    <SlideExportModal
      title="Persona slides"
      subtitle="The personas as clients see them, ready to drop into a deck."
      note="Made from the plan as it is now, word for word. Anything hidden from clients is left out."
      empty="The personas are hidden from clients, so there is nothing to export."
      notice={notices.length > 0 && <div className="w-full max-w-[760px] space-y-1 text-xs text-amber-800">{notices.map((n) => <p key={String(n)}>{n}</p>)}</div>}
      specs={personaSlides(personas)}
      render={(kind, size) => <PersonaSlide kind={kind} personas={personas} {...size} />}
      prepare={() => Promise.all(personas.flatMap((p) => (p.photo ? [loadPhoto(p.photo)] : [])))}
      fileName={(kind, ext) => personaSlideFileName(advertiserName, personas, kind, ext)}
      onClose={onClose}
      onExported={(what, kind) => onExported(what === "pdf" ? "personas_pdf" : `personas_${what}_${kind?.startsWith("all-") ? "all" : "one"}`)}
    />
  );
}
