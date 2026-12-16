import type { PartnerEvidence, PartnerProvider } from "../research/partnerData";
import { partnerSlideFileName, partnerSlides, type PartnerSlideKind } from "../research/partnerSlides";
import { DataPartnersSlide } from "./DataPartnersSlides";
import { SlideExportModal } from "./SlideExportModal";
import { prepareLogo } from "./useTrimmedLogo";

// Export the Data Partners section as presentation slides.

interface Props {
  /** With its highlights as a client sees them (clientHighlights). */
  evidence: PartnerEvidence;
  providers: Array<Pick<PartnerProvider, "id" | "name" | "logoUrl" | "color">>;
  hidden: { dataPartners: boolean; competitive: boolean; charts: boolean };
  advertiserName: string;
  initialKind?: PartnerSlideKind;
  onClose: () => void;
  /** For the usage log; the export never reaches the server. */
  onExported: (format: string) => void;
}

export function DataPartnersExportModal({ evidence, providers, hidden, advertiserName, initialKind, onClose, onExported }: Props) {
  return (
    <SlideExportModal
      title="Data Partners slides"
      subtitle="The partners' logos and verified figures, exactly as they appear in the plan."
      note="Nothing is generated: every figure and logo is the one approved in the plan."
      empty="Every Data Partners section is hidden from the client, so there is nothing to export."
      specs={partnerSlides(evidence, hidden)}
      initialKind={initialKind}
      render={(kind, size) => <DataPartnersSlide kind={kind} evidence={evidence} providers={providers} {...size} />}
      // The logos are drawn once trimmed.
      prepare={() => Promise.all(providers.filter((p) => p.logoUrl).map((p) => prepareLogo(p.logoUrl)))}
      fileName={(kind, ext) => partnerSlideFileName(advertiserName, kind, "16:9", ext)}
      onClose={onClose}
      onExported={(what, kind) => onExported(what === "pdf" ? "partners_pdf" : `partners_${what}_${kind}`)}
    />
  );
}
