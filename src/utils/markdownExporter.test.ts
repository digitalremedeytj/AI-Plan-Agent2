import assert from "node:assert/strict";
import test from "node:test";
import { exportProfileToMarkdown } from "./markdownExporter";
import { geoSnapshotFromBrief } from "../planning/geoFootprint";
import { rfpStrategy } from "../planning/testing/rfpPlans";
import { proofPlaces } from "../research/partnerProof";
import { combinedPlan } from "../planning/planChannels";

// Every other section is hidden, so the test needs only what the learnings section reads.
const OTHERS = ["intro", "personas", "segments", "domainAffinity", "deviceShare", "demographics", "temporal", "channels", "executiveSummary", "sources"];
const profile = (overrides: Record<string, unknown> = {}): any => ({
  intro: "Intro.", personas: [], takeaways: ["A takeaway."], recommendations: [], sources: [], hiddenSections: OTHERS,
  performanceLearnings: [
    { campaignId: "c1", campaignName: "Feb 9, 2026 to Mar 10, 2026", findingId: "f1", learning: "Online video brought in checkouts at a $20.04 CPA.", action: "This plan keeps online video in the mix." },
  ],
  ...overrides,
});

test("the export carries the campaign-history learnings once the planner has shown them", () => {
  const md = exportProfileToMarkdown(profile(), false, false);
  assert.match(md, /## Built on Your Campaign History/);
  assert.match(md, /\*From Feb 9, 2026 to Mar 10, 2026\*/);
  assert.match(md, /1\. Online video brought in checkouts at a \$20\.04 CPA\.\n   - \*\*What this plan does\*\*: This plan keeps online video in the mix\./);
  assert.ok(md.indexOf("## Key Insights") < md.indexOf("## Built on Your Campaign History"));
});

test("learnings still hidden from the client stay out of the export", () => {
  assert.doesNotMatch(exportProfileToMarkdown(profile({ hiddenSections: [...OTHERS, "performanceLearnings"] }), false, false), /Campaign History/);
  assert.doesNotMatch(exportProfileToMarkdown(profile({ performanceLearnings: [] }), false, false), /Campaign History/);
});

test("a geo footprint hidden from the share link stays out of the export", () => {
  const geoTargeting = geoSnapshotFromBrief({ type: "DMA", targets: ["Boston (Manchester), MA"] });
  assert.match(exportProfileToMarkdown(profile(), false, false, geoTargeting), /Geo Targeting Footprint/);
  assert.doesNotMatch(exportProfileToMarkdown(profile({ hiddenSections: [...OTHERS, "geo"] }), false, false, geoTargeting), /Geo Targeting Footprint/);
});

test("a channel's Evidence panel hidden from the share link stays out of the export", () => {
  const strategy = rfpStrategy("incremental", 25_000);
  const shown = OTHERS.filter((section) => section !== "channels");
  const allocation = (md: string) => md.split("### Channel Allocation")[1].split("\n### ")[0];
  const visible = exportProfileToMarkdown(profile({ hiddenSections: shown, channelStrategy: strategy }), false, false);
  assert.match(allocation(visible), /Media Consumption Evidence/, "the fixture carries evidence to hide");
  // Kept-at-RFP rows and planned channels alike: every card on screen.
  const channelOverrides = Object.fromEntries(combinedPlan(strategy).channels.map((c) => [c.channelId, { hiddenPanels: ["evidence"] }]));
  const hidden = exportProfileToMarkdown(profile({ hiddenSections: shown, channelStrategy: { ...strategy, channelOverrides } }), false, false);
  assert.doesNotMatch(allocation(hidden), /Media Consumption Evidence/);
});

const partnerEvidence = {
  capturedAt: "2026-11-05T00:00:00Z",
  providers: [{ id: "mediaradar", name: "MediaRadar", description: "", logoUrl: "", color: "#000", kind: "licensed" }],
  datasets: [{ id: "d1", provider: "mediaradar", providerLabel: "MediaRadar", description: "Competitor spend by market.", markets: ["Boston, MA"], period: "Not stated (workbook generated Sept 2026)", factCount: 40 }],
  factCount: 40,
  competitive: {
    datasetId: "d1", provider: "mediaradar", providerLabel: "MediaRadar", scope: "Seven-market portfolio", period: "",
    competitors: [{ name: "Xfinity", spend: 6886967 }, { name: "T-Mobile", spend: 5867371 }, { name: "Spectrum", spend: 1491043 }],
    mediaTypes: [], markets: [{ market: "Boston, MA", leader: "Xfinity", leaderShare: 61 }], highlights: [],
  },
};

test("the export credits the data partners and their competitive figures, as the plan shows them", () => {
  const md = exportProfileToMarkdown(profile({ partnerEvidence }), false, false);
  assert.match(md, /## Data Partners\n\n\*\*Sources\.\*\*/);
  assert.match(md, /- \*\*MediaRadar\*\*: Competitor spend by market\. \(Boston, MA\)/, "a reviewer's note in place of a period is left out");
  assert.match(md, /\*\*Spend by competitor\*\*: Xfinity \$6\.89M; T-Mobile \$5\.87M; Spectrum \$1\.49M/);
  assert.match(md, /\| Boston, MA \| Xfinity \| 61% \| — \|/);
});

test("the export leads with what the research says, with each value as the partner gave it", () => {
  const base = { id: "h", meaning: "Supports using CTV here.", supports: { section: "channels", item: "gone", label: "CTV" }, statement: "45% of residents cite cost.", caption: "Residents · Detroit", datasetId: "d1", provider: "mediaradar", credit: "MediaRadar", shownIds: ["a"], factIds: ["a"] };
  const highlights = [
    { ...base, headline: "Cost matters to residents", visual: { kind: "average", index: 130, shareText: "45%" } },
    { ...base, id: "h2", headline: "Nevada leads", supports: undefined, meaning: "", visual: { kind: "compare", chart: { kind: "markets", points: [{ label: "Nevada", display: "$15.8B", value: 1 }] } } },
    { ...base, id: "h3", headline: "Secret finding", hidden: true, visual: { kind: "number", display: "#3" } },
  ];
  const md = exportProfileToMarkdown(profile({ partnerEvidence: { ...partnerEvidence, highlights } }), false, false);
  assert.match(md, /## What the Research Says\n\n### Cost matters to residents\n\n\*\*45%, 1\.3x average\*\*/);
  assert.match(md, /\| Nevada \| \$15\.8B \|/);
  assert.doesNotMatch(md, /Secret finding|Supports using CTV/, "hidden, or about a channel the plan does not have");
});

test("the export puts a figure beside the point it backs up, and leaves out hidden proof", () => {
  const base = { target: { section: "insights", item: "takeaway", label: "Takeaway 1" }, sentence: "Residents choose on cost.", figures: [{ display: "45%", note: "1.3x average", statement: "45% of residents cite cost.", caption: "Residents · Detroit" }], datasetId: "d1", provider: "mediaradar", credit: "MediaRadar", factIds: ["a"], shownIds: ["a"] };
  const shown = proofPlaces(profile()).find((p) => p.key === "insights/takeaway/0")!.target;
  const md = exportProfileToMarkdown(profile({ partnerEvidence: { ...partnerEvidence, proof: [{ ...base, id: "p1", target: shown }, { ...base, id: "p2", target: shown, sentence: "Secret.", hidden: true }] } }), false, false);
  assert.match(md, /1\. \*\*A takeaway\.\*\*\n   - \*\*Supported by MediaRadar\*\*: Residents choose on cost\. \*45% of residents cite cost\. · 45%, 1\.3x average/);
  assert.doesNotMatch(md, /Secret/);
});

test("data partner sections hidden from the client stay out of the export", () => {
  const md = exportProfileToMarkdown(profile({ partnerEvidence, hiddenSections: [...OTHERS, "dataPartners", "competitiveLandscape"] }), false, false);
  assert.doesNotMatch(md, /Data Partners|Competitive Landscape/);
});

test("each persona lists its own segments, counted from its place in the plan even after a hidden one", () => {
  const persona = (name: string, extra = {}) => ({ name, age: "30", gender: "Balanced", income: "$80k", watch: "W", browse: "B", buy: "Y", narrative: "N", ...extra });
  const segment = (name: string, personaIndices: number[]) => ({ id: name, name, dimension: "Behavioral", justification: "Fits.", personaIndices, source: "ScoutAI" });
  const md = (hiddenSections: string[]) => exportProfileToMarkdown(profile({
    hiddenSections, personas: [persona("Ava", { hiddenFromShare: true }), persona("Ben")], segmentRecommendations: [segment("Ava's", [0]), segment("Ben's", [1])],
  }), false, false);
  assert.match(md(OTHERS.filter((s) => s !== "personas" && s !== "segments")), /### Persona 1: Ben[\s\S]*\*\*Segments to target\*\*: Ben's\n/);
  assert.doesNotMatch(md(OTHERS.filter((s) => s !== "personas")), /Segments to target/);
});
