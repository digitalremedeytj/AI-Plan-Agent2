import test from "node:test";
import assert from "node:assert/strict";
import { withoutInternalResearch } from "./partnerShare";

const profile = (hiddenSections: string[] = []) => ({
  intro: "Hello",
  hiddenSections,
  researchSnapshot: { dossiers: [{ label: "Partner Data", text: "SECRET FIGURE" }] },
  generationAlerts: [{ message: 'No approved figures yet in "Gateway Fiber study"' }],
  generationLog: [{ message: "log" }],
  auditResult: { findings: ["internal"] },
  partnerEvidence: {
    capturedAt: "2026", factCount: 9,
    providers: [{ id: "gwi", name: "GWI", description: "Survey", logoUrl: "", color: "#000", kind: "licensed" }],
    datasets: [{ id: "d", provider: "gwi", providerLabel: "GWI 2026", description: "What was measured", markets: ["Boston"], period: "2026", factCount: 9 }],
    allocationChanges: [{ title: "Shift to CTV" }],
    competitive: { scope: "SPEND PANEL" },
  },
});

test("a share link never carries the research text or notices written for planners", () => {
  const original = profile();
  const shared = JSON.stringify(withoutInternalResearch(original));
  assert.doesNotMatch(shared, /SECRET FIGURE|Gateway Fiber|internal|"log"/);
  assert.match(shared, /Hello/);
  assert.match(shared, /SPEND PANEL/);
  assert.ok(original.researchSnapshot, "the saved plan is untouched");
});

test("a partner section hidden from the client is not in the response either", () => {
  assert.doesNotMatch(JSON.stringify(withoutInternalResearch(profile(["competitiveLandscape"]))), /SPEND PANEL/);
  const evidence = withoutInternalResearch(profile(["dataPartners"])).partnerEvidence as any;
  assert.doesNotMatch(JSON.stringify(evidence), /What was measured|Shift to CTV/);
  assert.match(JSON.stringify(evidence), /SPEND PANEL/);
  assert.equal(evidence.datasets[0].providerLabel, "GWI 2026", "charts still credit their partner");
});

test("a plan without partner research is shared without one", () => {
  assert.equal("partnerEvidence" in withoutInternalResearch({ intro: "x" }), false);
});
