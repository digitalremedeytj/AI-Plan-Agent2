import express from "express";
import path from "path";
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";
import dotenv from "dotenv";
import { createServer as createViteServer } from "vite";
import OpenAI, { toFile } from "openai";
import multer from "multer";
import os from "os";
import fs from "fs";
import crypto from "crypto";
import { CANONICAL_MEDIA_TAXONOMY, isNonMediaItem, normalizeRawChannel } from "./src/utils/mediaTaxonomy";
import { buildCampaignFacts, buildMediaRecommendationPlan, profileSignals } from "./src/planning/engine";
import { validateProductRegistry } from "./src/planning/knowledge/registry";
import { isCustomProductId, plannerGuidanceField, resolveEffectiveProducts } from "./src/planning/effectiveProducts";
import { ctvMissingAlerts, plannerPickAlerts } from "./src/planning/briefMediaTypes";
import { normalizeBudgetStrategyMode, resolveStrategyBudget, type BudgetStrategyMode } from "./src/planning/budgetStrategy";
import { geographyForPrompt } from "./src/planning/reach/briefGeography";
import { geoClaimAlerts } from "./src/qa/geoClaims";
import { geoPlanFacts, geoSnapshotFromBrief, leadMediaType, rehydrateGeoSnapshot, thinMarketAlert, type GeoPlanFacts } from "./src/planning/geoFootprint";
import { validatePlanningKnowledgeBase } from "./src/planning/knowledge/normalizeWorkbook";
import { DEFAULT_PLANNING_SETTINGS, displaySettingsOf, migrateStoredSettings, validatePlanningSettings } from "./src/planning/settings";
import { checkpointBeforeWrite, recordOriginal } from "./src/storage/planHistory";
import type { PlanVersionReason } from "./src/storage/types";
import { IMAGE_URL_PREFIX, MAX_IMAGE_BYTES, createImageStore, decodeImageDataUrl, imageIdFromUrl, imageUrl, isImageId, type ImageStore, type StoredImage } from "./src/storage/imageStore";
import { resolveProjectId } from "./src/storage/googleAuth";
import { CampaignNotFoundError, CampaignTooLargeError, ResearchDatasetNotFoundError, ResearchDatasetTooLargeError, createStorage, PlanNotFoundError, RevisionConflictError, SCOUT_LOG_RETENTION_DAYS, SHARE_VIEWER_ACTOR, toAdvertiserKey, type PerformanceCampaign, type StorageAdapter, type UsageEvent, type DashboardLink, type ScoutLog, type StoredPlan } from "./src/storage";
import { isClientUsageAction, summarizeUsage, toPersonKey, type UsageAction } from "./src/usage/usageSummary";
import { buildScoutLog, sanitizeConversationId, scoutReviewUpdate, type ScoutLogInput } from "./src/assistant/scoutLog";
import { buildTopicInput, normalizeTopicTags, TOPIC_BATCH, TOPIC_SYSTEM_INSTRUCTION, topicResponseSchema } from "./src/assistant/scoutTopics";
import { ASK_SYSTEM_INSTRUCTION, askBlocksAsText, askKnownText, askResponseSchema, buildAskDatasets, buildAskInput, resolveAskBlocks, sanitizeAskTurns } from "./src/scoutReview/scoutAsk";
import { filterScoutLogs, sanitizeReviewFilters } from "./src/scoutReview/scoutReviewData";
import { buildDashboard, planBudgetFields } from "./src/usage/dashboard";
import { BUDGET_LOOKBACK_DAYS, EXPORT_MAX_DAYS, buildDailyExport, datesBetween, parseExportDate } from "./src/usage/dailyExport";
import { backfillUsageFromPlans } from "./src/usage/backfill";
import { holdOpenForLongRequest, sendLongRequestProgress } from "./src/server/longRequest";
import { DEFAULT_CANONICAL_ORIGIN, canonicalRedirect } from "./src/server/canonicalHost";
import { knownPeople, suggestNames, type KnownPerson } from "./src/usage/knownPeople";
import { applyPeopleEdit, canonicalName, ensurePerson, indexPeople, removedPersonNamed, roleFor, withCanonicalActors, withCanonicalAuthors, type PeopleIndex } from "./src/people/people";
import { GoogleTokenError, verifyGoogleIdToken } from "./src/server/googleIdToken";
import {
  actorName,
  adminEmails,
  applyViewAs,
  getActualSession,
  allowedEmailDomains,
  analyticsIdFor,
  clearSessionCookie,
  createSessionToken,
  getSession,
  googleClientId,
  isAdminPasswordConfigured,
  isAdminRequestAllowed,
  isPasswordLoginEnabled,
  isPeopleAdminAllowed,
  readSession,
  requirePeopleAdmin,
  setSessionRefresher,
  type SessionUser,
  requireAdmin,
  requireAuth,
  sanitizeDisplayName,
  setSessionCookie,
  setStaffDeviceCookie,
  staffViewerName,
} from "./src/server/session";
import { DEFAULT_CTV_PUBLISHERS } from "./src/planning/knowledge/ctvPublishers";
import { applyProgrammaticSanityChecks } from "./src/qa/chartSanity";
import { resolveGroundingUrls } from "./src/research/groundingUrls";
import { crawlSite, type CrawlResult } from "./src/research/crawl";
import {
  BRIEF_OF_RECORD_SYSTEM_INSTRUCTION,
  briefOfRecordSchema,
  buildAdvertiserSearchPrompt,
  buildBriefOfRecordInput,
  formatBriefOfRecord,
  normalizeBriefOfRecord,
  type BriefOfRecord,
} from "./src/research/briefOfRecord";
import { filterCitationPool, RESEARCH_SOURCE_GUIDANCE } from "./src/research/sourceFilter";
import { settlePublisherSelection, withUploadedPublishers } from "./src/qa/publisherSelection";
import { describeChannelPlan, describeCharts, describePersonas, researchForPrompt } from "./src/qa/planContext";
import { buildRunCheckpoint, parseRunCheckpoint } from "./src/research/runCheckpoint";
import { PROSE_OWNERS, normalizeAudit, openFindingsAsFlags, type NormalizedAudit, type NormalizedVerify } from "./src/qa/planAudit";
import { applyPatches, describeAppliedFixes, getAtPath, type AppliedPatch } from "./src/qa/planRemediation";
import {
  buildAuditResult,
  campaignLineFrom,
  ledgerFor,
  mergeFindings,
  proposeFixes,
  publishersLine,
  runAudit,
  runVerify,
  type AuditInputs,
} from "./src/qa/auditRunner";
import { PORTRAIT_SYSTEM_INSTRUCTION, applyPortraits, buildPortraitInput, buildPortraitResponseSchema } from "./src/research/personaPortraits";
import { briefForShare, personasForShare, personasForSlides } from "./src/research/personaVisibility";
import { buildIllustrationPrompt, isHeadshotStyle, type HeadshotStyle } from "./src/research/personaIllustration";
import { NARRATIVE_SYSTEM_INSTRUCTION, applyNarrative, buildNarrativeInput, currentNarrative, narrativeChannelKey, narrativeSchema, planNarrativeNote } from "./src/research/planNarrative";
import { buildBriefPrompt, buildBriefResponseSchema, normalizeBrief, sanitizeBriefSnapshot } from "./src/research/executiveBrief";
import { SEGMENT_RATIONALE_SYSTEM_INSTRUCTION, buildSegmentRationaleInput, normalizeSegmentRationale, segmentRationaleSchema, sanitizeSegmentRationaleRequest } from "./src/research/segmentRationale";
import { PUBLISHER_RATIONALE_SYSTEM_INSTRUCTION, buildPublisherRationaleInput, normalizePublisherRationale, publisherRationaleSchema, sanitizePublisherRationaleRequest } from "./src/research/publisherRationale";
import { PROOFREAD_SYSTEM_INSTRUCTION, buildSlideImagePrompt, normalizeProofread, proofreadSchema, type BriefSlideLayout, type BriefSlideStyle, type ProofreadResult } from "./src/research/executiveBriefSlides";
import { openAiJson, type OpenAiEffort } from "./src/server/openaiJson";
import { addableChannels, applyOps, parseOps } from "./src/assistant/operations";
import { classifyScoutError, scoutFailureMessage } from "./src/assistant/scoutErrors";
import { DEFAULT_SCOUT_PROMPTS, mergeWithDefaults, validatePromptLibrary } from "./src/assistant/promptLibrary";
import { hedge } from "./src/research/hedgedCall";
import { detectFollowUps } from "./src/assistant/followUps";
import { advertiserMismatch, analyzeFiles, mergeFiles, publicCampaign, readCampaignDetails, readUploadedFiles, reviewFingerprint, snapshotOf, suggestedDetails } from "./src/performance/library";
import { comparePlanToActual } from "./src/performance/planVsActual";
import { CAMPAIGN_GOALS } from "./src/performance/constants";
import { figureReference, unverifiedFigures } from "./src/performance/figureCheck";
import { renderDigest } from "./src/performance/digest";
import { buildReviewInput, normalizeReview, readStoredReview, REVIEW_SYSTEM_INSTRUCTION, reviewSchema } from "./src/performance/review";
import { buildPerformanceContext, canSummarize, isOwnCampaign, LIVE_INSTRUCTION, PERFORMANCE_INSTRUCTION, toLearningCampaign, wantsFullData, type LinkedCampaign, type PerformanceDepth } from "./src/assistant/performanceContext";
import { assembleRecap, buildRecapInput, channelBenchmarks, clientRecap, hasCampaignRecap, normalizeRecapCopy, RECAP_SECTION, RECAP_SYSTEM_INSTRUCTION, recapSchema, refreshRecapProposals } from "./src/performance/recap";
import { LEARNINGS_SECTION } from "./src/assistant/learningOps";
import { buildGenerationHistory, type GenerationHistory } from "./src/research/pastPerformance";
import {
  applyDatasetEdit,
  buildPartnerDossier,
  condensePartnerDossier,
  creditFor,
  describeLeftOut,
  extractionInstructions,
  fileRoleOf,
  guessProvider,
  isPartnerProviderId,
  isResearchFileType,
  normalizeExtraction,
  resolveProviders,
  MAX_FACTS_PER_DATASET,
  MAX_RESEARCH_FILES,
  normalizePins,
  partnerRulesFor,
  PARTNER_DOSSIER_LABEL,
  type PartnerEvidence,
  type PartnerProvider,
  type PartnerProviderOverride,
  type ResearchDataset,
  type ResearchFileRef,
} from "./src/research/partnerData";
import {
  allocationInput,
  allocationSchema,
  applyNarrativeChanges,
  attachPartnerResearch,
  competitiveInput,
  competitiveSchema,
  competitiveSource,
  factRefs,
  narrativeChanges,
  normalizeAllocationProposals,
  normalizeCompetitive,
  proposalOps,
  verifyCompetitive,
  verifyProposal,
  ALLOCATION_SYSTEM_INSTRUCTION,
  COMPETITIVE_SYSTEM_INSTRUCTION,
  type CompetitiveLandscape,
  type PartnerAllocationChange,
} from "./src/research/partnerReinforcement";
import {
  DEFAULT_VERTICALS,
  MAX_BRIEF_VERTICALS,
  briefLabelPrompt,
  briefLabelSchema,
  isSubjectTag,
  labelSuggestionPrompt,
  labelSuggestionSchema,
  needsLabels,
  normalizeBriefLabels,
  normalizeLabelSuggestions,
  normalizeLabels,
  normalizeTags,
  normalizeVerticalIds,
  normalizeVerticalList,
  tagsInUse,
  type Vertical,
} from "./src/research/datasetLabels";
import { figuresNotInSource, fillDetails, isSpreadsheet, isTextDocument, mergeReread, viewSource, type SourceSheet } from "./src/research/factReview";
import { plansByVertical } from "./src/research/libraryHealth";
import { cachedSourceSheets } from "./src/server/researchSource";
import { withoutInternalResearch } from "./src/research/partnerShare";
import { PLAN_HIGHLIGHTS_SYSTEM_INSTRUCTION, highlightFigures, mergePlanHighlights, normalizePlanHighlights, planHighlightsInput, planHighlightsSchema, rebuildHighlights, withoutHiddenRepeats, withPlanHighlights, type PartnerHighlight } from "./src/research/planHighlights";
import { DRIVES_DESCRIPTION, PERSONA_SUMMARY_INSTRUCTION, applyPersonaSummaries, personaSummaryInput, personaSummarySchema } from "./src/research/personaSummary";
import { PROOF_INSTRUCTION, mergeProof, normalizeProof, proofInput, proofSchema, rebuildProof, withoutHiddenProof, type PartnerProof } from "./src/research/partnerProof";
import { HIGHLIGHTS_SYSTEM_INSTRUCTION, highlightsInput, highlightsSchema, mergeHighlights, normalizeHighlights, viewHighlights } from "./src/research/partnerHighlights";
import { CHARTS_SYSTEM_INSTRUCTION, chartsInput, chartsSchema, normalizeCharts, refreshCharts, verifyCharts, withChartFigures, type PartnerChart } from "./src/research/partnerCharts";
import { figureUse, missedPinNotice } from "./src/research/citedFigures";
import type { PartnerBrief } from "./src/research/factRelevance";
import { createResearchFileStore, type ResearchFileStore } from "./src/storage/researchFileStore";
import { SCOUT_SYSTEM_INSTRUCTION, buildPlanContext, buildScoutInput, normalizeScoutResponse, sanitizeTurns, scoutResponseSchema } from "./src/assistant/scoutChat";
import { throttledProgress } from "./src/server/thoughtProgress";
import { EVIDENCE_RULES } from "./src/qa/evidenceRules";
import type { ResearchDossierText } from "./src/qa/claimLedger";
import { extractFindingBlurb } from "./src/research/findingBlurb";
import type { GenerationLogEntry, PackageFileRole, RfpPackageFile } from "./src/types";
import { MAX_PACKAGE_FILE_BYTES, MAX_PACKAGE_FILES, guessFileRoles, normalizeRfpAnalysis } from "./src/research/rfpPackage";
import { CHART_SHAPE_GUIDANCE, chartRealismProblems, findUnrealisticCharts, labelEstimatedPoints, realismFixes } from "./src/qa/chartRealism";
import { applyAudienceSkews, audienceSkewSchema, chartsNeedingBaselineEstimates, describeBaselines } from "./src/qa/baselineEstimates";
import { NATIONAL_BASELINES } from "./src/planning/knowledge/nationalBaselines";
import {
  PROFILE_CHARTS,
  checkPersonas,
  stripPersonaNames,
  clearSectionsForFailedDossiers,
  pushAlert,
  reportChartsNotFound,
  type GenerationAlert,
} from "./src/qa/generationIntegrity";
import type { AiCandidateSignal, PlanningMode } from "./src/planning/types";
import {
  companyOverview,
  mainSolutionCategories,
  capabilities as digitalRemedyCapabilities,
  ctvPublishers as digitalRemedyCtvPublishers,
  ctvPlanFramework,
  getFullContext as getDigitalRemedyContext
} from "./documentation/digital-remedy-context.js";

// Disk-backed session cache for parsed media plans to avoid re-parsing identical uploads across server reloads
interface CachedParsedPlan {
  placements: any[];
  rfpAnalysis?: any;
  filename: string;
  hash: string;
  timestamp: number;
}

const CACHE_FILE_PATH = path.join(process.cwd(), ".media_plan_cache.json");

function loadMediaPlanCacheFromDisk(): Map<string, CachedParsedPlan> {
  const map = new Map<string, CachedParsedPlan>();
  try {
    if (fs.existsSync(CACHE_FILE_PATH)) {
      const data = fs.readFileSync(CACHE_FILE_PATH, "utf-8");
      const obj = JSON.parse(data);
      if (typeof obj === "object" && obj !== null) {
        for (const [k, v] of Object.entries(obj)) {
          if (v && Array.isArray((v as any).placements)) {
            map.set(k, v as CachedParsedPlan);
          }
        }
      }
      console.log(`[CACHE] Loaded ${map.size} cached parsed media plan(s) from disk file (${CACHE_FILE_PATH}).`);
    }
  } catch (err) {
    console.warn("[CACHE] Could not load disk cache for media plans:", err);
  }
  return map;
}

function saveMediaPlanCacheToDisk(map: Map<string, CachedParsedPlan>) {
  try {
    const obj: Record<string, CachedParsedPlan> = {};
    for (const [k, v] of map.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(CACHE_FILE_PATH, JSON.stringify(obj, null, 2), "utf-8");
    console.log(`[CACHE] Saved ${map.size} cached parsed media plan(s) to disk.`);
  } catch (err) {
    console.warn("[CACHE] Failed to save media plan cache to disk:", err);
  }
}

const mediaPlanParseCache = loadMediaPlanCacheFromDisk();
// Bump when the parse instructions change what a file parses to, so cached results are not reused.
const MEDIA_PLAN_PARSER_VERSION = "2-merged-cells";
import { summarizeSelectedPlansForPrompt } from "./src/utils/planPromptOptimizer";
import { hasPlanTextList, normalizePlanText } from "./src/utils/planText";
import {
  buildSegmentPrompt,
  buildSegmentResponseSchema,
  extractPlanAudiences,
  MAX_AI_SEGMENTS,
  MIN_AI_SEGMENTS,
  normalizeSegments,
  sanitizeSegmentRequest,
} from "./src/research/segmentRecommendations";
import {
  generateStructuredJson,
  generateGroundedText,
  isQuotaError,
  generateStructuredJsonWithFallback,
  describeFailedAttempts,
  generateText,
  GEMINI_FLASH_MODEL,
  toGeminiJsonSchema,
  type GeminiThinkingLevel,
} from "./src/server/geminiInteractions";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local"), override: false, quiet: true });
dotenv.config({ path: path.resolve(process.cwd(), ".env"), override: false, quiet: true });

const planningStartupErrors = [...validateProductRegistry(), ...validatePlanningKnowledgeBase()];
if (planningStartupErrors.length > 0) {
  throw new Error(`Planning knowledge validation failed:\n${planningStartupErrors.join("\n")}`);
}

const upload = multer({ dest: os.tmpdir() });

// --- CONFIGURABLE TIMEOUTS FOR LLM & GROUNDING CALLS (in milliseconds) ---
// Adjust these values to increase/decrease the allowed time for each step:
// 150 seconds per parallel research thread. At 90s, slow grounding days timed out three of four
// dossiers (2026-10-06). 180s was weighed and rejected: with slow research and a slow synthesis
// fallback, the run would reach the narrative pass with less than its reserve left and skip it.
const TIMEOUT_PARALLEL_RESEARCH_MS = 150000;
// A dossier still running at 75s gets a medium-thinking backup request beside it, and whichever
// answers first is used (src/research/hedgedCall). Still at 150s overall: slow days timed out
// one dossier even at 150s, and a longer limit would come out of the narrative and QA stages.
const RESEARCH_BACKUP_AFTER_MS = 75000;
const RESEARCH_BACKUP_THINKING_LEVEL: GeminiThinkingLevel = "medium";
// Synthesis gets 165s at high thinking plus one 105s medium-thinking fallback (see SYNTHESIS_ATTEMPTS).
// 2026-10-07: high ran past 120s on slow days (research took twice as long that day too) and the
// restart cost another ~85s at medium, so high gets longer and the fallback only what medium needs.
const TIMEOUT_SYNTHESIS_HIGH_MS = 165000;
const TIMEOUT_SYNTHESIS_FALLBACK_MS = 105000;
const TIMEOUT_SYNTHESIS_MS = TIMEOUT_SYNTHESIS_HIGH_MS + TIMEOUT_SYNTHESIS_FALLBACK_MS;
// The outer guard waits a little past the two attempts, so it cannot cut off a fallback that is
// finishing at its own limit (2026-10-06: the guard fired at 180s as the 60s fallback ended).
const SYNTHESIS_GUARD_GRACE_MS = 5000;
// Candidate-signal reasoning: medium, then one low retry. A single 60s attempt timed out on slow
// days (2026-10-06) and the plan shipped with no channel plan at all.
const SCORING_ATTEMPTS: Array<{ thinkingLevel: GeminiThinkingLevel; timeoutMs: number }> = [
  { thinkingLevel: "medium", timeoutMs: 75000 },
  { thinkingLevel: "low", timeoutMs: 60000 },
];
const SCORING_GUARD_GRACE_MS = 5000;
// 2026-10-28: both attempts came back empty and the run lost its channel plan. One more, cheaper
// try (low, on a shorter research excerpt) before giving up, made only when the run can afford
// it: what it needs, plus enough left over for QA to run and the plan to be saved.
const SCORING_LAST_ATTEMPT: { thinkingLevel: GeminiThinkingLevel; timeoutMs: number } = { thinkingLevel: "low", timeoutMs: 45000 };
const SCORING_LAST_ATTEMPT_RESERVE_MS = 90000;
// Research per dossier in the scoring prompt. At the shared 25k cap the four dossiers were ~50k
// chars of the prompt, most of it; scoring needs the findings it cites, and the narrative and QA still read them in full.
const SCORING_RESEARCH_CHARS = 8000;
const SCORING_LAST_ATTEMPT_RESEARCH_CHARS = 4000;
// QA runs on a different provider from the writer so the two do not share blind spots. Chosen
// from a side-by-side run on a saved PetSmart plan (2026-09-23): Sol at high found real issues
// medium missed in 92-123s; xhigh took 142-183s for no clearly better findings.
const AUDIT_MODEL = "gpt-6-sol";
const AUDIT_EFFORT: OpenAiEffort = "high";
// Verify re-scores a plan it has already reviewed; medium scored in the same range at ~40s.
const VERIFY_EFFORT: OpenAiEffort = "medium";
// High-effort audits ran 144-180s in live runs (output-bound: ~8k tokens, most of it reasoning),
// so 180s timed some out and shipped the plan unscored. The run budget has room: the audit
// starts ~2.5 minutes in, and audit + fix + verify at these limits still ends inside it.
const TIMEOUT_AUDIT_MS = 300000;
const TIMEOUT_FIX_MS = 90000;
const TIMEOUT_VERIFY_MS = 120000;
const NARRATIVE_ATTEMPTS: Array<{ thinkingLevel: "high" | "medium"; timeoutMs: number }> = [
  { thinkingLevel: "high", timeoutMs: 100000 },
  { thinkingLevel: "medium", timeoutMs: 50000 },
];
// Headshot casting briefs run beside the channel plan, narrative and QA, so these limits never
// hold up the run; they only bound how long the end of the run will wait for them.
const PORTRAIT_ATTEMPTS: Array<{ thinkingLevel: GeminiThinkingLevel; timeoutMs: number }> = [
  { thinkingLevel: "medium", timeoutMs: 60000 },
  { thinkingLevel: "low", timeoutMs: 45000 },
];
const TIMEOUT_NARRATIVE_MS = NARRATIVE_ATTEMPTS.reduce((sum, attempt) => sum + attempt.timeoutMs, 0);
// Quick mode (live demos) skips the QA audit, fix and verify, which are 4-6 minutes of a run,
// and writes the narrative at medium. Synthesis and research stay at high: medium synthesis
// mis-copied citation URLs and medium research returned about half the sources (see below).
// One 60s attempt timed out on slow days (2026-10-06) and the plan shipped synthesis's draft
// text, without the Publisher Insights pillars only this pass writes; so 90s, then a low retry.
const QUICK_NARRATIVE_ATTEMPTS: Array<{ thinkingLevel: GeminiThinkingLevel; timeoutMs: number }> = [
  { thinkingLevel: "medium", timeoutMs: 90000 },
  { thinkingLevel: "low", timeoutMs: 60000 },
];
// The whole generation must finish inside Cloud Run's 900s request timeout. Late stages check
// what is left and step aside (with an alert) rather than be cut off mid-response.
const RUN_BUDGET_MS = 870000;
// The research dossiers, in the order a run produces them. A retry's checkpoint must match.
const RESEARCH_LABELS = ["Demographics", "Digital Touchpoints", "CTV & Devices", "Temporal & Purchase"] as const;
// Segment recommendations run after the profile is delivered, so they favour quality: high
// thinking first, one medium-thinking fallback. Together they stay inside Cloud Run's 300s.
const TIMEOUT_SEGMENTS_HIGH_MS = 90000;
const TIMEOUT_SEGMENTS_FALLBACK_MS = 60000;
// The executive brief is written after the profile is delivered, from the plan as the planner
// sees it. High thinking first, one medium fallback, inside Cloud Run's 300s.
// Proofreading a rendered slide: read its text back and compare. Medium thinking reads small
// type more reliably; the low fallback keeps a slow read from costing the slide.
const PROOFREAD_ATTEMPTS: Array<{ thinkingLevel: "medium" | "low"; timeoutMs: number }> = [
  { thinkingLevel: "medium", timeoutMs: 45000 },
  { thinkingLevel: "low", timeoutMs: 30000 },
];
const BRIEF_ATTEMPTS: Array<{ thinkingLevel: "high" | "medium"; timeoutMs: number }> = [
  { thinkingLevel: "high", timeoutMs: 90000 },
  { thinkingLevel: "medium", timeoutMs: 60000 },
];
// ScoutAI chat turns: medium thinking with a low fallback. Limits favour an answer over a quick
// failure (the planner sees thinking stream in the meantime), and stay far inside Cloud Run's 900s.
const SCOUT_ATTEMPTS: Array<{ thinkingLevel: "medium" | "low"; timeoutMs: number }> = [
  { thinkingLevel: "medium", timeoutMs: 90000 },
  { thinkingLevel: "low", timeoutMs: 60000 },
];
// Reading past performance against the plan is the one chat task that is real analysis
// (attribution, sample size, what maps to what), so it gets high thinking and a longer wait.
// At 100s + 60s, a slow day timed out the high attempt and cut off a medium retry that needed
// ~70s (2026-10-06). The medium retry gets the longer limit: it is the one that has to land.
const SCOUT_ANALYSIS_ATTEMPTS: Array<{ thinkingLevel: "high" | "medium"; timeoutMs: number }> = [
  { thinkingLevel: "high", timeoutMs: 120000 },
  { thinkingLevel: "medium", timeoutMs: 150000 },
];
const PERFORMANCE_QUESTION = /\b(perform|past|previous|last|prior|historic|campaign|report|results?|data|worked|analy[sz]|learn|cpa|roas|pm|conversions?|checkouts?|pac(e|ing)|track|live|optimi[sz]|deliver)/i;
// Short rewrites at low thinking. Both have a non-AI fallback, so a stall should end quickly.
const TIMEOUT_SUMMARIZE_INSIGHTS_MS = 30000;
// A few sentences for publishers or segments a planner added. The card simply stays without one on a stall.
const TIMEOUT_PUBLISHER_RATIONALE_MS = 30000;
// The brief's vertical is a convenience while someone types; a whole library takes longer to label.
const TIMEOUT_BRIEF_LABELS_MS = 20000;
const TIMEOUT_LABEL_SUGGESTIONS_MS = 60000;
const MAX_LABEL_SUGGESTIONS = 40;
const TIMEOUT_AUDIENCE_ANALYSIS_MS = 30000;
// Per-dossier cap on the research text saved with a plan. Four at this size is ~100KB.
const RESEARCH_SNAPSHOT_MAX_CHARS = 25000;
// The console steps saved with a plan. A run sends well under this; the caps only guard the
// plan's Firestore document (1MB) against a runaway loop or an unusually long source list.
const GENERATION_LOG_MAX_ENTRIES = 400;
const GENERATION_LOG_MAX_SOURCES = 25;
// Brief of record: one optional grounded search plus one structured call, each on this budget.
const TIMEOUT_BRIEF_OF_RECORD_MS = 45000;
// One revision per chart that looked generated (straight-line dayparts, evenly spaced indices).
// The revisions run in parallel, so the stage costs one call's time.
// Low thinking: reshaping one small array needs little reasoning, and at medium the domain
// chart revision timed out at 30s in live runs.
const TIMEOUT_CHART_REVISION_MS = 40000;
// One call returning audience skews for every chart built from a national baseline.
const TIMEOUT_BASELINE_SKEWS_MS = 45000;
// Per-redirect budget when turning grounding links back into publisher URLs. Deliberately short:
// this runs across ~100 sources and an unresolved one still ships, so waiting is pure loss.
const TIMEOUT_URL_RESOLUTION_MS = 5000;
const URL_RESOLUTION_CONCURRENCY = 12;

// Research dossiers run at high thinking. In the spike, high returned roughly twice as many
// unique cited sources as medium (144 vs ~75 across the four dossiers, against 84 on 2.5) with
// longer, more specific briefs, in ~50s of the 90s budget. Medium had short-changed the
// Digital Touchpoints dossier in particular.
const RESEARCH_THINKING_LEVEL: GeminiThinkingLevel = "high";

// Synthesis runs at high thinking. On gemini-3.8-flash, medium reported zero thinking tokens
// for this call in every spike run, and with raw grounding links it mis-copied most of the
// citation URLs it chose; high thought for 8-14K tokens and copied them exactly. High took
// 55-78s, so 120s leaves headroom, and a medium retry means a slow run still ships a profile
// instead of an error. On slow days high ran past 120s and a 60s medium retry was cut off, failing
// the whole generation, so the retry now gets 120s too: a narrative pass skipped for time is
// better than no plan. Limits that bind: Cloud Run's 900s per request (RUN_BUDGET_MS) and the
// 240s SSE watchdog, which only fires on silence; synthesis streams its thoughts and announces
// the retry, so neither half goes quiet for that long.
const SYNTHESIS_ATTEMPTS: Array<{ thinkingLevel: GeminiThinkingLevel; timeoutMs: number }> = [
  { thinkingLevel: "high", timeoutMs: TIMEOUT_SYNTHESIS_HIGH_MS },
  { thinkingLevel: "medium", timeoutMs: TIMEOUT_SYNTHESIS_FALLBACK_MS },
];

// First-party campaign evidence, listed ahead of the researched public sources.
const DIGITAL_REMEDY_SOURCE = {
  name: "Digital Remedy historical data",
  url: "",
  supportedClaims: "Audience strategy, Channel and Publisher recommendations",
  tier: "Tier 1: First-Party",
  usageType: "Primary Source",
};

// Generic Promise Timeout Helper
function withTimeout<T>(promise: Promise<T>, timeoutMs: number, fallbackValue: T): Promise<T> {
  let timeoutId: NodeJS.Timeout;
  const timeoutPromise = new Promise<T>((resolve) => {
    timeoutId = setTimeout(() => {
      console.warn(`[TIMEOUT] Operation exceeded ${timeoutMs}ms. Returning fallback content.`);
      resolve(fallbackValue);
    }, timeoutMs);
  });
  return Promise.race([
    promise.then((val) => {
      clearTimeout(timeoutId);
      return val;
    }),
    timeoutPromise,
  ]);
}

const app = express();
app.set("trust proxy", 1);
// Cloud Run (and most PaaS hosts) inject the port to listen on via $PORT and will fail the
// health check if the container binds anything else. 3000 stays the local default.
const PORT = Number(process.env.PORT) || 3000;

// Before anything else, so the AI Studio address never serves the sign-in page Google rejects there.
// CANONICAL_ORIGIN="" turns it off.
app.use((req, res, next) => {
  const target = canonicalRedirect({
    method: req.method,
    path: req.path,
    originalUrl: req.originalUrl,
    host: req.get("host"),
    forwardedHost: req.get("x-forwarded-host"),
    cfRay: req.get("cf-ray"),
  }, process.env.CANONICAL_ORIGIN ?? DEFAULT_CANONICAL_ORIGIN);
  if (target) {
    res.redirect(302, target);
    return;
  }
  next();
});

// Enable JSON parsing with a generous limit for additional context if needed
app.use(express.json({ limit: "10mb" }));

// --- SHARED, SERVER-AUTHORITATIVE STORAGE ---------------------------------------
// Plans and settings live in Firestore when deployed and on disk in local development.
// The container filesystem is never the production store: Cloud Run runs this service
// with minScale 0 / maxScale 100, so anything written to disk is invisible to the next
// instance and gone after a redeploy.
let storageAdapter: StorageAdapter | null = null;
let storageInitPromise: Promise<StorageAdapter> | null = null;

async function getStorage(): Promise<StorageAdapter> {
  if (storageAdapter) return storageAdapter;
  if (!storageInitPromise) {
    storageInitPromise = createStorage()
      .then((adapter) => {
        storageAdapter = adapter;
        return adapter;
      })
      .catch((err) => {
        // Clear the memo so a transient credential problem does not poison every later request.
        storageInitPromise = null;
        throw err;
      });
  }
  return storageInitPromise;
}

let imageStorePromise: Promise<ImageStore> | null = null;

/** Headshots live beside the plan store: the bucket when plans are in Firestore, disk otherwise. */
async function getImageStore(): Promise<ImageStore> {
  if (!imageStorePromise) {
    imageStorePromise = (async () => {
      const storage = await getStorage();
      return createImageStore(storage.name, storage.name === "firestore" ? await resolveProjectId() : null);
    })().catch((err) => {
      imageStorePromise = null;
      throw err;
    });
  }
  return imageStorePromise;
}

/** The bytes behind a headshot as a plan holds it: a stored-image URL or a legacy data URL. */
async function loadImageFromUrl(url: unknown): Promise<StoredImage | null> {
  const id = imageIdFromUrl(url);
  if (id) {
    try {
      return await (await getImageStore()).get(id);
    } catch (err: any) {
      console.warn(`[IMAGES] Could not read ${id}:`, err?.message || err);
      return null;
    }
  }
  return decodeImageDataUrl(url);
}

// Unauthenticated endpoints. Everything else under /api requires a session cookie -
// the previous login was a client-side gate only, which left these routes open to the
// internet on a service deployed with invoker-iam-disabled.
const PUBLIC_API_PATHS = new Set([
  "/api/health",
  "/api/auth/config",
  "/api/auth/login",
  "/api/auth/google",
  "/api/auth/me",
  "/api/auth/logout",
  // Answers only when the shared username and password are right.
  "/api/auth/name-suggestions",
  "/api/share/plan",
  // Authorizes itself: a session or a dashboard link key.
  "/api/dashboard/data",
  // Authorizes itself, and only with ANALYTICS_EXPORT_KEY: never a session or a dashboard link.
  "/api/analytics/daily",
  "/api/summarize-publisher-insights",
  "/api/personas/generate-slide",
  "/api/channels/generate-slide",
  "/api/segments/generate-slide",
]);

app.use("/api", async (req, res, next) => {
  // A session's role and access come from the directory, so make sure it is loaded (cached) first.
  if (readSession(req)) await loadPeople().catch((err) => console.error("[PEOPLE] Directory could not be loaded:", err?.message || err));
  // req.path is relative to the "/api" mount point.
  // Image reads need no session: the unguessable id is the access check (see imageStore.ts).
  if (PUBLIC_API_PATHS.has(`/api${req.path}`) || (req.method === "GET" && `/api${req.path}`.startsWith(IMAGE_URL_PREFIX))) {
    next();
    return;
  }
  requireAuth(req, res, next);
});

// Deploy verification: shows which storage driver actually came up. If this reports
// "local-file" on Cloud Run, plans are NOT being shared and NOT surviving restarts.
app.get("/api/health", async (_req, res) => {
  try {
    const storage = await getStorage();
    res.json({
      ok: true,
      storageDriver: storage.name,
      imageDriver: (await getImageStore()).name,
      shared: storage.name !== "local-file",
      adminPasswordConfigured: isAdminPasswordConfigured(),
      googleSignIn: Boolean(googleClientId()),
      passwordLogin: isPasswordLoginEnabled(),
    });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || String(err) });
  }
});

// ---- People directory ----
// Old typed names resolve to the person's current display name wherever records are grouped or
// filtered by person (src/people/people.ts). Read on every plan list and dashboard load, so it is
// cached briefly; another instance's edit shows up here within PEOPLE_CACHE_MS.
const PEOPLE_CACHE_MS = 30_000;
let peopleCache: { at: number; index: PeopleIndex; departments: string[] } | null = null;

async function loadPeople(): Promise<{ index: PeopleIndex; departments: string[] }> {
  if (!peopleCache || Date.now() - peopleCache.at > PEOPLE_CACHE_MS) {
    const record = await (await getStorage()).getPeople();
    peopleCache = { at: Date.now(), index: indexPeople(record.people), departments: record.departments };
  }
  return peopleCache;
}

async function loadPeopleIndex(): Promise<PeopleIndex> {
  return (await loadPeople()).index;
}

// A session follows the directory (loaded for each request by the /api guard): a demoted editor
// loses settings access, and someone whose access was removed is signed out, within
// PEOPLE_CACHE_MS rather than when their session ends. A team-password session is matched by name,
// which is as far as a typed name can be trusted; retiring the team password closes that gap.
setSessionRefresher((user) => {
  if (!peopleCache) return user;
  if (!user.email) return removedPersonNamed(peopleCache.index, user.name) ? null : user;
  const person = peopleCache.index.byEmail.get(user.email);
  if (person?.accessRemovedAt) return null;
  const role = roleFor(user.email, person, adminEmails());
  return { ...user, name: person?.displayName ?? user.name, role, isAdmin: role !== "user" };
});

/** What the client is told about the signed-in person: what they may do now, and who they really are. */
function sessionView(user: SessionUser, actual: SessionUser = user) {
  return {
    name: user.name,
    email: user.email,
    role: user.role ?? (user.isAdmin ? "admin" : "user"),
    isAdmin: user.isAdmin,
    canEditSettings: isAdminRequestAllowed(user),
    canManagePeople: isPeopleAdminAllowed(user),
    viewAs: user.viewAs,
    canViewAs: actual.role === "admin",
    analyticsId: analyticsIdFor(user.name, user.email),
  };
}

function forgetPeopleCaches(): void {
  peopleCache = null;
  knownPeopleCache = null;
}

/** Whether two recorded names are the same person, through the directory. */
async function samePerson(a: string, b: string): Promise<boolean> {
  const index = await loadPeopleIndex();
  const key = (name: string) => toPersonKey(index.byName.get(toPersonKey(name))?.email ?? name);
  return key(a) === key(b);
}

// ---- Usage log ----
type UsageExtra = {
  actor?: string;
  planId?: string;
  advertiserName?: string;
  durationMs?: number;
  ok?: boolean;
  detail?: string;
  label?: string;
  kind?: string;
  count?: number;
  budget?: number;
  channels?: Record<string, number>;
};

// Who did what, for the admin Usage report (src/usage/usageSummary.ts). Fire-and-forget: a
// failed write is logged and never fails or slows the action it records. The actor always
// comes from the session; a request without one is a client opening a share link.
function logUsage(
  req: express.Request,
  action: UsageAction,
  extra: UsageExtra = {},
): void {
  const event: UsageEvent = {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    actor: extra.actor || getSession(req)?.name || SHARE_VIEWER_ACTOR,
    action,
    planId: extra.planId || undefined,
    advertiserName: extra.advertiserName?.trim().slice(0, 200) || undefined,
    durationMs: typeof extra.durationMs === "number" ? Math.round(extra.durationMs) : undefined,
    ok: extra.ok,
    detail: extra.detail?.slice(0, 60) || undefined,
    label: extra.label?.slice(0, 80) || undefined,
    kind: extra.kind?.slice(0, 20) || undefined,
    count: typeof extra.count === "number" ? extra.count : undefined,
    budget: extra.budget,
    channels: extra.channels,
  };
  getStorage()
    .then((storage) => storage.recordUsageEvent(event))
    .catch((err) => console.error(`[USAGE] Could not record '${action}':`, err?.message || err));
}

// ScoutAI conversation log: fire-and-forget like logUsage, so a failed write never fails the answer.
// The question's topic is tagged once it is saved, for the review page's counts.
function recordScoutLog(input: ScoutLogInput): void {
  const log = buildScoutLog(input);
  getStorage()
    .then(async (storage) => {
      await storage.recordScoutLog(log);
      await tagScoutTopics(storage, [log]).catch((err) => console.error(`[SCOUTAI] Could not tag the question's topic:`, err?.message || err));
    })
    .catch((err) => console.error(`[SCOUTAI] Could not record the conversation log:`, err?.message || err));
}

// Tagging is a short sort at low thinking; a slow call is retried rather than waited on.
const TOPIC_ATTEMPTS: Array<{ thinkingLevel: GeminiThinkingLevel; timeoutMs: number }> = [
  { thinkingLevel: "low", timeoutMs: 45000 },
  { thinkingLevel: "low", timeoutMs: 45000 },
];

/** Tags each question's topic (src/assistant/scoutTopics.ts), in batches. Returns how many were tagged. */
async function tagScoutTopics(storage: StorageAdapter, logs: ScoutLog[]): Promise<number> {
  const batches: ScoutLog[][] = [];
  for (let i = 0; i < logs.length; i += TOPIC_BATCH) batches.push(logs.slice(i, i + TOPIC_BATCH));
  const results = await Promise.allSettled(batches.map(async (batch) => {
    const { data } = await generateStructuredJsonWithFallback(
      getAiClient(),
      { systemInstruction: TOPIC_SYSTEM_INSTRUCTION, input: buildTopicInput(batch), schema: topicResponseSchema },
      TOPIC_ATTEMPTS,
    );
    const at = new Date().toISOString();
    const saved = await Promise.all([...normalizeTopicTags(data, batch.map((l) => l.id))].map(([id, topic]) => storage.updateScoutLog(id, { topic: { id: topic, at } })));
    return saved.filter(Boolean).length;
  }));
  const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
  const tagged = results.reduce((n, r) => n + (r.status === "fulfilled" ? r.value : 0), 0);
  if (failed && tagged === 0) throw failed.reason;
  return tagged;
}

// Records the action once the response is sent, so it carries the outcome and how long it
// took. A handler that only learns the plan or advertiser part-way through puts them in
// res.locals.usage.
function logUsageOnFinish(req: express.Request, res: express.Response, action: UsageAction, extra: UsageExtra = {}): void {
  const startedAt = Date.now();
  res.on("finish", () => {
    // A held-open response is always a 200 on the wire; its real status is in res.locals.
    const status = res.locals.finalStatus ?? res.statusCode;
    logUsage(req, action, { ...extra, ...(res.locals.usage || {}), durationMs: Date.now() - startedAt, ok: status < 400 });
  });
}

// Actions only the browser sees, such as a PDF export. Only a fixed list is accepted.
app.post("/api/usage/events", (req, res) => {
  const { action, planId, advertiserName, detail } = req.body || {};
  if (!isClientUsageAction(action)) {
    res.status(400).json({ error: "Unknown usage action." });
    return;
  }
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  logUsage(req, action, { planId: str(planId)?.slice(0, 100), advertiserName: str(advertiserName), detail: str(detail) });
  res.status(204).end();
});

// Named usage is visible to admins only, the same people who may change global settings.
app.get("/api/usage/summary", requireAdmin, async (req, res) => {
  try {
    const days = Math.min(365, Math.max(1, Math.round(Number(req.query.days) || 30)));
    const until = new Date();
    const since = new Date(until.getTime() - days * 24 * 60 * 60 * 1000);
    const events = withCanonicalActors(await (await getStorage()).listUsageEvents(since.toISOString()), await loadPeopleIndex());
    res.json({ success: true, days, summary: summarizeUsage(events, since.toISOString(), until.toISOString()) });
  } catch (err: any) {
    console.error("[USAGE] Could not build the usage summary:", err);
    res.status(500).json({ error: "Failed to load usage", details: err?.message || String(err) });
  }
});

// ---- Executive dashboard ----
// One page (/dashboard), two ways in: any signed-in session, or a view-only link whose key
// travels in the x-dashboard-key header. The browser keeps the key after "#" in the address, so it
// never reaches request logs or referrers.

async function dashboardAccess(req: express.Request): Promise<{ via: "admin" | "member"; name: string } | { via: "link"; link: DashboardLink } | null> {
  const user = getSession(req);
  // Every planner may see it; only admins may change what it counts (hours per plan, excluded names).
  if (user) return { via: isAdminRequestAllowed(user) ? "admin" : "member", name: user.name };
  const key = String(req.get("x-dashboard-key") || "").trim();
  if (!key.startsWith("dash_") || key.length < 30) return null;
  const link = await (await getStorage()).getDashboardLink(key);
  return link && !link.revoked ? { via: "link", link } : null;
}

const DASHBOARD_MAX_DAYS = 731;

app.get("/api/dashboard/data", async (req, res) => {
  res.set("X-Robots-Tag", "noindex, nofollow");
  res.set("Cache-Control", "no-store");
  try {
    const access = await dashboardAccess(req);
    if (!access) {
      res.status(401).json({ error: "This dashboard link is not valid or has been turned off.", code: "UNAUTHENTICATED" });
      return;
    }
    const to = new Date(String(req.query.to || "")).getTime() || Date.now();
    let from = new Date(String(req.query.from || "")).getTime() || to - 30 * 24 * 60 * 60 * 1000;
    from = Math.max(from, to - DASHBOARD_MAX_DAYS * 24 * 60 * 60 * 1000);
    if (from >= to) {
      res.status(400).json({ error: "The start date must be before the end date." });
      return;
    }
    const storage = await getStorage();
    const [rawEvents, config, directory] = await Promise.all([storage.listUsageEvents(""), storage.getDashboardConfig(), loadPeople()]);
    const people = directory.index;
    const events = withCanonicalActors(rawEvents, people);
    // Excluding any of a person's names excludes the person.
    config.excludedNames = config.excludedNames.map((name) => people.byName.get(toPersonKey(name))?.displayName ?? name);
    const tz = Math.max(-840, Math.min(840, Math.round(Number(req.query.tz) || 0)));
    // Repeated ?user= params, since names can contain commas.
    const users = ([] as unknown[]).concat(req.query.user ?? []).map((u) => sanitizeDisplayName(u)).filter(Boolean).slice(0, 200);
    const data = buildDashboard(events, new Date(from).toISOString(), new Date(to).toISOString(), config, { tzOffsetMinutes: tz, users });
    if (data.openedPlans.length) {
      // Titles come from the plans themselves, so a renamed plan shows its current name.
      const titles = new Map((await storage.listPlans({ includeArchived: true })).map((p) => [p.id, p.title]));
      for (const plan of data.openedPlans) plan.planTitle = titles.get(plan.planId)?.trim() || undefined;
    }

    // A link's first load in a browser session counts as a visit; changing the dates does not.
    if (access.via === "link" && req.get("x-dashboard-visit") === "1") {
      storage
        .saveDashboardLink({ ...access.link, lastViewedAt: new Date().toISOString(), viewCount: (access.link.viewCount || 0) + 1 })
        .catch((err) => console.error("[DASHBOARD] Could not record a link view:", err?.message || err));
    }
    // Each listed person's department and whether the dashboard opens with them unchecked, both
    // set in Settings -> People. Names nobody claims have neither.
    const peopleMeta: Record<string, { department?: string; offByDefault?: boolean }> = {};
    for (const name of data.allUsers) {
      const person = people.byName.get(toPersonKey(name));
      if (person?.department || person?.offDashboardByDefault) {
        peopleMeta[name] = { ...(person.department ? { department: person.department } : {}), ...(person.offDashboardByDefault ? { offByDefault: true } : {}) };
      }
    }
    res.json({
      success: true,
      data,
      people: { departments: directory.departments, byName: peopleMeta },
      viewer: access.via === "link" ? { via: "link", label: access.link.label, sharedBy: access.link.createdBy } : { via: access.via, name: access.name },
    });
  } catch (err: any) {
    console.error("[DASHBOARD] Could not build the dashboard:", err);
    res.status(500).json({ error: "The dashboard could not be loaded.", details: err?.message || String(err) });
  }
});

// ---- Product Analytics daily export ----
// The hub (an Apps Script job) pulls one summary row per day, hourly, refetching the last 7 days
// (src/usage/dailyExport.ts, documentation/ANALYTICS.md). Its only way in is the
// x-analytics-key header: a session or dashboard link does not open it, since the response lists
// people's emails. Unset key means the export is off.
function analyticsKeyMatches(provided: string): boolean {
  const expected = (process.env.ANALYTICS_EXPORT_KEY || "").trim();
  if (!expected || !provided) return false;
  // Hashing first gives equal lengths, so timingSafeEqual does not leak the key's length either.
  const digest = (value: string) => crypto.createHash("sha256").update(value).digest();
  return crypto.timingSafeEqual(digest(provided), digest(expected));
}

app.get("/api/analytics/daily", async (req, res) => {
  res.set("X-Robots-Tag", "noindex, nofollow");
  res.set("Cache-Control", "no-store");
  if (!(process.env.ANALYTICS_EXPORT_KEY || "").trim()) {
    res.status(503).json({ error: "The analytics export is not configured." });
    return;
  }
  if (!analyticsKeyMatches(String(req.get("x-analytics-key") || "").trim())) {
    res.status(401).json({ error: "A valid x-analytics-key header is required." });
    return;
  }
  const from = parseExportDate(req.query.from);
  const to = parseExportDate(req.query.to);
  if (!from || !to) {
    res.status(400).json({ error: "from and to must be dates as YYYY-MM-DD." });
    return;
  }
  if (from > to) {
    res.status(400).json({ error: "from must not be after to." });
    return;
  }
  if (datesBetween(from, to).length > EXPORT_MAX_DAYS) {
    res.status(400).json({ error: `At most ${EXPORT_MAX_DAYS} days per request.` });
    return;
  }
  try {
    const storage = await getStorage();
    // A day before `from` in UTC covers Denver's offset; the lookback is for the budget dedupe.
    const since = new Date(Date.parse(`${from}T00:00:00Z`) - (BUDGET_LOOKBACK_DAYS + 1) * 24 * 60 * 60 * 1000).toISOString();
    const [events, config, people] = await Promise.all([storage.listUsageEvents(since), storage.getDashboardConfig(), loadPeopleIndex()]);
    res.json(buildDailyExport(events, from, to, config, people));
  } catch (err: any) {
    console.error("[ANALYTICS] Could not build the daily export:", err);
    res.status(500).json({ error: "The daily export could not be built." });
  }
});

// Any signed-in planner may list and create view-only links (the /api guard requires a session).
app.get("/api/dashboard/links", async (_req, res) => {
  try {
    const storage = await getStorage();
    const [rawLinks, config, people] = await Promise.all([storage.listDashboardLinks(), storage.getDashboardConfig(), loadPeopleIndex()]);
    const links = rawLinks.map((link) => ({ ...link, createdBy: canonicalName(people, link.createdBy) }));
    links.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    res.json({ success: true, links, config });
  } catch (err: any) {
    res.status(500).json({ error: "Failed to load dashboard links", details: err?.message || String(err) });
  }
});

app.post("/api/dashboard/links", async (req, res) => {
  try {
    const label = sanitizeDisplayName(req.body?.label) || "AI Plan Agent Dashboard";
    const link: DashboardLink = {
      // 256 bits, like plan share links.
      token: `dash_${crypto.randomBytes(32).toString("base64url")}`,
      label,
      createdAt: new Date().toISOString(),
      createdBy: actorName(req),
      revoked: false,
      viewCount: 0,
    };
    await (await getStorage()).saveDashboardLink(link);
    res.status(201).json({ success: true, link });
  } catch (err: any) {
    res.status(500).json({ error: "Failed to create the dashboard link", details: err?.message || String(err) });
  }
});

// The token travels in the body, not the path, to keep it out of request logs. Planners may turn
// off links they created; admins may turn off any.
app.post("/api/dashboard/links/revoke", async (req, res) => {
  try {
    const storage = await getStorage();
    const link = await storage.getDashboardLink(String(req.body?.token || ""));
    if (!link) {
      res.status(404).json({ error: "That dashboard link was not found.", code: "NOT_FOUND" });
      return;
    }
    if (!isAdminRequestAllowed(getSession(req)) && !(await samePerson(link.createdBy, actorName(req)))) {
      res.status(403).json({ error: "Only the person who created this link, or an administrator, can turn it off.", code: "FORBIDDEN" });
      return;
    }
    const revoked = { ...link, revoked: true, revokedAt: new Date().toISOString(), revokedBy: actorName(req) };
    await storage.saveDashboardLink(revoked);
    res.json({ success: true, link: revoked });
  } catch (err: any) {
    res.status(500).json({ error: "Failed to turn off the dashboard link", details: err?.message || String(err) });
  }
});

app.put("/api/dashboard/config", requireAdmin, async (req, res) => {
  const hoursPerPlan = Number(req.body?.hoursPerPlan);
  if (!Number.isFinite(hoursPerPlan) || hoursPerPlan <= 0 || hoursPerPlan > 200) {
    res.status(400).json({ error: "Hours per plan must be a number between 0 and 200." });
    return;
  }
  const excludedNames: string[] = Array.isArray(req.body?.excludedNames)
    ? [...new Set<string>(req.body.excludedNames.map(sanitizeDisplayName).filter(Boolean))].slice(0, 100)
    : [];
  try {
    const config = await (await getStorage()).saveDashboardConfig({
      hoursPerPlan: Math.round(hoursPerPlan * 100) / 100,
      excludedNames,
      updatedAt: new Date().toISOString(),
      updatedBy: actorName(req),
    });
    res.json({ success: true, config });
  } catch (err: any) {
    res.status(500).json({ error: "Failed to save dashboard settings", details: err?.message || String(err) });
  }
});

// One-time import of history from saved plans (src/usage/backfill.ts). Safe to run again.
app.post("/api/dashboard/backfill", requireAdmin, async (req, res) => {
  req.socket.setTimeout(0);
  try {
    const { plansScanned, generations, shares, skipped } = await backfillUsageFromPlans(await getStorage());
    console.log(`[DASHBOARD] Backfill by '${actorName(req)}': ${generations} generation(s), ${shares} share link(s), ${skipped} already present.`);
    res.json({ success: true, plansScanned, generations, shares, skipped });
  } catch (err: any) {
    console.error("[DASHBOARD] Backfill failed:", err);
    res.status(500).json({ error: "The history import failed.", details: err?.message || String(err) });
  }
});

// Serve the assets folder containing publisher logos
app.use("/assets", express.static(path.join(process.cwd(), "assets")));

// Lazy-initialize the Google GenAI SDK to prevent startup crash if API key is missing
let aiClient: GoogleGenAI | null = null;
function getAiClient(): GoogleGenAI {
  if (!aiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not configured on the server. Please add it to your secrets panel.");
    }
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
  }
  return aiClient;
}

// Lazy-initialize the OpenAI SDK
let openaiClient: OpenAI | null = null;
function getOpenaiClient(): OpenAI {
  if (!openaiClient) {
    const apiKey = process.env.OPEN_AI_KEY || process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new Error("OPEN_AI_KEY is not configured on the server. Please add it to your secrets panel.");
    }
    openaiClient = new OpenAI({
      apiKey,
    });
  }
  return openaiClient;
}

// Defining the strict schema to enforce structured outputs for the client-side Recharts & markdown rendering
const audienceProfileSchema = {
  type: Type.OBJECT,
  properties: {
    intro: {
      type: Type.STRING,
      description: "One single polished sentence that summarizes the audience, why they matter, and why they are relevant for digital media planning."
    },
    audienceAnalysis: {
      type: Type.STRING,
      description: "If an uploaded media plan is provided AND contains listed target audiences, write a professional, highly insightful paragraph analyzing how well the listed audiences in the plan align with the advertiser, their brand positioning, and overall campaign goals. If no media plan was uploaded OR if the uploaded plan contains no target audiences, set this field to an empty string (\"\")."
    },
    personas: {
      type: Type.ARRAY,
      description: "Exactly 4 rich, media-planning-ready personas grounded in real audience strategy, representing distinct meaningful segments. Always generate exactly 4 personas.",
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING, description: "A 2-5 word archetype label for this consumer, e.g. 'Outdoor Active Mom' or 'Cord-Cutting Sports Fan'. A persona is an archetype, not a person: never give it a first or last name, and never write 'Name - Label' or 'Name, the Label'." },
          gender: { type: Type.STRING, description: "Gender range/breakdown, e.g. 'Skews Female (60%)' or 'Any'" },
          income: { type: Type.STRING, description: "Household income range, e.g. '$75,000 - $120,000'" },
          age: { type: Type.STRING, description: "Age range, e.g. '25 - 39'" },
          watch: { type: Type.STRING, description: "Specific media/services they watch, e.g., ad-supported CTV, YouTube, live sports" },
          browse: { type: Type.STRING, description: "Specific digital platforms and apps they browse" },
          buy: { type: Type.STRING, description: "How and where they shop the category: what they look for, where they buy (online, in store) and why. A buying habit, not an advertiser program. Name the advertiser's products, offers or retailers only if they are in the brief of record's verified advertiser facts." },
          narrative: { type: Type.STRING, description: DRIVES_DESCRIPTION },
          sourceType: { type: Type.STRING, description: "Must be 'User' if persona was explicitly specified by the user in the brief, 'RFP' if derived from uploaded media plan listed audiences, or 'ScoutAI' if it is an AI recommended / expansion audience by ScoutAI." }
        },
        required: ["name", "gender", "income", "age", "watch", "browse", "buy", "narrative", "sourceType"]
      }
    },
    takeaways: {
      type: Type.ARRAY,
      description: "Exactly 4 key takeaways. Must be specific, highly useful for media planning, and backed by cited research.",
      items: { type: Type.STRING }
    },
    recommendations: {
      type: Type.ARRAY,
      description: "Exactly 4 media planning recommendations detailing what to do, why, and which channels/tactics are affected.",
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: "Actionable recommendation title (e.g., 'Leverage Live Sports on CTV')" },
          action: { type: Type.STRING, description: "What to do specifically" },
          why: { type: Type.STRING, description: "Why it makes sense for this audience" },
          channels: { type: Type.STRING, description: "Channels affected, e.g. 'CTV, Digital Video, Programmatic Display'" }
        },
        required: ["title", "action", "why", "channels"]
      }
    },
    browserAndReach: {
      type: Type.OBJECT,
      properties: {
        overview: { type: Type.STRING, description: "Paragraph overview of browser/web reach and top domain affinity." },
        chartData: {
          type: Type.ARRAY,
          description: "Data for top relevant domains by audience share or traffic share. Between 5 and 8 items.",
          items: {
            type: Type.OBJECT,
            properties: {
              domain: { type: Type.STRING, description: "e.g., twitch.tv, nytimes.com, ign.com" },
              value: { type: Type.NUMBER, description: "The Affinity Index percentage value where 100% is average likelihood (e.g. 150 for 150%)" },
              metricType: { type: Type.STRING, description: "Must be 'Affinity Index'" },
              isModeled: { type: Type.BOOLEAN, description: "Whether this is a modeled planning proxy or syndicated data" },
              source: { type: Type.STRING, description: "Source name/date, e.g., 'Similarweb May 2026' or 'Modeled Planning Proxy'" }
            },
            required: ["domain", "value", "metricType", "isModeled", "source"]
          }
        },
        chartSource: { type: Type.STRING, description: "Brief source credit footer for the top domains chart" }
      },
      required: ["overview", "chartData", "chartSource"]
    },
    deviceTypeIndex: {
      type: Type.OBJECT,
      properties: {
        overview: { type: Type.STRING, description: "Short explanation of device/platform behavior distinguishing CTV, console, desktop/PC, mobile, tablet." },
        chartData: {
          type: Type.ARRAY,
          description: "Device/platform composition share. Values are percentages of one denominator - this audience's device usage occasions - and MUST sum to 100. Never index values: this chart renders as a pie and an index would be redrawn as a share. 4 to 6 items.",
          items: {
            type: Type.OBJECT,
            properties: {
              device: { type: Type.STRING, description: "e.g., CTV, Mobile, Desktop/PC, Tablet, Game Console" },
              value: { type: Type.NUMBER, description: "Share of this audience's device usage occasions, as a percentage. All items must sum to 100." },
              isModeled: { type: Type.BOOLEAN, description: "Whether this is modeled planning proxy" },
              source: { type: Type.STRING, description: "e.g. 'MRI-Simmons 2025' or 'eMarketer 2025'" }
            },
            required: ["device", "value", "isModeled", "source"]
          }
        },
        chartSource: { type: Type.STRING, description: "Brief source credit footer for device split chart" }
      },
      required: ["overview", "chartData", "chartSource"]
    },
    demographics: {
      type: Type.OBJECT,
      properties: {
        overview: { type: Type.STRING, description: "Paragraph overview of the demographics (age, gender, income, geo)." },
        ageChartData: {
          type: Type.ARRAY,
          description: "Age bracket split percentage data. Sums to ~100. Empty array if no dossier reports this audience's split (the server then estimates it from Census baselines).",
          items: {
            type: Type.OBJECT,
            properties: {
              range: { type: Type.STRING, description: "e.g., '18-24', '25-34', '35-44', '45-54', '55+'" },
              value: { type: Type.NUMBER, description: "Percentage value" },
              isModeled: { type: Type.BOOLEAN },
              source: { type: Type.STRING }
            },
            required: ["range", "value", "isModeled", "source"]
          }
        },
        genderChartData: {
          type: Type.ARRAY,
          description: "Gender split percentage data. Sums to ~100. Empty array if no dossier reports this audience's split.",
          items: {
            type: Type.OBJECT,
            properties: {
              gender: { type: Type.STRING, description: "e.g., Male, Female, Non-Binary/Other" },
              value: { type: Type.NUMBER, description: "Percentage value" },
              isModeled: { type: Type.BOOLEAN },
              source: { type: Type.STRING }
            },
            required: ["gender", "value", "isModeled", "source"]
          }
        },
        incomeChartData: {
          type: Type.ARRAY,
          description: "Income bracket split percentage data. Empty array if no dossier reports this audience's split.",
          items: {
            type: Type.OBJECT,
            properties: {
              bracket: { type: Type.STRING, description: "e.g., '<$50k', '$50k-$75k', '$75k-$100k', '$100k-$150k', '$150k+'" },
              value: { type: Type.NUMBER, description: "Percentage value" },
              isModeled: { type: Type.BOOLEAN },
              source: { type: Type.STRING }
            },
            required: ["bracket", "value", "isModeled", "source"]
          }
        },
        geographyNotes: { type: Type.STRING, description: "Notes on regional/DMA footprint, urban/suburban skews, or target areas." }
      },
      required: ["overview", "ageChartData", "genderChartData", "incomeChartData", "geographyNotes"]
    },
    temporalPatterns: {
      type: Type.OBJECT,
      properties: {
        overview: { type: Type.STRING, description: "Paragraph overview of digital/browsing vs CTV viewing temporal patterns." },
        dayOfWeekChartData: {
          type: Type.ARRAY,
          description: "Activity index/percentage by Day of Week. 7 items (Mon-Sun), or an empty array if no dossier reports it for this audience.",
          items: {
            type: Type.OBJECT,
            properties: {
              day: { type: Type.STRING, description: "Mon, Tue, Wed, Thu, Fri, Sat, Sun" },
              index: { type: Type.NUMBER, description: "Relative activity score (e.g. 100 = average)" },
              isModeled: { type: Type.BOOLEAN },
              source: { type: Type.STRING }
            },
            required: ["day", "index", "isModeled", "source"]
          }
        },
        hourOfDayChartData: {
          type: Type.ARRAY,
          description: "Activity index/percentage by general hour block. 6 to 12 items, or an empty array if no dossier reports it for this audience.",
          items: {
            type: Type.OBJECT,
            properties: {
              hour: { type: Type.STRING, description: "e.g., '12am-4am', '4am-8am', '8am-12pm', '12pm-4pm', '4pm-8pm', '8pm-12am'" },
              index: { type: Type.NUMBER, description: "Relative activity score" },
              isModeled: { type: Type.BOOLEAN },
              source: { type: Type.STRING }
            },
            required: ["hour", "index", "isModeled", "source"]
          }
        },
        activationNotes: { type: Type.STRING, description: "Practical time-of-day or day-of-week activation tips for CTV and digital placements." }
      },
      required: ["overview", "dayOfWeekChartData", "hourOfDayChartData", "activationNotes"]
    },
    executiveSummary: {
      type: Type.STRING,
      description: "One highly polished professional paragraph summarizing the audience opportunity and recommended media strategy."
    },
    sources: {
      type: Type.ARRAY,
      description: "Curated evidence registry: the 8-12 strongest sources actually used to ground this response, each drawn from the supplied pool of discovered URLs. Not a search log. No fabricated sources.",
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING, description: "Source name, e.g., 'MRI-Simmons', 'Statista', 'eMarketer', 'Similarweb'" },
          url: { type: Type.STRING, description: "The EXACT, full deep-link URL (e.g., https://example.com/blog/article-name) from the POOL OF REAL WEB SOURCE CITATIONS DISCOVERED. DO NOT truncate to the root domain or home page." },
          supportedClaims: { type: Type.STRING, description: "What specific demographic, behavior, or media stat this source supported in the profile" },
          tier: { type: Type.STRING, description: "Tier 1: Government/Official, Tier 2: Reputable Research/Analytics, Tier 3: Trade Press, Tier 4: Blog/Context" },
          usageType: { type: Type.STRING, description: "Primary Source, Secondary Confirmation, or Directional Context" }
        },
        required: ["name", "url", "supportedClaims", "tier", "usageType"]
      }
    },
    ctvPublishers: {
      type: Type.ARRAY,
      description: "Curated list of recommended CTV publishers to target, selected STRICTLY from the approved list of publishers conforming to the exact target count specified in the prompt.",
      items: {
        type: Type.OBJECT,
        properties: {
          publisher: { type: Type.STRING, description: "Name of the publisher, e.g., 'Hulu', 'ESPN', 'Roku', etc." },
          category: { type: Type.STRING, description: "Must be exactly one of: 'App', 'Network', 'OS'" },
          why: { type: Type.STRING, description: "A concise 1-2 sentence explanation of why this specific publisher aligns with the audience's demographics, viewing habits, or lifestyle. DO NOT mention tiers." }
        },
        required: ["publisher", "category", "why"]
      }
    },
    publisherInsights: {
      type: Type.STRING,
      description: "A highly polished paragraph explaining why the recommended publishers align with the audience, their media consumption behavior, and how this fits the overall campaign."
    },
    // additionalRfpRequirements is not asked of synthesis: the server builds it from the RFP
    // analysis (the text already exists), which keeps the stage a run cannot lose smaller.
  },
  required: [
    "intro",
    "personas",
    "takeaways",
    "recommendations",
    "browserAndReach",
    "deviceTypeIndex",
    "demographics",
    "temporalPatterns",
    "executiveSummary",
    "sources",
    "ctvPublishers",
    "publisherInsights"
  ]
};

// 3.8 takes standard lowercase JSON Schema. Converted once at startup so a schema the converter
// cannot map fails the boot, not the first generation.
const audienceProfileJsonSchema = toGeminiJsonSchema(audienceProfileSchema);

const candidateSignalSchema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      channelId: { type: Type.STRING },
      role: { type: Type.STRING, description: "One of: core, supporting, optional." },
      components: {
        type: Type.OBJECT,
        properties: {
          kpiAndFunnelFit: { type: Type.NUMBER },
          audienceAndPersonaFit: { type: Type.NUMBER },
          incrementalGapCoverage: { type: Type.NUMBER },
          dataReadiness: { type: Type.NUMBER },
          creativeReadiness: { type: Type.NUMBER },
          measurementFit: { type: Type.NUMBER },
        },
        required: ["kpiAndFunnelFit", "audienceAndPersonaFit", "incrementalGapCoverage", "dataReadiness", "creativeReadiness", "measurementFit"],
      },
      gapAddressed: { type: Type.STRING },
      evidence: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            sourceType: { type: Type.STRING },
            detail: { type: Type.STRING },
            sourceId: { type: Type.STRING },
          },
          required: ["sourceType", "detail"],
        },
      },
      activationGuidance: { type: Type.STRING },
      measurementApproach: { type: Type.STRING },
      tradeoffs: { type: Type.ARRAY, items: { type: Type.STRING } },
      allocationRationale: { type: Type.STRING },
      decisionRule: { type: Type.STRING },
    },
    required: ["channelId", "role", "components", "gapAddressed", "evidence", "activationGuidance", "measurementApproach", "tradeoffs", "allocationRationale", "decisionRule"],
  },
};
// Wrapped in an object rather than sent as a top-level array: the 3.8 structured-output docs
// only show object roots, and this call has a deterministic fallback we would rather not trip.
const candidateSignalResponseSchema = {
  type: "object",
  properties: { signals: toGeminiJsonSchema(candidateSignalSchema) },
  required: ["signals"],
};

// The products the AI reasoning layer must score. Built from the effective catalog, not the raw
// registry: a product disabled in settings must not reach the model, and a custom media type must.
function aiCandidateProducts(settings: any) {
  return resolveEffectiveProducts(settings)
    .filter((product) => product.digitalRemedyExecutable && product.recommendationEligible && product.status === "live");
}

async function generateCandidateSignals(
  audienceProfile: any,
  facts: any,
  research: Array<ResearchDossierText & { failed?: boolean }> = [],
  history = "",
  /** Whether a further attempt of this length still fits; a generation run checks its budget. */
  canTryAgain: (timeoutMs: number) => boolean = () => true,
): Promise<AiCandidateSignal[]> {
  const customNotes = new Map(
    (facts?.settings?.customProducts || []).map((product: any) => [product.productId, product.planningNotes]),
  );
  const candidates = aiCandidateProducts(facts.settings)
    .map((product) => {
      const custom = isCustomProductId(product.id);
      return {
        channelId: product.id,
        displayName: product.displayName,
        familyId: product.familyId,
        funnelRoles: product.funnelRoles,
        supportedKpis: product.supportedKpis,
        audienceSignals: product.audienceSignals,
        sourceLabels: product.sourceMetadata.sourceLabels,
        // Custom products carry no workbook evidence, so they are labelled as such and
        // given the admin's own notes to reason from rather than being passed off as
        // workbook-verified.
        ...(custom
          ? { catalogSource: "custom", planningNotes: customNotes.get(product.id) || "" }
          : { catalogSource: "digital_remedy_workbook", ...plannerGuidanceField(facts.settings, product.id) }),
      };
    });
  const promptFor = (researchChars: number) => `You are ScoutAI's media-strategy reasoning layer. Evaluate only the supplied, Digital Remedy-executable product candidates.

Code—not you—owns eligibility, availability, budget tiers, product minimums, portfolio selection, and allocation arithmetic. Do not add products, change IDs, or claim a prerequisite is present when it is unknown.

A candidate with catalogSource "custom" is a media type the Digital Remedy team added themselves. Treat it as a genuine option and score it on the same terms as the rest, using its planningNotes as the primary evidence for fit. It carries no workbook validation, so cite it as a digital_remedy_rule rather than implying workbook or research backing, and do not award it dataReadiness or creativeReadiness credit that the campaign facts do not support.

A workbook candidate may carry plannerGuidance: the Digital Remedy planning team's internal direction on when to include, skip or lean on that media type. Follow it when scoring, raising or lowering fit where its conditions match this campaign. It is internal direction, not evidence: never quote or paraphrase it in client-facing text, and never cite it as an evidence line. It does not override eligibility, minimums or budget tiers, which code enforces.

Give each candidate a role for this campaign's primary goal:
- "core": central to reaching the goal; the plan would be weaker without real budget behind it. Usually two or three candidates, rarely more than four.
- "supporting": adds reach, a funnel stage or reinforcement alongside the core media types.
- "optional": a reasonable add if budget allows, but not needed for the goal.
Judge the role from the goal, the audience and the evidence, not from the scores alone, and follow any plannerGuidance on when to lean on or skip a media type. Code uses roles to decide how much budget each media type deserves, so be discerning: labelling everything core helps no one.

Score each component from 0 to 100 using campaign-specific evidence. Keep confidence separate from fit by citing evidence source types. Provide concise activation, measurement, tradeoff, allocation-rationale, and scale/stop explanations. Do not calculate final allocations.

Your gapAddressed, evidence, tradeoff and allocation-rationale text is shown to the client and audited against the research below. An 'audience_research' evidence line must carry a finding from the RESEARCH DOSSIERS, with its figure and population as reported and the study it came from; if the dossiers do not support a point, leave it out rather than citing a study from memory. A cost, rate or benchmark the research does not report is an 'industry_benchmark' and must be worded as a planning assumption.

${EVIDENCE_RULES}

CAMPAIGN FACTS:
${JSON.stringify({
  advertiserName: facts.advertiserName,
  vertical: facts.vertical,
  primaryKpi: facts.primaryKpi,
  kpis: facts.kpis,
  funnelStages: facts.funnelStages,
  audienceDescriptions: facts.audienceDescriptions,
  audienceSignals: facts.audienceSignals.slice(0, 20),
  geography: facts.geography,
  planningMode: facts.planningMode,
  workingMediaBudget: facts.totalWorkingMediaBudget,
  normalized30DayBudget: facts.normalized30DayBudget,
  flightDays: facts.campaignFlightDays,
  existingChannelIds: facts.existingChannelIds,
  dataReadiness: facts.dataReadiness,
  creativeReadiness: facts.creativeReadiness,
}, null, 2)}

${audienceProfile?.briefOfRecord ? `${formatBriefOfRecord(audienceProfile.briefOfRecord)}\nEvery rationale, evidence line and activation note must describe this audience; do not reason about groups outside it.\n\n` : ""}AI-RESEARCHED AUDIENCE PROFILE:
${JSON.stringify({
  intro: audienceProfile?.intro,
  personas: audienceProfile?.personas,
  executiveSummary: audienceProfile?.executiveSummary,
  takeaways: audienceProfile?.takeaways,
  sources: audienceProfile?.sources?.slice?.(0, 15),
}, null, 2)}

${research.length > 0 ? `RESEARCH DOSSIERS (the evidence your rationale may cite):\n${researchForPrompt(research.map((d) => (d.label === PARTNER_DOSSIER_LABEL ? { ...d, text: condensePartnerDossier(d.text, researchChars) } : d)), researchChars)}\n\n` : ""}${history ? `${history}\n\n` : ""}ALLOWED PRODUCT CANDIDATES:
${JSON.stringify(candidates, null, 2)}

Return one signal object per allowed candidate and no other products.`;

  // Medium, not high: in testing high took ~49s of a 60s budget for near-identical scores. A slow
  // medium attempt falls back once to low (SCORING_ATTEMPTS), then once more to a cheaper low
  // try when time allows. If every try fails it throws: the run then stops and offers a retry,
  // rather than ship formula scores that would read as AI analysis.
  // What each try ran into, so the failure says whether Gemini was slow or erroring.
  const failures: string[] = [];
  const ask = async (researchChars: number, attempts: typeof SCORING_ATTEMPTS) => {
    const input = promptFor(researchChars);
    const guardMs = attempts.reduce((sum, attempt) => sum + attempt.timeoutMs, 0) + SCORING_GUARD_GRACE_MS;
    console.log(`[CHANNELS] Candidate reasoning prompt: ${input.length} chars (research capped at ${researchChars}/dossier, ${candidates.length} candidates).`);
    let settled = false;
    const response: any = await withTimeout(
      generateStructuredJsonWithFallback(getAiClient(), { input, schema: candidateSignalResponseSchema }, attempts)
        .then((r) => r.data)
        .catch((err) => {
          failures.push(describeFailedAttempts(err));
          return null;
        })
        .finally(() => { settled = true; }),
      guardMs,
      null,
    );
    if (!settled) failures.push(`no answer within ${guardMs / 1000}s`);
    else if (response && !Array.isArray(response.signals)) failures.push("answered without a signals list");
    return Array.isArray(response?.signals) ? response.signals as any[] : null;
  };
  let parsed = await ask(SCORING_RESEARCH_CHARS, SCORING_ATTEMPTS);
  if (!parsed) {
    if (canTryAgain(SCORING_LAST_ATTEMPT.timeoutMs + SCORING_GUARD_GRACE_MS)) {
      console.warn(`[CHANNELS] Candidate reasoning failed (${failures.join("; ")}); one last low-thinking try on shorter research.`);
      parsed = await ask(SCORING_LAST_ATTEMPT_RESEARCH_CHARS, [SCORING_LAST_ATTEMPT]);
    } else {
      failures.push("no time left in the run for a third try");
    }
  }
  if (!parsed) {
    console.warn(`[CHANNELS] Candidate reasoning failed: ${failures.join("; ")}`);
    throw new Error(`AI candidate reasoning returned no signals (${failures.join("; ")}).`);
  }
  const allowedIds = new Set(candidates.map((candidate) => candidate.channelId));
  return parsed.filter((signal): signal is AiCandidateSignal => signal && allowedIds.has(signal.channelId));
}

async function buildChannelStrategy(
  audienceProfile: any,
  selectedPlanOptions: any[] = [],
  budgetStrategyMode: BudgetStrategyMode = 'reallocation',
  advertiserName?: string,
  kpis?: string[],
  options?: {
    advertiserUrl?: string;
    campaignFocus?: string;
    additionalContext?: string;
    geography?: string;
    /** The footprint under the geography; absent for national. */
    geo?: GeoPlanFacts;
    workingMediaBudget?: number;
    /** The additional budget for "Add on top of RFP" and "Optimize total increased budget". */
    additionalBudget?: number;
    campaignFlightDays?: number | null;
    planningSettings?: unknown;
    requiredChannelIds?: string[];
    /** The brief's "use only these media types": exclude everything outside requiredChannelIds. */
    requiredChannelsOnly?: boolean;
    excludedChannelIds?: string[];
    candidateSignals?: AiCandidateSignal[];
    /** The research dossiers, so the channel reasoning cites findings instead of recalling studies. */
    research?: Array<ResearchDossierText & { failed?: boolean }>;
    /** Past campaigns the planner chose, for the channel reasoning (see src/research/pastPerformance). */
    history?: string;
    /** See generateCandidateSignals: whether the run has time for a further scoring try. */
    canTryAgain?: (timeoutMs: number) => boolean;
  },
) {
  const totalRfpBudget = selectedPlanOptions.reduce((acc, opt) => acc + (opt.budget || 0), 0);
  // Migrate first: a client still holding an older settings version would otherwise fail
  // validation and silently plan against defaults instead of the team's settings.
  const validatedSettings = validatePlanningSettings(migrateStoredSettings(options?.planningSettings));
  const planningSettings = validatedSettings.valid && validatedSettings.settings
    ? validatedSettings.settings
    : DEFAULT_PLANNING_SETTINGS;
  const strategyMode = normalizeBudgetStrategyMode(budgetStrategyMode);
  const mode: PlanningMode = selectedPlanOptions.length === 0 ? "greenfield" : strategyMode;
  const signals = profileSignals(audienceProfile);
  const uploadedWorkingMediaBudget = selectedPlanOptions
    .flatMap((option) => option.placements || [])
    .filter((placement) => {
      const raw = placement.mediaType || placement.productType || placement.placementName || placement.publisher || "";
      const canonical = normalizeRawChannel(raw).canonicalId;
      return !isNonMediaItem(raw) && !isNonMediaItem(canonical);
    })
    .reduce((sum, placement) => sum + (Number(placement.budget) || 0), 0);
  // The RFP's own media budget, which every budget choice starts from. Uploads whose lines carry
  // no dollars fall back to the brief's budget, then to the plan options' stated totals.
  const rfpMediaBudget = uploadedWorkingMediaBudget > 0
    ? uploadedWorkingMediaBudget
    : Number(options?.workingMediaBudget) > 0
      ? Number(options?.workingMediaBudget)
      : totalRfpBudget;
  const strategyBudget = mode === "greenfield"
    ? { allocatedBudget: rfpMediaBudget, additionalBudget: 0 }
    : resolveStrategyBudget(strategyMode, rfpMediaBudget, options?.additionalBudget);
  const resolvedBudget = strategyBudget.allocatedBudget;
  const facts = buildCampaignFacts({
    advertiserName,
    advertiserUrl: options?.advertiserUrl,
    // Plans generated before the brief of record existed fall back to inference in the engine.
    audienceType: audienceProfile?.briefOfRecord?.audienceType,
    kpis,
    campaignFocus: options?.campaignFocus,
    additionalContext: options?.additionalContext,
    // The uploaded RFP's own words, so a brief that rules out a media type is honoured.
    mediaDirections: [
      audienceProfile?.additionalRfpRequirements?.rfpSummary,
      ...(audienceProfile?.additionalRfpRequirements?.rfpAsksAndQuestions || []),
      audienceProfile?.additionalRfpRequirements?.additionalNotes,
    ].filter((text): text is string => typeof text === "string" && text.length > 0),
    audienceDescriptions: signals.audienceDescriptions,
    audienceSignals: signals.audienceSignals,
    geography: options?.geography || "United States",
    geo: options?.geo,
    workingMediaBudget: resolvedBudget,
    campaignFlightDays: options?.campaignFlightDays,
    planningMode: mode,
    selectedPlanOptions,
    requiredChannelIds: options?.requiredChannelIds,
    requiredChannelsOnly: options?.requiredChannelsOnly,
    excludedChannelIds: options?.excludedChannelIds,
    planningSettings,
    ctvPublishers: audienceProfile?.ctvPublishers,
  });
  // Must match the catalog the candidates were generated from, or scores for custom
  // media types get silently dropped and they fall back to heuristic defaults.
  const candidateIds = aiCandidateProducts(planningSettings).map((product) => product.id);
  const allowedSignalIds = new Set(candidateIds);
  const suppliedSignals = Array.isArray(options?.candidateSignals)
    ? options.candidateSignals.filter((signal) => signal && allowedSignalIds.has(signal.channelId))
    : [];
  const aiSignals = suppliedSignals.length > 0 ? suppliedSignals : await generateCandidateSignals(audienceProfile, facts, options?.research ?? audienceProfile?.researchSnapshot?.dossiers ?? [], options?.history ?? "", options?.canTryAgain);
  // Every candidate must carry real AI reasoning. The engine can score a product without one,
  // but those formula scores and stock rationales would be shown as analysis.
  const signalled = new Set(aiSignals.map((signal) => signal.channelId));
  const unscored = candidateIds.filter((id) => !signalled.has(id));
  if (unscored.length > 0) {
    throw new Error(`AI candidate reasoning is missing for ${unscored.length} of ${candidateIds.length} media types (${unscored.join(", ")}).`);
  }
  const mediaPlan = buildMediaRecommendationPlan(facts, aiSignals);

  const toLegacyEvaluation = (candidate: any) => {
    const allocation = mediaPlan.channels.find((channel) => channel.channelId === candidate.product.id);
    return {
      channelName: candidate.product.displayName,
      canonicalId: candidate.product.legacyCanonicalId,
      isRecommended: Boolean(allocation),
      audienceFit: Math.round(candidate.components.audienceAndPersonaFit / 10),
      goalMatch: Math.round(candidate.components.kpiAndFunnelFit / 10),
      score: Math.round((candidate.recommendationScore / 10) * 10) / 10,
      mediaConsumptionEvidence: candidate.evidence[0]?.detail || candidate.gapAddressed,
      whyItEarnsASpot: candidate.eligibilityFailures[0] || candidate.gapAddressed,
      suggestedAllocationPercent: allocation?.allocationPercent,
      channelId: candidate.product.id,
      recommendationStatus: candidate.status,
      confidence: candidate.confidence,
      allocationDollars: allocation?.allocationDollars,
    };
  };

  const rfpChannels = facts.existingChannelIds
    .map((channelId) => mediaPlan.evaluatedCandidates.find((candidate) => candidate.product.id === channelId))
    .filter(Boolean)
    .map(toLegacyEvaluation);
  const recommendedIds = new Set(mediaPlan.channels.map((channel) => channel.channelId));
  const scoutAiRecommendedChannels = mediaPlan.evaluatedCandidates
    .filter((candidate) => recommendedIds.has(candidate.product.id) && !facts.existingChannelIds.includes(candidate.product.id))
    .map(toLegacyEvaluation);

  return {
    rfpChannels,
    scoutAiRecommendedChannels,
    executiveInsight: mediaPlan.channels.length > 0
      ? `${mode === "asIs"
          ? `The uploaded plan is used as is: ${mediaPlan.selectedMediaTypeCount} media type(s) at their uploaded dollars ($${mediaPlan.workingMediaBudget.toLocaleString()}), with nothing added or moved.`
          : mode === "incremental"
          ? `ScoutAI kept ${rfpChannels.length} RFP media type(s) at their RFP budgets and allocated the additional $${mediaPlan.workingMediaBudget.toLocaleString()} across ${mediaPlan.selectedMediaTypeCount} new media type(s).`
          : mode === "grow"
            ? `ScoutAI allocated the combined $${mediaPlan.workingMediaBudget.toLocaleString()} ($${rfpMediaBudget.toLocaleString()} RFP + $${strategyBudget.additionalBudget.toLocaleString()} additional) across ${mediaPlan.selectedMediaTypeCount} media type(s).`
            : `ScoutAI allocated the full $${mediaPlan.workingMediaBudget.toLocaleString()} working media budget across ${mediaPlan.selectedMediaTypeCount} media type(s).`}${mode === "asIs" ? "" : ` The normalized 30-day budget permits ${mediaPlan.maxMediaTypes} automatic selection(s)${facts.requiredChannelIds.length > 0 ? `, with ${facts.requiredChannelIds.length} planner-required override(s) allowed beyond that cap` : ""}.`}`
      : "No channel cleared all deterministic availability, prerequisite, budget, and portfolio constraints; resolve the listed conditions before allocation.",
    budgetStrategyMode: strategyMode,
    ...(mode === "greenfield" ? {} : { additionalBudget: strategyBudget.additionalBudget, rfpMediaBudget }),
    totalRfpBudget: mediaPlan.workingMediaBudget,
    analyzedPlanNames: selectedPlanOptions.map(p => p.name),
    generatedAt: new Date().toISOString(),
    manualIncludedChannelIds: facts.requiredChannelIds,
    manualExcludedChannelIds: facts.excludedChannelIds,
    mediaPlan,
    ctvPublishers: audienceProfile?.ctvPublishers,
  };
}

// API: Parse media plan spreadsheet using OpenAI Code Interpreter (gpt-5.6)
// The RFP reading, for one document or (with rfpPackageInstructions) the files it came with.
function rfpParseInstructions(fileNameLine: string): string {
  return `You are an expert RFP analysis and media strategy agent for Digital Remedy.
You have been provided with an uploaded document (PDF/Word/Text) which represents a Request for Proposal (RFP), brief, or client guidelines.
${fileNameLine}
PDF documents may contain text, embedded data tables, diagrams, workflow charts, or screenshots/images of campaign specifications or past performance.

--- DIGITAL REMEDY OFFICIAL COMPANY CONTEXT ---
${companyOverview}

SOLUTIONS & CAPABILITIES:
${JSON.stringify(mainSolutionCategories, null, 2)}
${JSON.stringify(digitalRemedyCapabilities, null, 2)}
${JSON.stringify(digitalRemedyCtvPublishers, null, 2)}

CRITICAL GROUNDING & PLACEMENT RULES:
1. Digital Remedy capabilities MUST BE GROUNDED STRICTLY on the Digital Remedy Context provided above.
2. DO NOT make up, invent, or speculate about any unlisted proprietary tools or services.
3. ABSOLUTELY DO NOT INVENT PSEUDO-PLACEMENTS OR POPULATE THE PLACEMENTS ARRAY WITH AUDIENCES/GUIDELINES IF THERE IS NO PRE-EXISTING STRUCTURED MEDIA PLAN TABLE IN THE PDF!
   - If the uploaded document is an RFP, brief, or set of general campaign guidelines without an explicit pre-existing media plan placement schedule (e.g. no pre-defined publisher line items, CPMs, and budgets provided by the client), set "placements": [] (an empty array) and set "hasExplicitPlacements": false.
   - ONLY populate the "placements" array if the document explicitly contains pre-defined structured media placement line items (e.g. a media plan table with specific placement names, publisher names, pricing structures, and budgets).

YOUR MISSION & EXECUTION STEPS:
1. Use Python code_interpreter (with pypdf, pdfplumber, fitz / PyMuPDF, pdf2image, PIL, or text extraction) to thoroughly inspect ALL pages of the PDF or document, analyzing all text, embedded tables, figures, diagrams, and image/screenshot content across every page.
2. Identify all advertiser details, requested capabilities, campaign goals/KPIs, target audience parameters, geographies, flight dates, budget (if specified), submission due dates, payment terms, reporting requirements, and specific questions directed at Digital Remedy.
3. Build a structured capability matching list evaluating every specific requirement in the RFP against Digital Remedy's official context.

OUTPUT REQUIREMENT:
Output ONLY a raw JSON object with NO markdown code block wrapping:
{
  "isRfpDocument": true,
  "hasExplicitPlacements": false,
  "rfpSummary": "Concise executive summary of what the RFP is requesting...",
  "rfpAsksAndQuestions": [
    "Specific ask or question 1...",
    "Specific ask or question 2..."
  ],
  "digitalRemedyCapabilityMatches": [
    {
      "rfpAsk": "Specific requirement or question from the RFP",
      "digitalRemedySolution": "Name of official Digital Remedy solution/capability",
      "capabilityDetails": "Grounded explanation of how Digital Remedy fulfills this requirement",
      "isSupported": true
    }
  ],
  "extractedMetadata": {
    "advertiserName": "The advertiser (the brand the campaign is for) as the document names it, e.g. View Boston. If the document never names it, use the file name when the file name clearly contains the brand (e.g. 'Media RFP 2026 - View Boston.pdf' gives View Boston). Otherwise an empty string. Never a form label or heading such as 'Account / Advertiser', 'Client Name' or 'Brand', and never the agency issuing the RFP on the brand's behalf or Digital Remedy.",
    "websiteUrl": "The advertiser's website address (e.g. www.viewboston.com) only if the document states one; otherwise an empty string. Never a spec, label or other text.",
    "budget": 100000,
    "kpis": ["Primary Objective: Drive Individual Ticket Sales (Goal: 510,000 tickets)", "ROAS of at least $4", "Incremental reach"],
    "flightDates": "April 1 to December 31, 2026",
    "targetAudiences": ["Parents (Families): Age 35-55, HHI $115K+", "Fitness Enthusiasts: Age 18-64", "Celebration Seekers: Age 21-72", "Weekend Warriors: Age 21-40", "Booked Boston Stays / Visitors"],
    "geographies": ["Greater Boston Area (Boston + 30 mi)", "Boston Urban Dwellers (Boston + 8 mi)", "Prudential Vicinity (Building + 2 mi)", "National (US)"],
    "submissionDueDate": "10 am EST Tuesday, March 10th",
    "paymentTerms": "90-day payment terms; invoices sent first 3 business days following month media ran",
    "reportingRequirements": ["Weekly reporting on Mondays", "Viewthrough Website Visits & Purchase Page Visits", "Conversions & Revenue", "Campaign-to-Date & Current Week Reach & Frequency"]
  },
  "placements": []
}`;
}

const PACKAGE_ROLE_DESCRIPTIONS: Record<PackageFileRole, string> = {
  rfp: "the RFP itself",
  reference: "an attachment to the RFP",
  geo_list: "a location list attached to the RFP",
  media_plan: "a media plan attached to the RFP; its placements are read separately, so it is not among your files",
};

// Appended when the RFP came as several files. They are read in one call so that a reference
// from one to another ("the ports in Attachment B") resolves: read apart, neither side knows.
function rfpPackageInstructions(files: RfpPackageFile[]): string {
  const clean = (name: string) => name.replace(/["\n\r]/g, "").slice(0, 200);
  return `

--- THIS RFP ARRIVED AS ${files.length} FILES ---
They are one request. The files:
${files.map((file) => `- "${clean(file.name)}": ${PACKAGE_ROLE_DESCRIPTIONS[file.role]}`).join("\n")}

PACKAGE RULES:
1. When a file refers to another ("the ports in Attachment B", "see the attached market list"), find that file among the ones above and use what it holds. Put a location list's locations in "geographies" (with the city and state when the file gives them; past 40 entries, summarize as e.g. "47 ports (full list in <file>)"), and its audiences, budgets and dates in their fields.
2. Name files exactly as listed above, never by their path in the sandbox.
3. Add these fields to the JSON object:
  "referencedAttachments": every attachment, appendix, exhibit, schedule or separate document any file refers to: [{"name": "Attachment B (Port List)", "foundInFile": "<the listed file that is it, or null when none of them is>"}]. An empty array when no file refers to another.
  "metadataSources": for each extractedMetadata field you filled, the listed file it came from, e.g. {"budget": "<file>", "geographies": "<file>"}.
  "conflicts": only when two files state different values for the same field: [{"field": "advertiserName" | "websiteUrl" | "budget" | "flightDates" | "submissionDueDate" | "geographies", "values": [{"value": "...", "sourceFile": "<file>"}]}]. For "geographies", each value is that file's locations in one line, e.g. "Boston, Providence" or "MA, NH, RI"; a list that only adds detail to the RFP's places is agreement. Use the RFP's value in extractedMetadata. An empty array when the files agree.
4. Add "sourceFile" (a listed file name) to each digitalRemedyCapabilityMatches item: the file the ask came from.`;
}

function spreadsheetParseInstructions(): string {
  return `You are an expert media plan extraction agent. You have been given a media plan spreadsheet with potentially multiple sheets.
Some of these sheets may contain extremely large reference lists (e.g., lists of thousands of zip codes, DOOH venues, or creative specs) which are NOT media plan placements. Loading or parsing these massive sheets will cause timeouts or memory crashes. You must bypass them.

Your goal is to write and run Python code using pandas/openpyxl to inspect and extract ONLY the active media plan placements sheets (typically containing between 10 to 300 rows and representing publishers/networks, placements, ad types, CPM, budgets).

To achieve maximum performance and avoid server timeouts, you MUST base your Python execution on the following highly optimized script template. Note how it uses openpyxl in read_only=True mode to inspect sheet names first without loading any data into memory, and skips massive or auxiliary sheets before loading them with pandas.

### Highly Optimized Python Script Template:
\`\`\`python
import pandas as pd
import openpyxl
import json
import re
import os

def parse_media_plan(file_path):
    # Determine if file is CSV
    if file_path.lower().endswith('.csv'):
        try:
            df = pd.read_csv(file_path)
            return parse_dataframe(df, sheet_name="Main Plan")
        except Exception as e:
            print(f"Error reading CSV: \${e}")
            return []

    # 1. Use openpyxl in read_only mode to quickly inspect sheets without loading data
    try:
        wb = openpyxl.load_workbook(file_path, read_only=True)
        all_sheets = wb.sheetnames
        wb.close()
    except Exception as e:
        print(f"Error reading workbook sheets: \${e}")
        return []
    
    # 2. Filter sheets by name first to avoid loading huge reference/spec sheets
    exclude_keywords = ['zip', 'venue', 'location', 'spec', 'audience', 'creative', 'contacts', 'log', 'reference', 'readme', 'guidelines', 'sheet2', 'metadata']
    candidate_sheets = []
    for s in all_sheets:
        s_lower = s.lower()
        if any(kw in s_lower for kw in exclude_keywords):
            continue
        candidate_sheets.append(s)
    
    # If all sheets were filtered out, fallback to all sheets except extremely obvious reference ones
    if not candidate_sheets:
        candidate_sheets = [s for s in all_sheets if not any(kw in s.lower() for kw in ['zip', 'venue', 'location', 'spec'])]
    
    if not candidate_sheets:
        candidate_sheets = all_sheets
        
    all_placements = []

    # pandas drops merged cells, so the workbook is opened once in full mode to see them.
    # .xls (which openpyxl cannot open) falls back to pandas without merge handling.
    try:
        full_wb = openpyxl.load_workbook(file_path, data_only=True)
    except Exception as e:
        print(f"Merged-cell read unavailable, using pandas only: \${e}")
        full_wb = None
    
    # 3. Process candidate sheets
    for sheet in candidate_sheets:
        try:
            if full_wb is not None:
                df, row_span = load_sheet_with_merges(full_wb[sheet])
            else:
                df = pd.read_excel(file_path, sheet_name=sheet, header=None)
                row_span = {}
            if df.dropna(how='all').empty:
                continue
        except Exception as e:
            print(f"Error loading sheet \${sheet}: \${e}")
            continue
            
        placements = parse_dataframe(df, sheet_name=sheet, row_span=row_span)
        all_placements.extend(placements)
        
        # Safeguard overall output size to avoid token truncation
        if len(all_placements) >= 500:
            all_placements = all_placements[:500]
            break
            
    return all_placements

def load_sheet_with_merges(ws):
    rows = [list(r) for r in ws.iter_rows(values_only=True)]
    width = max((len(r) for r in rows), default=0)
    rows = [r + [None] * (width - len(r)) for r in rows]
    # Excel keeps a merged cell's value only in its top-left cell. A plan that merges one CPM,
    # budget and impression total down several line items would otherwise give the first line
    # everything and the rest nothing. Fill each merge down its first column (filling across
    # would turn a one-cell section header like "Option A" into a full row) and record how many
    # rows it covers, so a shared budget or impression total is split rather than repeated.
    row_span = {}
    for rng in ws.merged_cells.ranges:
        r0, c0 = rng.min_row - 1, rng.min_col - 1
        if r0 >= len(rows) or c0 >= width:
            continue
        top = rows[r0][c0]
        last = min(rng.max_row, len(rows))
        n = last - r0
        for r in range(r0, last):
            rows[r][c0] = top
            if n > 1:
                row_span[(r, c0)] = n
    return pd.DataFrame(rows), row_span

def parse_dataframe(df, sheet_name="Main Plan", row_span=None):
    row_span = row_span or {}
    if df.empty:
        return []

    # Dynamic header search
    keywords = ['publisher', 'site', 'placement', 'budget', 'cpm', 'rate', 'units', 'ad type', 'buy type', 'cost', 'net cost', 'gross cost']
    
    header_idx = -1
    max_matches = 0
    
    for idx, row in df.iterrows():
        if idx > 25:
            break
        row_str = [str(val).lower() for val in row.values if pd.notna(val)]
        matches = sum(1 for val in row_str if any(kw in val for kw in keywords))
        if matches > max_matches:
            max_matches = matches
            header_idx = idx
            
    if header_idx == -1 or max_matches < 2:
        cols = [str(c).strip() for c in df.columns]
        df.columns = cols
        data_df = df
    else:
        # A sub-header row under the header (e.g. "TYPE" / "Value" under a merged "Location" or
        # "Pricing Structure") names the real columns. Read as data, it leaves the rate under the
        # wrong column, so it is joined to its parent instead.
        header_cols = []
        sub_row = df.iloc[header_idx + 1].values if header_idx + 1 < len(df) else []
        sub_vals = [str(v).strip().lower() for v in sub_row if pd.notna(v) and str(v).strip() != ""]
        is_sub_header = len(sub_vals) >= 2 and all(len(v) <= 20 and not re.match(r'^[\\d$.,%\\s-]+$', v) for v in sub_vals) and any(v in ['type', 'value', 'details', 'detail', 'name', 'rate', 'start', 'end'] for v in sub_vals)
        if is_sub_header:
            own_row = df.iloc[header_idx].values
            parent_row = df.iloc[header_idx].ffill().values
            for c_idx in range(len(own_row)):
                own = str(own_row[c_idx]).strip() if pd.notna(own_row[c_idx]) else ""
                child = str(sub_row[c_idx]).strip() if pd.notna(sub_row[c_idx]) else ""
                parent = str(parent_row[c_idx]).strip() if pd.notna(parent_row[c_idx]) else ""
                if child and (own or parent):
                    header_cols.append(f"\${own or parent} \${child}")
                else:
                    header_cols.append(own or child or f"Col_\${c_idx}")
            header_idx += 1
        elif header_idx > 0:
            parent_row = df.iloc[header_idx - 1].ffill().values
            child_row = df.iloc[header_idx].values
            for c_idx in range(len(child_row)):
                p_val = str(parent_row[c_idx]).strip() if c_idx < len(parent_row) and pd.notna(parent_row[c_idx]) else ""
                c_val = str(child_row[c_idx]).strip() if pd.notna(child_row[c_idx]) else ""
                if p_val and p_val.lower() not in ['nan', 'unnamed:']:
                    if c_val and c_val.lower() not in ['nan', 'unnamed:'] and c_val.lower() != p_val.lower():
                        header_cols.append(f"\${p_val} \${c_val}")
                    else:
                        header_cols.append(p_val)
                else:
                    header_cols.append(c_val if c_val and c_val.lower() not in ['nan', 'unnamed:'] else f"Col_\${c_idx}")
        else:
            header_cols = [str(val).strip() if pd.notna(val) else f"Col_\${c_idx}" for c_idx, val in enumerate(df.iloc[header_idx].values)]
            
        df.columns = header_cols
        data_df = df.iloc[header_idx + 1:].copy()
        
    col_mapping = {}
    col_indices = {}
    for idx_col, col in enumerate(data_df.columns):
        col_lower = str(col).lower()
        if 'perf' in col_lower or 'adv' in col_lower:
            col_mapping['advPerformance'] = col
            col_indices['advPerformance'] = idx_col
        elif 'media' in col_lower:
            col_mapping['mediaType'] = col
            col_indices['mediaType'] = idx_col
        elif 'product' in col_lower:
            col_mapping['productType'] = col
            col_indices['productType'] = idx_col
        elif 'publisher' in col_lower or 'network' in col_lower or 'partner' in col_lower:
            col_mapping['publisher'] = col
            col_indices['publisher'] = idx_col
        elif ('placement' in col_lower and 'type' not in col_lower) or 'package' in col_lower or 'item' in col_lower:
            col_mapping['placementName'] = col
            col_indices['placementName'] = idx_col
        elif 'audience' in col_lower or 'target' in col_lower or 'segment' in col_lower:
            col_mapping['audience'] = col
            col_indices['audience'] = idx_col
        elif 'start' in col_lower:
            col_mapping['startDate'] = col
            col_indices['startDate'] = idx_col
        elif 'end' in col_lower:
            col_mapping['endDate'] = col
            col_indices['endDate'] = idx_col
        elif 'flight' in col_lower or 'duration' in col_lower or ('date' in col_lower and 'start' not in col_lower and 'end' not in col_lower):
            col_mapping['flightDates'] = col
            col_indices['flightDates'] = idx_col
        elif 'loc' in col_lower and 'type' in col_lower:
            col_mapping['locationType'] = col
            col_indices['locationType'] = idx_col
        elif 'loc' in col_lower or 'geo' in col_lower or 'market' in col_lower:
            col_mapping['locationDetails'] = col
            col_indices['locationDetails'] = idx_col
        elif ('pricing' in col_lower and 'type' in col_lower) or 'pricing structure type' in col_lower:
            col_mapping['pricingStructureType'] = col
            col_indices['pricingStructureType'] = idx_col
        elif 'pricing' in col_lower or 'structure' in col_lower or 'rate' in col_lower or 'cpm' in col_lower:
            col_mapping['pricingStructureDetails'] = col
            col_indices['pricingStructureDetails'] = idx_col
        elif any(kw in col_lower for kw in ['budget', 'cost', 'spend', 'total cost', 'net cost']):
            col_mapping['budget'] = col
            col_indices['budget'] = idx_col
        elif any(kw in col_lower for kw in ['impression', 'imp', 'unit', 'qty', 'volume', 'count', 'quantity']):
            col_mapping['impressions'] = col
            col_indices['impressions'] = idx_col
        elif 'size' in col_lower or 'creative' in col_lower or 'dimension' in col_lower:
            col_mapping['adSizes'] = col
            col_indices['adSizes'] = idx_col
        elif 'note' in col_lower or 'comment' in col_lower or 'instruction' in col_lower:
            col_mapping['notes'] = col
            col_indices['notes'] = idx_col

    # Handle merged Location header over Type & blank/Detail column
    if 'locationType' in col_indices and 'locationDetails' not in col_mapping:
        loc_type_idx = col_indices['locationType']
        if loc_type_idx + 1 < len(data_df.columns):
            next_col = data_df.columns[loc_type_idx + 1]
            col_mapping['locationDetails'] = next_col

    # Fallbacks for common alternative naming
    for idx_col, col in enumerate(data_df.columns):
        col_lower = str(col).lower()
        if 'publisher' not in col_mapping and ('site' in col_lower or 'vendor' in col_lower):
            col_mapping['publisher'] = col
        if 'mediaType' not in col_mapping and ('ad type' in col_lower or 'format' in col_lower or 'channel' in col_lower):
            col_mapping['mediaType'] = col
        if 'productType' not in col_mapping and ('tier' in col_lower or 'placement type' in col_lower):
            col_mapping['productType'] = col
        if 'pricingStructureType' not in col_mapping and ('buy type' in col_lower or 'pricing model' in col_lower or 'model' in col_lower):
            col_mapping['pricingStructureType'] = col
        if 'pricingStructureDetails' not in col_mapping and ('rate' in col_lower or 'cpm' in col_lower or 'cost/m' in col_lower):
            col_mapping['pricingStructureDetails'] = col
        if 'impressions' not in col_mapping and ('units' in col_lower or 'qty' in col_lower):
            col_mapping['impressions'] = col
        if 'locationType' not in col_mapping and ('geography' in col_lower):
            col_mapping['locationType'] = col
        if 'startDate' not in col_mapping and 'flightDates' not in col_mapping and ('date' in col_lower or 'flight' in col_lower or 'duration' in col_lower):
            col_mapping['flightDates'] = col

    col_positions = {k: list(data_df.columns).index(v) for k, v in col_mapping.items()}

    placements = []
    current_section = ""

    for row_idx, row in data_df.iterrows():
        non_nulls = [str(v).strip() for v in row.values if pd.notna(v) and str(v).strip() != ""]
        if len(non_nulls) == 1 or (len(non_nulls) == 2 and not any(k in col_mapping for k in ['budget', 'publisher'])):
            cell_text = non_nulls[0]
            cell_lower = cell_text.lower()
            if any(kw in cell_lower for kw in ['option', 'tier', 'scenario', 'package', 'budget option', 'plan a', 'plan b', 'plan c', 'alternative', 'breakout']):
                current_section = cell_text
                continue

        p_val = lambda k: str(row[col_mapping[k]]).strip() if k in col_mapping and pd.notna(row[col_mapping[k]]) else ""
        
        pub = p_val('publisher')
        place = p_val('placementName')
        budget_str = p_val('budget')
        
        if not pub and not place and not budget_str:
            continue
        # An unlabeled totals row carries only numbers; it is a sum of the lines above, not a line.
        if not any(p_val(k) for k in ['mediaType', 'productType', 'publisher', 'placementName', 'audience']):
            continue
        if any(kw in pub.lower() for kw in ['total', 'summary', 'disclaimer', 'notes', 'grand total']):
            continue
        if any(kw in place.lower() for kw in ['total', 'summary', 'disclaimer', 'notes', 'grand total']):
            continue
            
        def clean_numeric(val):
            if not val: return 0.0
            cleaned = re.sub(r'[^\\d.]', '', val)
            try:
                return float(cleaned)
            except ValueError:
                return 0.0
                
        # A budget or impression total merged across N line items belongs to the group, so each
        # line carries an even share and the plan total still matches the spreadsheet.
        span = lambda k: row_span.get((row_idx, col_positions[k]), 1) if k in col_positions else 1
        budget = clean_numeric(budget_str)
        impressions = clean_numeric(p_val('impressions'))
        if span('budget') > 1:
            budget = round(budget / span('budget'), 2)
        if span('impressions') > 1:
            impressions = round(impressions / span('impressions'))
        rate_val = p_val('pricingStructureDetails')
        
        perf_val = p_val('advPerformance').lower()
        adv_perf = "No"
        if any(kw in perf_val for kw in ['yes', 'y', 'true', '1', 'active']):
            adv_perf = "Yes"
        elif any(kw in perf_val for kw in ['no', 'n', 'false', '0']):
            adv_perf = "No"
        else:
            adv_perf = "No" if not perf_val else ("Yes" if perf_val == "yes" else "No")
            
        start_date = p_val('startDate')
        end_date = p_val('endDate')
        flight_dates = p_val('flightDates')
        if (not start_date or not end_date) and flight_dates:
            parts = re.split(r'\\s+(?:to|-|through)\\s+|\\s*-\\s*', flight_dates, maxsplit=1)
            if len(parts) == 2:
                if not start_date: start_date = parts[0].strip()
                if not end_date: end_date = parts[1].strip()
            elif len(parts) == 1 and parts[0]:
                if not start_date: start_date = parts[0].strip()

        # Build plan/option label
        if current_section and sheet_name and sheet_name.lower() not in ['sheet1', 'main plan', 'media plan']:
            full_plan_name = f"\${sheet_name} - \${current_section}"
        elif current_section:
            full_plan_name = current_section
        else:
            full_plan_name = sheet_name or "Main Plan"

        # Handle Ad Serving, Advanced Measurement & Product Type edge cases
        raw_media_type = p_val('mediaType')
        raw_product_type = p_val('productType')

        m_low = raw_media_type.lower()
        p_low = raw_product_type.lower()
        pl_low = place.lower()

        if any(kw in m_low or kw in p_low or kw in pl_low for kw in ['ad serving', 'ad server', 'serving fee', '3rd party ad serving', 'third party ad serving']):
            extracted_media_type = 'Ad Serving'
            extracted_product_type = raw_product_type or 'Ad Server Fees'
        elif any(kw in p_low for kw in ['halo', 'incrementality']) and (not raw_media_type or m_low in ['standard', 'display', 'other']):
            extracted_media_type = 'Advanced Measurement'
            extracted_product_type = 'Halo Effect Study' if 'halo' in p_low else 'Incrementality'
        elif any(kw in m_low for kw in ['measurement', 'advanced measurement', 'halo', 'incrementality']):
            extracted_media_type = 'Advanced Measurement'
            if 'halo' in p_low:
                extracted_product_type = 'Halo Effect Study'
            elif 'incrementality' in p_low:
                extracted_product_type = 'Incrementality'
            else:
                extracted_product_type = raw_product_type or 'Measurement Study'
        else:
            extracted_media_type = raw_media_type or 'Display'
            extracted_product_type = raw_product_type or 'Standard'

        placements.append({
            'planName': full_plan_name,
            'advPerformance': adv_perf,
            'mediaType': extracted_media_type,
            'productType': extracted_product_type,
            'placementName': place,
            'publisher': pub or 'Unknown Publisher',
            'audience': p_val('audience') or 'All Users',
            'startDate': start_date,
            'endDate': end_date,
            'locationType': p_val('locationType') or 'National',
            'locationDetails': p_val('locationDetails') or 'National',
            'pricingStructureType': p_val('pricingStructureType') or 'CPM',
            'pricingStructureDetails': rate_val or 'CPM',
            'budget': budget,
            'impressions': impressions,
            'adSizes': p_val('adSizes') or 'Flexible',
            'notes': p_val('notes')
        })
    return placements

# Find the uploaded file in the environment
files = [f for f in os.listdir('.') if os.path.isfile(f) and f != 'main.py']
if not files:
    files = [f for f in os.listdir('/mnt/data') if os.path.isfile(f)] if os.path.exists('/mnt/data') else []

if files:
    target_file = files[0]
    results = parse_media_plan(target_file)
    print(json.dumps(results, indent=2))
else:
    print("[]")
\`\`\`

Write a Python script that implements the above logic, execute it in the sandboxed environment with Code Interpreter on the uploaded spreadsheet, and print the raw JSON output list directly. Ensure no markdown wrapping is in the final printed response output.`;
}

const SINGLE_FILE_REQUEST = "Please read this file, extract the media placements using Python code_interpreter, and output them as a clean JSON array.";
const PACKAGE_REQUEST = "Please read these files together as one RFP using Python code_interpreter, and output the JSON object described.";
// Part of the package cache key: bump when the package instructions change what a package reads to.
const RFP_PACKAGE_VERSION = "1";

// A model reply that is not the JSON asked for. The raw reply goes back as details, as it always has.
class PlanParseError extends Error {
  constructor(message: string, readonly details: string) {
    super(message);
  }
}

function parseModelJson(outputText: string, fileName: string): any {
  let jsonText = outputText.trim();
  if (jsonText.startsWith("```")) {
    jsonText = jsonText.replace(/^```[a-zA-Z]*\n/, "").replace(/\n```$/, "");
  }
  try {
    return JSON.parse(jsonText.trim());
  } catch (parseErr) {
    console.error(`Failed to parse LLM response text as JSON for "${fileName}":`, parseErr);
    console.log("Raw response output_text was:", outputText);
    throw new PlanParseError(`Failed to parse "${fileName}" into valid JSON.`, outputText);
  }
}

async function runPlanParse(openai: OpenAI, fileIds: string[], instructions: string, request: string): Promise<string> {
  const response = await openai.responses.create({
    model: "gpt-5.6",
    tools: [
      {
        type: "code_interpreter",
        container: { type: "auto", memory_limit: "4g" },
      },
    ],
    input: [
      {
        role: "user",
        content: [
          ...fileIds.map((fileId) => ({ type: "input_file" as const, file_id: fileId })),
          { type: "input_text" as const, text: request },
        ],
      },
    ],
    instructions,
  });
  return response.output_text || "";
}

// A lone document is read as an RFP and a lone spreadsheet as a media plan, as before packages.
function isDocumentUpload(name: string, mimeType: string): boolean {
  const lower = name.toLowerCase();
  return [".pdf", ".doc", ".docx", ".rtf", ".txt"].some((ext) => lower.endsWith(ext)) || mimeType.includes("pdf");
}

const PACKAGE_ROLES: PackageFileRole[] = ["rfp", "media_plan", "geo_list", "reference"];

function packageRoles(raw: unknown, names: string[]): PackageFileRole[] {
  try {
    const roles = typeof raw === "string" ? JSON.parse(raw) : null;
    if (Array.isArray(roles) && roles.length === names.length && roles.every((role) => PACKAGE_ROLES.includes(role))) return roles;
  } catch {}
  return guessFileRoles(names);
}

const planUpload = multer({ dest: os.tmpdir(), limits: { fileSize: MAX_PACKAGE_FILE_BYTES, files: MAX_PACKAGE_FILES } });

// "file" is the single upload every caller sent before packages; "files" is a package.
const receivePlanFiles: express.RequestHandler = (req, res, next) => {
  planUpload.fields([{ name: "file", maxCount: 1 }, { name: "files", maxCount: MAX_PACKAGE_FILES }])(req, res, (err: any) => {
    if (!err) return next();
    const message = err?.code === "LIMIT_FILE_SIZE"
      ? `Each file must be under ${Math.round(MAX_PACKAGE_FILE_BYTES / 1024 / 1024)} MB.`
      : err?.code === "LIMIT_FILE_COUNT" || err?.code === "LIMIT_UNEXPECTED_FILE"
        ? `Upload at most ${MAX_PACKAGE_FILES} files at once.`
        : "The upload could not be read.";
    res.status(400).json({ error: message, details: err?.message || String(err) });
  });
};

interface UploadedPlanFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
  hash: string;
  role: PackageFileRole;
}

app.post("/api/parse-plan", receivePlanFiles, async (req, res) => {
  // Prevent Express or Node from timing out socket connections on this long-running parsing endpoint
  req.socket.setTimeout(0);
  // A large plan can take minutes to read, past Cloudflare's 100-second limit on a silent request.
  holdOpenForLongRequest(req, res);

  const fields = (req.files || {}) as Record<string, Express.Multer.File[]>;
  const received = [...(fields.file || []), ...(fields.files || [])];
  console.log(`[API /api/parse-plan] Request received. files: ${received.map((file) => file.originalname).join(", ") || "none"}`);

  const tempPaths = received.map((file) => file.path);
  const openaiFileIds: string[] = [];
  const cleanUp = async (openai?: OpenAI) => {
    for (const tempPath of tempPaths) {
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch (cleanupErr) {
        console.error("Failed to delete local temp file:", cleanupErr);
      }
    }
    for (const fileId of openai ? openaiFileIds : []) {
      try {
        await openai!.files.delete(fileId);
        console.log(`[API /api/parse-plan] Cleaned up OpenAI file: ${fileId}`);
      } catch (openaiCleanupErr) {
        console.error("Failed to delete file from OpenAI:", openaiCleanupErr);
      }
    }
  };

  if (received.length === 0) {
    res.status(400).json({ error: "No file was uploaded." });
    return;
  }

  let openai: OpenAI;
  try {
    openai = getOpenaiClient();
  } catch (initErr: any) {
    await cleanUp();
    res.status(500).json({ error: "Media plan parser service configuration error.", details: initErr.message || initErr });
    return;
  }

  try {
    const names = received.map((file, index) => file.originalname || `upload-${index + 1}`);
    const roles = received.length === 1
      ? [isDocumentUpload(names[0], received[0].mimetype || "") ? "rfp" as const : "media_plan" as const]
      : packageRoles(req.body?.roles, names);
    const files: UploadedPlanFile[] = received.map((file, index) => {
      // OpenAI reads a file by its extension, which multer's temp name drops.
      const extensionPath = file.path + (path.extname(names[index]) || ".xlsx");
      fs.renameSync(file.path, extensionPath);
      tempPaths.push(extensionPath);
      const buffer = fs.readFileSync(extensionPath);
      return {
        name: names[index],
        mimeType: file.mimetype || "application/octet-stream",
        buffer,
        // The parser version is part of the key so a parser fix re-reads files parsed before it.
        hash: crypto.createHash("sha256").update(MEDIA_PLAN_PARSER_VERSION).update(buffer).digest("hex"),
        role: roles[index],
      };
    });
    const packageFiles: RfpPackageFile[] = files.map((file) => ({ name: file.name, role: file.role }));
    console.log(`[API /api/parse-plan] Files: ${files.map((file) => `${file.name} (${file.role}, ${file.hash.slice(0, 12)})`).join("; ")}`);

    const ignoreCache = req.body?.ignoreCache === "true" || req.body?.ignoreCache === true || req.query?.ignoreCache === "true";
    if (ignoreCache) console.log(`[API /api/parse-plan] CACHE BYPASS requested. Re-running full AI analysis.`);
    const cachedEntry = (key: string) => (ignoreCache ? undefined : mediaPlanParseCache.get(key));
    const remember = (key: string, filename: string, placements: any[], rfpAnalysis: any) => {
      mediaPlanParseCache.set(key, { placements, rfpAnalysis, filename, hash: key, timestamp: Date.now() });
      saveMediaPlanCacheToDisk(mediaPlanParseCache);
    };
    const uploadToOpenai = async (file: UploadedPlanFile) => {
      const uploaded = await openai.files.create({
        file: await toFile(file.buffer, file.name, { type: file.mimeType }),
        purpose: "assistants",
      });
      openaiFileIds.push(uploaded.id);
      console.log(`[API /api/parse-plan] Uploaded "${file.name}" to OpenAI: ${uploaded.id}`);
      return uploaded.id;
    };

    // Each file's progress, for the upload's file list: the files read together finish together.
    const progress = (group: UploadedPlanFile[], status: "reading" | "done" | "cached") => {
      for (const file of group) sendLongRequestProgress(res, { file: file.name, status });
    };

    const extractPlacements = async (file: UploadedPlanFile) => {
      const hit = cachedEntry(file.hash);
      progress([file], hit ? "cached" : "reading");
      if (hit) {
        console.log(`[API /api/parse-plan] CACHE HIT for "${file.name}": ${hit.placements.length} placements.`);
        return { placements: hit.placements, cached: true };
      }
      const outputText = await runPlanParse(openai, [await uploadToOpenai(file)], spreadsheetParseInstructions(), SINGLE_FILE_REQUEST);
      const parsed = parseModelJson(outputText, file.name);
      const placements: any[] = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.placements) ? parsed.placements : [];
      remember(file.hash, file.name, placements, null);
      progress([file], "done");
      console.log(`[API /api/parse-plan] Read ${placements.length} placements from "${file.name}".`);
      return { placements, cached: false };
    };

    // Everything but the media plans is read in one call, so references between files resolve.
    const readTogether = files.filter((file) => file.role !== "media_plan");
    const analyzeRfp = async () => {
      const cleanName = (name: string) => name.replace(/["\n\r]/g, "").slice(0, 200);
      const primary = readTogether.find((file) => file.role === "rfp") ?? readTogether[0];
      // The package key covers every file and its role, since the instructions list them all.
      const key = files.length === 1
        ? files[0].hash
        : crypto.createHash("sha256").update(`package-${RFP_PACKAGE_VERSION}`).update(files.map((file) => `${file.hash}:${file.role}`).sort().join("|")).digest("hex");
      const hit = cachedEntry(key);
      progress(readTogether, hit ? "cached" : "reading");
      if (hit) {
        console.log(`[API /api/parse-plan] CACHE HIT for the RFP reading of ${files.length} file(s).`);
        return { placements: hit.placements, rfpAnalysis: hit.rfpAnalysis ?? null, cached: true };
      }
      const instructions = files.length === 1
        ? rfpParseInstructions(`The uploaded file is named: "${cleanName(primary.name)}"`)
        : rfpParseInstructions(`The RFP file is named: "${cleanName(primary.name)}"`) + rfpPackageInstructions(packageFiles);
      const fileIds = await Promise.all(readTogether.map(uploadToOpenai));
      const outputText = await runPlanParse(openai, fileIds, instructions, files.length === 1 ? SINGLE_FILE_REQUEST : PACKAGE_REQUEST);
      const parsed = parseModelJson(outputText, primary.name);
      const placements: any[] = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.placements) ? parsed.placements : [];
      const rfpAnalysis = normalizeRfpAnalysis(parsed, packageFiles, placements.length);
      remember(key, primary.name, placements, rfpAnalysis);
      progress(readTogether, "done");
      console.log(`[API /api/parse-plan] Read the RFP from ${readTogether.length} file(s): ${placements.length} placements, ${rfpAnalysis ? "RFP analyzed" : "no RFP analysis"}.`);
      return { placements, rfpAnalysis, cached: false };
    };

    console.log(`[API /api/parse-plan] Requesting parsing from gpt-5.6 with code_interpreter...`);
    const mediaPlans = files.filter((file) => file.role === "media_plan");
    const [planResults, rfpResult] = await Promise.all([
      Promise.all(mediaPlans.map(extractPlacements)),
      readTogether.length > 0 ? analyzeRfp() : Promise.resolve(null),
    ]);

    // Two media plans can both have a sheet called "Media Plan", so each keeps its file's name.
    const placements = [
      ...(rfpResult?.placements ?? []),
      ...planResults.flatMap((result, index) => mediaPlans.length > 1
        ? result.placements.map((placement: any) => ({ ...placement, planName: `${path.parse(mediaPlans[index].name).name} - ${placement?.planName || "Main Plan"}` }))
        : result.placements),
    ];
    const cached = planResults.every((result) => result.cached) && (rfpResult?.cached ?? true);
    res.json({ success: true, placements, rfpAnalysis: rfpResult?.rfpAnalysis ?? null, cached, files: packageFiles });
  } catch (error: any) {
    if (error instanceof PlanParseError) {
      res.status(500).json({ error: error.message, details: error.details });
    } else {
      console.error("Error in /api/parse-plan:", error);
      res.status(500).json({ error: "Failed to parse media plan.", details: error.message || error });
    }
  } finally {
    await cleanUp(openai);
  }
});

// API: Standalone Media Plan Channel Strategy Analysis
app.post("/api/analyze-media-plan", async (req, res) => {
  try {
    const {
      audienceProfile,
      selectedPlanOptions,
      budgetStrategyMode,
      advertiserName,
      advertiserUrl,
      kpis,
      campaignFocus,
      additionalContext,
      geography,
      workingMediaBudget,
      additionalBudget,
      campaignFlightDays,
      planningSettings,
      requiredChannelIds,
      requiredChannelsOnly,
      excludedChannelIds,
      candidateSignals,
    } = req.body;
    const selectedOptions = Array.isArray(selectedPlanOptions) ? selectedPlanOptions : [];
    if (selectedOptions.length === 0 && !(Number(workingMediaBudget) > 0)) {
      res.status(400).json({ error: "A selected plan option or positive working media budget is required for analysis." });
      return;
    }
    console.log(`[API /api/analyze-media-plan] Running channel strategy analysis for ${selectedOptions.length} option(s)...`);
    const channelStrategy = await buildChannelStrategy(
      audienceProfile,
      selectedOptions,
      normalizeBudgetStrategyMode(budgetStrategyMode),
      advertiserName,
      kpis,
      // A re-plan reads the footprint saved with the plan, which the client cannot alter.
      { advertiserUrl, campaignFocus, additionalContext: typeof additionalContext === "string" ? additionalContext.slice(0, 500) : undefined, geography, geo: geoPlanFacts(rehydrateGeoSnapshot(audienceProfile?.geoTargeting)), workingMediaBudget, additionalBudget: Number(additionalBudget) || 0, campaignFlightDays, planningSettings, requiredChannelIds, requiredChannelsOnly: requiredChannelsOnly === true, excludedChannelIds, candidateSignals },
    );
    res.json({ success: true, channelStrategy });
  } catch (err: any) {
    console.error("Error in /api/analyze-media-plan:", err);
    res.status(500).json({ error: "Failed to analyze media plan.", details: err.message || err });
  }
});

// API: Read the live global Planning Settings. Any signed-in user may read.
app.get("/api/settings", async (_req, res) => {
  try {
    const record = await (await getStorage()).getCurrentSettings();
    res.json({ success: true, settings: record.settings, revision: record.revision, updatedAt: record.updatedAt, updatedBy: record.updatedBy });
  } catch (err: any) {
    console.error("Error loading settings:", err);
    res.status(500).json({ error: "Failed to load planning settings", details: err.message });
  }
});

// API: Read a specific historical settings revision.
// Opening a saved plan loads the revision it was generated against, so a later settings
// change cannot quietly move the numbers under a plan somebody already saved.
app.get("/api/settings/revisions/:revision", async (req, res) => {
  try {
    const revision = Number(req.params.revision);
    if (!Number.isInteger(revision) || revision < 1) {
      res.status(400).json({ error: "Revision must be a positive integer." });
      return;
    }
    const record = await (await getStorage()).getSettingsRevision(revision);
    if (!record) {
      res.status(404).json({ error: `Settings revision ${revision} was not found.` });
      return;
    }
    res.json({ success: true, settings: record.settings, revision: record.revision, updatedAt: record.updatedAt, updatedBy: record.updatedBy });
  } catch (err: any) {
    console.error("Error loading settings revision:", err);
    res.status(500).json({ error: "Failed to load settings revision", details: err.message });
  }
});

// API: Write the global Planning Settings. Admin-only once ADMIN_PASSWORD is configured.
app.put("/api/settings", requireAdmin, async (req, res) => {
  logUsageOnFinish(req, res, "settings_save");
  try {
    const record = await (await getStorage()).saveSettings(req.body, actorName(req));
    res.json({ success: true, settings: record.settings, revision: record.revision });
  } catch (err: any) {
    console.error("Error saving settings:", err);
    // Validation failures are the caller's fault, not the server's.
    const status = /^Invalid planning settings/.test(err.message || "") ? 400 : 500;
    res.status(status).json({ error: "Failed to save planning settings", details: err.message });
  }
});

// API: Reset Planning Settings to defaults (recorded as a new revision, not a rollback).
app.post("/api/settings/reset", requireAdmin, async (req, res) => {
  try {
    const record = await (await getStorage()).saveSettings(DEFAULT_PLANNING_SETTINGS, actorName(req));
    res.json({ success: true, settings: record.settings, revision: record.revision });
  } catch (err: any) {
    console.error("Error resetting settings:", err);
    res.status(500).json({ error: "Failed to reset settings", details: err.message });
  }
});

// API: Read the live CTV publisher list.
app.get("/api/ctv-publishers", async (_req, res) => {
  try {
    const record = await (await getStorage()).getCurrentPublishers();
    res.json({ success: true, publishers: record.publishers, revision: record.revision });
  } catch (err: any) {
    console.error("Error loading CTV publishers:", err);
    res.status(500).json({ error: "Failed to load CTV publishers", details: err.message });
  }
});

// API: Write the CTV publisher list. Admin-only once ADMIN_PASSWORD is configured.
app.put("/api/ctv-publishers", requireAdmin, async (req, res) => {
  try {
    const record = await (await getStorage()).savePublishers(req.body?.publishers || req.body, actorName(req));
    res.json({ success: true, publishers: record.publishers, revision: record.revision });
  } catch (err: any) {
    console.error("Error saving CTV publishers:", err);
    const status = /^Invalid CTV publishers/.test(err.message || "") ? 400 : 500;
    res.status(status).json({ error: "Failed to save CTV publishers", details: err.message });
  }
});

// ---- ScoutAI prompt library ----
// Ready-made ScoutAI prompts, shared by every planner. Anyone signed in reads them; only an admin
// edits them (requireAdmin), with a revision check so two admins cannot overwrite each other.

app.get("/api/scout-prompts", async (_req, res) => {
  try {
    const record = await (await getStorage()).getScoutPrompts();
    res.json({ success: true, prompts: mergeWithDefaults(record?.prompts), revision: record?.revision ?? 0, updatedAt: record?.updatedAt ?? null, updatedBy: record?.updatedBy ?? null });
  } catch (err: any) {
    console.error("Error loading ScoutAI prompts:", err);
    res.status(500).json({ error: "Failed to load the ScoutAI prompts", details: err.message });
  }
});

const saveScoutPromptLibrary = async (req: any, res: any, prompts: unknown) => {
  const baseRevision = Number(req.body?.baseRevision);
  if (!Number.isInteger(baseRevision) || baseRevision < 0) {
    res.status(428).json({ error: "The library revision you edited is required.", code: "REVISION_REQUIRED" });
    return;
  }
  const validation = validatePromptLibrary(prompts);
  if (!validation.valid) {
    res.status(400).json({ error: "The prompt library has problems to fix before it can be saved.", reasons: validation.errors });
    return;
  }
  try {
    const record = await (await getStorage()).saveScoutPrompts(validation.prompts, actorName(req), baseRevision);
    res.json({ success: true, prompts: record.prompts, revision: record.revision, updatedAt: record.updatedAt, updatedBy: record.updatedBy });
  } catch (err: any) {
    if (err instanceof RevisionConflictError) {
      res.status(409).json({ error: "Someone else changed the prompt library while you were editing. Reload it and make your change again.", code: "REVISION_CONFLICT", currentRevision: err.currentRevision });
      return;
    }
    console.error("Error saving ScoutAI prompts:", err);
    res.status(500).json({ error: "Failed to save the ScoutAI prompts", details: err.message });
  }
};

app.put("/api/scout-prompts", requireAdmin, (req, res) => saveScoutPromptLibrary(req, res, req.body?.prompts));
app.post("/api/scout-prompts/reset", requireAdmin, (req, res) => saveScoutPromptLibrary(req, res, DEFAULT_SCOUT_PROMPTS));

// API: Reset CTV Publishers to CSV defaults.
app.post("/api/ctv-publishers/reset", requireAdmin, async (req, res) => {
  try {
    const record = await (await getStorage()).savePublishers(DEFAULT_CTV_PUBLISHERS, actorName(req));
    res.json({ success: true, publishers: record.publishers, revision: record.revision });
  } catch (err: any) {
    console.error("Error resetting CTV publishers:", err);
    res.status(500).json({ error: "Failed to reset CTV publishers", details: err.message });
  }
});

// Custom logos are returned as data URLs rather than written to /assets/pub-logos/.
// A file written to the container disk disappears on the next redeploy and is invisible
// to other instances, so a logo uploaded that way would silently vanish for everyone else.
// The data URL travels inside the publishers record, which is genuinely shared.
const MAX_LOGO_BYTES = 64 * 1024;

function logoMimeFromFilename(filename: string): string {
  const ext = (filename.split(".").pop() || "").toLowerCase();
  if (ext === "png") return "image/png";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "svg") return "image/svg+xml";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  return "application/octet-stream";
}

function buildLogoDataUrl(filename: string, buffer: Buffer): { logoUrl?: string; error?: string } {
  const mime = logoMimeFromFilename(filename);
  if (!mime.startsWith("image/")) {
    return { error: "Unsupported image type. Use PNG, JPG, SVG, WEBP or GIF." };
  }
  if (buffer.length > MAX_LOGO_BYTES) {
    return { error: `Logo is ${Math.round(buffer.length / 1024)}KB; please upload an image under ${MAX_LOGO_BYTES / 1024}KB.` };
  }
  return { logoUrl: `data:${mime};base64,${buffer.toString("base64")}` };
}

app.post("/api/ctv-publishers/upload-logo", requireAdmin, upload.single("logo"), (req, res) => {
  try {
    if (req.file) {
      // multer uses disk storage (dest: os.tmpdir()), so req.file.buffer is always
      // undefined here - the upload has to be read back from req.file.path.
      try {
        const buffer = fs.readFileSync(req.file.path);
        const result = buildLogoDataUrl(req.file.originalname, buffer);
        if (result.error) {
          res.status(400).json({ error: result.error });
          return;
        }
        res.json({ success: true, logoUrl: result.logoUrl });
      } finally {
        fs.unlink(req.file.path, () => {});
      }
      return;
    }
    if (req.body?.base64 && req.body?.filename) {
      const rawBase64 = req.body.base64.replace(/^data:image\/\w+;base64,/, "");
      const result = buildLogoDataUrl(req.body.filename, Buffer.from(rawBase64, "base64"));
      if (result.error) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ success: true, logoUrl: result.logoUrl });
      return;
    }
    res.status(400).json({ error: "No image file or base64 provided." });
  } catch (err: any) {
    console.error("Error uploading logo:", err);
    res.status(500).json({ error: "Failed to upload logo", details: err.message });
  }
});

// API: Login. The app is still behind one shared credential, but each person supplies
// a display name so plan writes can be attributed. The name is returned to the client
// inside a signed, HTTP-only cookie - never trusted from a request body.
function sharedCredentialsMatch(username: unknown, password: unknown): boolean {
  const configuredUser = (process.env.TEST_USER || "").trim();
  const configuredPassword = (process.env.TEST_PASSWORD || "").trim();
  if (!configuredUser || !configuredPassword || typeof username !== "string" || typeof password !== "string") return false;
  return username.trim() === configuredUser && password.trim() === configuredPassword;
}

// Names already in use, suggested as someone types theirs at sign-in so the same person does not
// end up as "TJ" on some plans and "T.J. Pascal" on others. The service is public, so names are
// only suggested to someone who has already typed the team's username and password; that is why
// the form asks for those first. Rebuilt at most once a minute: it reads every plan summary and
// the usage log, and it is called as people type.
let knownPeopleCache: { at: number; people: KnownPerson[] } | null = null;
const KNOWN_PEOPLE_TTL_MS = 60_000;

app.post("/api/auth/name-suggestions", async (req, res) => {
  const { username, password, query } = req.body || {};
  if (!isPasswordLoginEnabled() || !sharedCredentialsMatch(username, password)) {
    res.json({ names: [] });
    return;
  }
  try {
    if (!knownPeopleCache || Date.now() - knownPeopleCache.at > KNOWN_PEOPLE_TTL_MS) {
      const storage = await getStorage();
      const [plans, events, config, people] = await Promise.all([
        storage.listPlans({ includeArchived: true }),
        storage.listUsageEvents(""),
        storage.getDashboardConfig(),
        loadPeopleIndex(),
      ]);
      // Suggest each person's current name, so a merged person is not offered under an old one.
      const logins = withCanonicalActors(events.filter((e) => e.action === "login"), people);
      knownPeopleCache = { at: Date.now(), people: knownPeople(withCanonicalAuthors(plans, people), logins, config.excludedNames) };
    }
    const names = suggestNames(knownPeopleCache.people, typeof query === "string" ? query.slice(0, 60) : "");
    res.json({ names: names.map(({ name, plans }) => ({ name, plans })) });
  } catch (err: any) {
    // Suggestions are a convenience; sign-in still works without them.
    console.error("[AUTH] Name suggestions failed:", err?.message || err);
    res.json({ names: [] });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    if (!isPasswordLoginEnabled()) {
      res.status(403).json({ success: false, error: "Sign in with your Google account." });
      return;
    }
    const { username, password, displayName, adminPassword } = req.body || {};
    const configuredUser = (process.env.TEST_USER || "").trim();
    const configuredPassword = (process.env.TEST_PASSWORD || "").trim();

    if (!configuredUser || !configuredPassword) {
      console.error("[AUTH] TEST_USER or TEST_PASSWORD environment variable is not configured.");
      res.status(500).json({ success: false, error: "Authentication credentials not configured on the server." });
      return;
    }

    const name = sanitizeDisplayName(displayName);
    if (!name) {
      res.status(400).json({ success: false, error: "Please enter your name so saved plans can be attributed." });
      return;
    }

    if (!sharedCredentialsMatch(username, password)) {
      res.status(401).json({ success: false, error: "Invalid username or password." });
      return;
    }

    const configuredAdminPassword = (process.env.ADMIN_PASSWORD || "").trim();
    const suppliedAdminPassword = typeof adminPassword === "string" ? adminPassword.trim() : "";
    if (configuredAdminPassword && suppliedAdminPassword && suppliedAdminPassword !== configuredAdminPassword) {
      res.status(401).json({ success: false, error: "Invalid administrator password." });
      return;
    }
    const isAdmin = Boolean(configuredAdminPassword) && suppliedAdminPassword === configuredAdminPassword;
    if (removedPersonNamed(await loadPeopleIndex(), name)) {
      res.status(403).json({ success: false, error: "Your access to AI Plan Agent has been removed. Ask an administrator." });
      return;
    }

    const user: SessionUser = { name, isAdmin, role: isAdmin ? "admin" : "user", issuedAt: Date.now() };
    const token = createSessionToken(user);
    setSessionCookie(res, user);
    setStaffDeviceCookie(res, name);
    logUsage(req, "login", { actor: name });
    console.log(`[AUTH] '${name}' signed in${isAdmin ? " as an administrator" : ""}.`);
    res.json({ success: true, token, user: sessionView(user) });
  } catch (err: any) {
    console.error("[AUTH ERROR] Error processing login:", err);
    res.status(500).json({ success: false, error: "Internal authentication error." });
  }
});

// API: Who am I? The client uses this instead of a localStorage timestamp, so a session
// cannot be resurrected by editing browser storage.
app.get("/api/auth/me", async (req, res) => {
  const issued = readSession(req);
  const actual = getActualSession(req);
  if (!issued || !actual) {
    res.status(401).json({ authenticated: false });
    return;
  }
  // The cookie always holds the real role (plus any "view as"), never the narrowed one, or viewing
  // as an editor would make the admin one. A Google session picks up a rename or role change from
  // the people directory here, and someone no longer an admin loses "view as".
  const next = applyViewAs(actual).viewAs ? actual : { ...actual, viewAs: undefined };
  if (next.name !== issued.name || next.role !== issued.role || next.isAdmin !== issued.isAdmin || next.viewAs !== issued.viewAs) setSessionCookie(res, next);
  const token = createSessionToken(next);
  // Renewed on every app load, so planners already signed in when this shipped get the mark too.
  setStaffDeviceCookie(res, next.name);
  res.json({ authenticated: true, token, user: sessionView(applyViewAs(next), next), adminPasswordConfigured: isAdminPasswordConfigured() });
});

// "View as": an admin sees the app as an editor or a user, enforced by the server, to check what
// those roles get. Switching back reads the real session, so it works from any view.
app.post("/api/auth/view-as", (req, res) => {
  const actual = getActualSession(req);
  if (!actual || actual.role !== "admin") {
    res.status(403).json({ error: "Only administrators can view the app as another role.", code: "FORBIDDEN" });
    return;
  }
  const role = req.body?.role ?? null;
  if (role !== null && role !== "editor" && role !== "user") {
    res.status(400).json({ error: "View as editor, user, or null to stop." });
    return;
  }
  const { viewAs: _previous, ...own } = actual;
  const next: SessionUser = role ? { ...own, viewAs: role } : own;
  setSessionCookie(res, next);
  console.log(`[AUTH] '${actual.name}' is ${role ? `viewing the app as ${role}` : "back to their own role"}.`);
  res.json({ success: true, token: createSessionToken(next), user: sessionView(applyViewAs(next), next) });
});

// What the sign-in screen offers. The client id is public by design: Google sign-in runs in the browser.
app.get("/api/auth/config", (_req, res) => {
  res.json({ googleClientId: googleClientId() || null, passwordLogin: isPasswordLoginEnabled(), allowedDomains: allowedEmailDomains() });
});

// API: Sign in with Google. The browser sends the ID token Google gave it; the server verifies it
// (src/server/googleIdToken.ts) and takes the name from the people directory, adding the person
// on their first sign-in. The OAuth client is Internal to the Workspace, and the domain is checked
// here as well, so a misconfigured client can never let an outside account in.
const PEOPLE_SAVE_ATTEMPTS = 3;
app.post("/api/auth/google", async (req, res) => {
  const clientId = googleClientId();
  if (!clientId) {
    res.status(503).json({ success: false, error: "Google sign-in is not configured on the server." });
    return;
  }
  let identity;
  try {
    identity = await verifyGoogleIdToken(req.body?.credential, { clientId, allowedDomains: allowedEmailDomains() });
  } catch (err: any) {
    if (!(err instanceof GoogleTokenError)) console.error("[AUTH] Google sign-in could not be verified:", err);
    res.status(err instanceof GoogleTokenError ? 401 : 502).json({ success: false, error: err instanceof GoogleTokenError ? err.message : "Google sign-in could not be checked just now. Try again." });
    return;
  }
  try {
    const storage = await getStorage();
    let person;
    // Two people signing in for the first time at once both write the directory; the loser re-reads.
    for (let attempt = 1; ; attempt++) {
      const record = await storage.getPeople();
      const result = ensurePerson(record.people, identity.email, identity.name, new Date().toISOString());
      person = result.person;
      if (!result.changed) break;
      try {
        await storage.savePeople({ people: result.people, departments: record.departments }, person.displayName, record.revision);
        forgetPeopleCaches();
        console.log(`[AUTH] First Google sign-in for ${person.email} as '${person.displayName}'.`);
        break;
      } catch (err) {
        if (!(err instanceof RevisionConflictError) || attempt >= PEOPLE_SAVE_ATTEMPTS) throw err;
      }
    }
    if (person.accessRemovedAt) {
      console.log(`[AUTH] Refused Google sign-in for ${person.email}: access removed.`);
      res.status(403).json({ success: false, error: "Your access to AI Plan Agent has been removed. Ask an administrator." });
      return;
    }
    const role = roleFor(person.email, person, adminEmails());
    const user: SessionUser = { name: person.displayName, email: person.email, role, isAdmin: role !== "user", issuedAt: Date.now() };
    const token = createSessionToken(user);
    setSessionCookie(res, user);
    setStaffDeviceCookie(res, user.name);
    logUsage(req, "login", { actor: user.name, kind: "google" });
    console.log(`[AUTH] '${user.name}' <${user.email}> signed in with Google as ${role}.`);
    res.json({ success: true, token, user: sessionView(user) });
  } catch (err: any) {
    console.error("[AUTH ERROR] Google sign-in failed:", err);
    res.status(500).json({ success: false, error: "Internal authentication error." });
  }
});

// The people directory, for Settings -> People. Every name ever recorded comes with it, so an
// admin can give the names someone typed before Google sign-in to that person.
app.get("/api/people", requirePeopleAdmin, async (_req, res) => {
  try {
    const storage = await getStorage();
    const [record, plans, events] = await Promise.all([storage.getPeople(), storage.listPlans({ includeArchived: true }), storage.listUsageEvents("")]);
    const names = knownPeople(plans, events).map(({ name, plans, lastSeenAt }) => ({ name, plans, lastSeenAt }));
    res.json({ success: true, ...record, names, adminEmails: adminEmails() });
  } catch (err: any) {
    res.status(500).json({ error: "Failed to load people", details: err?.message || String(err) });
  }
});

app.put("/api/people", requirePeopleAdmin, async (req, res) => {
  const expectedRevision = Number(req.body?.revision);
  if (!Number.isInteger(expectedRevision) || expectedRevision < 0) {
    res.status(400).json({ error: "The people list's revision is missing." });
    return;
  }
  try {
    const storage = await getStorage();
    const current = await storage.getPeople();
    const edit = applyPeopleEdit(current.people, req.body?.people, allowedEmailDomains(), req.body?.departments ?? current.departments, {
      by: actorName(req),
      at: new Date().toISOString(),
    });
    if ("error" in edit) {
      res.status(400).json({ error: edit.error });
      return;
    }
    // Neither an ADMIN_EMAILS account nor the admin saving can be locked out from here.
    const me = getSession(req)?.email;
    const lockedOut = edit.people.find((p) => p.accessRemovedAt && (adminEmails().includes(p.email) || p.email === me));
    if (lockedOut) {
      res.status(400).json({ error: lockedOut.email === me ? "You cannot remove your own access." : `${lockedOut.email} is in ADMIN_EMAILS, so their access cannot be removed here.` });
      return;
    }
    const record = await storage.savePeople(edit, actorName(req), expectedRevision);
    forgetPeopleCaches();
    console.log(`[PEOPLE] Directory saved by '${actorName(req)}' (r${record.revision}).`);
    res.json({ success: true, ...record, adminEmails: adminEmails() });
  } catch (err: any) {
    if (err instanceof RevisionConflictError) {
      res.status(409).json({ error: "Someone else changed the people list. Reload it and make your change again.", code: "REVISION_CONFLICT", currentRevision: err.currentRevision });
      return;
    }
    res.status(500).json({ error: "Failed to save people", details: err?.message || String(err) });
  }
});

app.post("/api/auth/logout", (_req, res) => {
  clearSessionCookie(res);
  res.json({ success: true });
});

// --- SHARED PLANS API ----------------------------------------------------------
// Every plan is visible to every signed-in user. Writes are versioned and attributed:
// each save bumps a revision, and a save against a stale revision is refused with 409
// rather than silently overwriting whatever somebody else just did.

function trimmedOrUndefined(value: unknown, maxLength: number): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, maxLength) : undefined;
}

function planPayloadFromBody(body: any) {
  const { title, advertiserName, settingsRevision, payload } = body || {};
  const cleanPayload = payload && typeof payload === "object" ? payload : {};
  return {
    title: trimmedOrUndefined(title, 200) || "Untitled Plan",
    advertiserName: trimmedOrUndefined(advertiserName, 200),
    settingsRevision: Number.isInteger(settingsRevision) ? settingsRevision : null,
    // Preview fields are derived here rather than trusted from the client, so the list
    // view can never disagree with the payload it claims to summarize.
    audienceDescription: trimmedOrUndefined((cleanPayload as any).audienceDescription, 500),
    geography: trimmedOrUndefined((cleanPayload as any).geography, 100),
    campaignFocus: trimmedOrUndefined((cleanPayload as any).campaignFocus, 100),
    url: trimmedOrUndefined((cleanPayload as any).url, 500),
    payload: cleanPayload,
  };
}

function respondToStorageError(res: any, err: any, context: string) {
  if (err instanceof RevisionConflictError) {
    res.status(409).json({
      error: "This plan was changed by someone else while you were editing. Reload it and reapply your changes.",
      code: "REVISION_CONFLICT",
      currentRevision: err.currentRevision,
    });
    return;
  }
  if (err instanceof PlanNotFoundError) {
    res.status(404).json({ error: err.message, code: "NOT_FOUND" });
    return;
  }
  console.error(`Error in ${context}:`, err);
  res.status(500).json({ error: `Failed to ${context}`, details: err?.message || String(err) });
}

// List every saved plan. Returns metadata only - payloads are fetched on open, so the
// sidebar stays fast no matter how many plans accumulate.
app.get("/api/plans", async (req, res) => {
  try {
    const includeArchived = req.query.includeArchived === "true";
    const plans = withCanonicalAuthors(await (await getStorage()).listPlans({ includeArchived }), await loadPeopleIndex());
    res.json({ success: true, plans });
  } catch (err: any) {
    respondToStorageError(res, err, "list plans");
  }
});

app.get("/api/plans/:id", async (req, res) => {
  try {
    const plan = await (await getStorage()).getPlan(req.params.id);
    if (!plan) {
      res.status(404).json({ error: `Plan '${req.params.id}' was not found.`, code: "NOT_FOUND" });
      return;
    }
    res.json({ success: true, plan: withCanonicalAuthors([plan], await loadPeopleIndex())[0] });
  } catch (err: any) {
    respondToStorageError(res, err, "load plan");
  }
});

app.post("/api/plans", async (req, res) => {
  try {
    const input = planPayloadFromBody(req.body);
    const storage = await getStorage();
    const plan = await storage.createPlan({ ...input, actor: actorName(req) });
    await recordOriginal(storage, plan, actorName(req));
    logUsage(req, "plan_create", { planId: plan.id, advertiserName: plan.advertiserName });
    res.status(201).json({ success: true, plan });
  } catch (err: any) {
    respondToStorageError(res, err, "save plan");
  }
});

// Update requires the revision the client last read, supplied via If-Match or the body.
app.put("/api/plans/:id", async (req, res) => {
  try {
    const headerRevision = Number(req.get("If-Match"));
    const bodyRevision = Number(req.body?.expectedRevision);
    const expectedRevision = Number.isInteger(headerRevision) ? headerRevision : bodyRevision;

    if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
      res.status(428).json({
        error: "An If-Match revision is required to update a plan.",
        code: "REVISION_REQUIRED",
      });
      return;
    }

    const input = planPayloadFromBody(req.body);
    const storage = await getStorage();
    await refreshCampaignRecap(storage, { id: req.params.id, settingsRevision: input.settingsRevision }, input.payload);
    // Replacing the plan's media plan is a big enough change to always get its own checkpoint.
    const reason = req.body?.checkpointReason === "media_plan" ? "media_plan" : "editing";
    await checkpointBeforeWrite(storage, req.params.id, reason, actorName(req));
    const plan = await storage.updatePlan(req.params.id, { ...input, actor: actorName(req) }, expectedRevision);
    if (reason === "media_plan") logUsage(req, "media_plan_upload", { planId: plan.id, advertiserName: plan.advertiserName, detail: (input.payload as any)?.profile?.channelStrategy?.budgetStrategyMode });
    res.json({ success: true, plan });
  } catch (err: any) {
    respondToStorageError(res, err, "update plan");
  }
});

// ---- Manual QA audit of a saved plan ----
// The same audit, fix and verify steps a generation runs, on demand. Nothing changes until a
// planner approves it: the audit returns the fixes Gemini proposes, and only the ones sent back
// to /apply are written, re-verified and saved against the revision that was audited.

function auditInputsFromPlan(plan: any): { profile: any; inputs: AuditInputs } {
  const payload = (plan?.payload || {}) as any;
  if (!payload.profile || typeof payload.profile !== "object") throw Object.assign(new Error("This plan has no profile to audit."), { status: 422 });
  // A copy: callers rewrite it in place, then checkpoint `plan` for History, which must still hold
  // what the plan said before.
  const profile = structuredClone(payload.profile);
  const mediaPlan = profile.channelStrategy?.mediaPlan;
  const dossiers = Array.isArray(profile.researchSnapshot?.dossiers) ? profile.researchSnapshot.dossiers : [];
  const budget = Number(mediaPlan?.workingMediaBudget) || Number(String(payload.budget || "").replace(/[^0-9.]/g, "")) || 0;
  const flightDays = Number(mediaPlan?.flightDays) || Number(payload.campaignLength) || null;
  return {
    profile,
    inputs: {
      briefBlock: formatBriefOfRecord(profile.briefOfRecord),
      campaignLine: campaignLineFrom({
        advertiser: plan.advertiserName || payload.url || "",
        kpis: Array.isArray(payload.kpis) ? payload.kpis : [],
        campaignFocus: payload.campaignFocus || "",
        geography: geographyForPrompt(payload.geography, payload.geographyConfig).replace(/\n/g, "; "),
        workingMediaBudget: budget,
        flightDays,
        targetPersonas: Array.isArray(payload.targetPersonas) ? payload.targetPersonas : [],
        uploadedPlan: Boolean(profile.channelStrategy?.analyzedPlanNames?.length),
        rfp: Boolean(profile.additionalRfpRequirements?.isRfpDocument),
      }),
      research: dossiers.map((d: any) => ({ label: String(d?.label || ""), text: String(d?.text || ""), failed: Boolean(d?.failed) })),
      planInputs: { workingMediaBudget: budget, flightDays },
      alerts: Array.isArray(profile.generationAlerts) ? profile.generationAlerts : [],
      researchNote: dossiers.length === 0
        ? "NOTE: this plan was generated before research was saved with plans, so its figures cannot be checked against the research. Do not treat a figure as unsupported only because the NUMBER CHECK could not find it."
        : undefined,
    },
  };
}

const manualAuditOptions = (effort: OpenAiEffort, timeoutMs: number) => ({
  model: AUDIT_MODEL,
  effort,
  timeoutMs,
  today: new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }),
  currentYear: new Date().getFullYear(),
});

app.post("/api/plans/:id/audit", async (req, res) => {
  req.socket.setTimeout(0);
  holdOpenForLongRequest(req, res);
  logUsageOnFinish(req, res, "qa_audit", { planId: req.params.id });
  try {
    const plan = await (await getStorage()).getPlan(req.params.id);
    if (!plan || plan.archived) {
      res.status(404).json({ error: `Plan '${req.params.id}' was not found.`, code: "NOT_FOUND" });
      return;
    }
    res.locals.usage = { advertiserName: plan.advertiserName };
    const { profile, inputs } = auditInputsFromPlan(plan);
    const audit = await runAudit(getOpenaiClient(), profile, inputs, manualAuditOptions(AUDIT_EFFORT, TIMEOUT_AUDIT_MS));

    // Proposals are validated on a copy, so the planner is only offered fixes that would apply.
    let proposals: Array<{ findingId: string; path: string; before: string; after: string }> = [];
    let notes: unknown = [];
    let fixError: string | null = null;
    try {
      const fix = await proposeFixes(getAiClient(), audit.findings, profile, inputs, TIMEOUT_FIX_MS);
      notes = fix.notes;
      const { applied } = applyPatches(JSON.parse(JSON.stringify(profile)), fix.patches, audit.findings);
      proposals = applied.map(({ findingId, path, before, value }) => ({ findingId, path, before, after: value }));
    } catch (err: any) {
      fixError = err?.message || String(err);
      console.error("[MANUAL AUDIT] Proposing fixes failed:", fixError);
    }
    console.log(`[MANUAL AUDIT] Plan ${plan.id} r${plan.revision}: ${audit.totalScore}/100, ${audit.findings.length} finding(s), ${proposals.length} proposed fix(es).`);
    res.json({ success: true, planId: plan.id, revision: plan.revision, audit, proposals, notes, fixError, auditModel: `${AUDIT_MODEL} (${AUDIT_EFFORT})` });
  } catch (err: any) {
    console.error("[MANUAL AUDIT] Failed:", err);
    res.status(err?.status || 502).json({ error: "The QA audit could not be completed.", details: err?.message || String(err) });
  }
});

const PERSONA_SUMMARY_ATTEMPTS: Array<{ thinkingLevel: "medium" | "low"; timeoutMs: number }> = [
  { thinkingLevel: "medium", timeoutMs: 75000 },
  { thinkingLevel: "low", timeoutMs: 45000 },
];

/** Writes the two-part summary onto each persona, from the plan as it stands. Returns how many were written. */
async function writePersonaSummaries(profile: any, inputs: AuditInputs, attempts = PERSONA_SUMMARY_ATTEMPTS): Promise<number> {
  if (!Array.isArray(profile?.personas) || profile.personas.length === 0) return 0;
  const startedAt = Date.now();
  const { data } = await generateStructuredJsonWithFallback(getAiClient(), {
    systemInstruction: PERSONA_SUMMARY_INSTRUCTION,
    input: personaSummaryInput(profile, {
      briefBlock: inputs.briefBlock,
      campaign: inputs.campaignLine,
      channelPlan: describeChannelPlan(profile),
      publishers: publishersLine(profile),
      research: researchForPrompt(inputs.research),
    }),
    schema: personaSummarySchema,
  }, attempts);
  const dropped: string[] = [];
  const written = applyPersonaSummaries(profile, data, (reason) => dropped.push(reason));
  console.log(`[PERSONA SUMMARIES] ${written} of ${profile.personas.length} written in ${((Date.now() - startedAt) / 1000).toFixed(1)}s${dropped.length ? `, dropped: ${dropped.join("; ")}` : ""}.`);
  return written;
}

// Rewrites a saved plan's written content for the channel plan it has now, after a media plan
// upload or another channel change: the CTV publishers lead with any the uploaded plan names, then
// the narrative is rewritten by the same writer generation uses, from the saved research. The QA
// audit is the planner's next step (POST /api/plans/:id/audit), as after any other big change.
// With only: "personas", just the summary on each persona is written again ("Update summaries").
app.post("/api/plans/:id/refresh-content", async (req, res) => {
  req.socket.setTimeout(0);
  holdOpenForLongRequest(req, res);
  const personasOnly = req.body?.only === "personas";
  logUsageOnFinish(req, res, "content_refresh", { planId: req.params.id, ...(personasOnly ? { detail: "personas" } : {}) });
  try {
    const expectedRevision = Number(req.body?.expectedRevision);
    if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
      res.status(428).json({ error: "The plan's current revision is required.", code: "REVISION_REQUIRED" });
      return;
    }
    const storage = await getStorage();
    const plan = await storage.getPlan(req.params.id);
    if (!plan || plan.archived) {
      res.status(404).json({ error: `Plan '${req.params.id}' was not found.`, code: "NOT_FOUND" });
      return;
    }
    if (plan.revision !== expectedRevision) {
      res.status(409).json({ error: "This plan changed while its content was being prepared. Reload it and try again.", code: "REVISION_CONFLICT", currentRevision: plan.revision });
      return;
    }
    res.locals.usage = { advertiserName: plan.advertiserName };
    const payload = plan.payload as any;
    const { profile, inputs } = auditInputsFromPlan(plan);
    const save = async (reason: PlanVersionReason) => {
      await checkpointBeforeWrite(storage, plan.id, reason, actorName(req), { existing: plan });
      return storage.updatePlan(plan.id, {
        title: plan.title,
        advertiserName: plan.advertiserName,
        settingsRevision: plan.settingsRevision,
        payload: { ...payload, profile },
        actor: actorName(req),
      }, plan.revision);
    };
    if (personasOnly) {
      const written = await writePersonaSummaries(profile, inputs);
      if (written === 0) throw new Error("The writer returned no usable summaries.");
      res.json({ success: true, plan: await save("persona_summaries"), replaced: ["personas"] });
      return;
    }

    const uploadedPublishers = (Array.isArray(payload.planOptions) ? payload.planOptions : [])
      .filter((option: any) => option?.selected)
      .flatMap((option: any) => Array.isArray(option?.placements) ? option.placements : [])
      .map((placement: any) => String(placement?.publisher || ""))
      .filter(Boolean);
    if (uploadedPublishers.length > 0) {
      const pool = (await storage.getCurrentPublishers()).publishers;
      const target = Math.max(1, Math.min(30, Math.round(Number(payload.planningSettings?.ctvPublisherTargetCount) || 8)));
      profile.ctvPublishers = withUploadedPublishers(profile.ctvPublishers || [], uploadedPublishers, pool, target);
      // The channel strategy snapshots the list; the two must agree.
      if (profile.channelStrategy) profile.channelStrategy.ctvPublishers = profile.ctvPublishers;
    }

    const started = Date.now();
    const personaSummaries = writePersonaSummaries(profile, inputs)
      .catch((err: any) => { console.warn(`[PERSONA SUMMARIES] Failed; the plan keeps the ones it has (${err?.message || err}).`); return 0; });
    const { data, thinkingLevel } = await generateStructuredJsonWithFallback(
      getAiClient(),
      {
        systemInstruction: NARRATIVE_SYSTEM_INSTRUCTION,
        input: buildNarrativeInput({
          briefBlock: inputs.briefBlock,
          campaign: inputs.campaignLine,
          personas: describePersonas(profile),
          charts: describeCharts(profile),
          channelPlan: describeChannelPlan(profile),
          publishers: publishersLine(profile),
          ledger: ledgerFor(profile, inputs),
          research: `${profile.partnerEvidence ? `${partnerRulesFor(profile.partnerEvidence)}\n\n` : ""}${researchForPrompt(inputs.research)}`,
          draft: currentNarrative(profile),
          planNote: planNarrativeNote(profile),
        }),
        schema: narrativeSchema,
      },
      NARRATIVE_ATTEMPTS,
    );
    const replaced = applyNarrative(profile, data);
    if (replaced.length === 0) throw new Error("The writer returned no usable narrative.");
    if (await personaSummaries) replaced.push("personas");
    profile.narrativeChannelKey = narrativeChannelKey(profile);
    console.log(`[REFRESH] Plan ${plan.id}: rewrote ${replaced.length} narrative field(s) at ${thinkingLevel} thinking in ${((Date.now() - started) / 1000).toFixed(1)}s.`);

    res.json({ success: true, plan: await save("content_refresh"), replaced });
  } catch (err: any) {
    console.error("[REFRESH] Failed:", err);
    respondToStorageError(res, err, "rewrite the plan's content");
  }
});

app.post("/api/plans/:id/audit/apply", async (req, res) => {
  req.socket.setTimeout(0);
  holdOpenForLongRequest(req, res);
  try {
    const expectedRevision = Number(req.body?.expectedRevision);
    if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
      res.status(428).json({ error: "The revision that was audited is required.", code: "REVISION_REQUIRED" });
      return;
    }
    const storage = await getStorage();
    const plan = await storage.getPlan(req.params.id);
    if (!plan || plan.archived) {
      res.status(404).json({ error: `Plan '${req.params.id}' was not found.`, code: "NOT_FOUND" });
      return;
    }
    if (plan.revision !== expectedRevision) {
      res.status(409).json({ error: "This plan changed after it was audited. Run the audit again.", code: "REVISION_CONFLICT", currentRevision: plan.revision });
      return;
    }
    const audit = normalizeAudit(req.body?.audit);
    if (!audit) {
      res.status(400).json({ error: "The audit to apply is missing or unreadable." });
      return;
    }
    const { profile, inputs } = auditInputsFromPlan(plan);

    // A fix is applied only if the field still reads what the planner saw when approving it.
    const accepted: any[] = Array.isArray(req.body?.accepted) ? req.body.accepted : [];
    const current = accepted.filter((a) => typeof a?.before === "string" && getAtPath(profile, String(a?.path || "")) === a.before);
    const { applied, rejected } = applyPatches(profile, current.map((a) => ({ findingId: a.findingId, path: a.path, value: a.after })), audit.findings);

    let verify: NormalizedVerify | null = null;
    let verifyError: string | null = null;
    if (applied.length > 0) {
      try {
        verify = await runVerify(getOpenaiClient(), profile, inputs, audit, applied, manualAuditOptions(VERIFY_EFFORT, TIMEOUT_VERIFY_MS));
      } catch (err: any) {
        verifyError = err?.message || String(err);
        console.error("[MANUAL AUDIT] Verify failed:", verifyError);
      }
    }
    const findings = mergeFindings(audit, verify);
    profile.auditResult = {
      ...buildAuditResult({
        audit,
        verify,
        findings,
        autoFixes: describeAppliedFixes(audit.findings, applied, req.body?.notes),
        qaBypassed: false,
        auditModel: `${AUDIT_MODEL} (${AUDIT_EFFORT})`,
      }),
      manualAudit: { at: new Date().toISOString(), by: actorName(req), proposed: accepted.length, applied: applied.length },
    };

    await checkpointBeforeWrite(storage, plan.id, "qa_fixes", actorName(req), { existing: plan });
    const updated = await storage.updatePlan(plan.id, {
      ...planPayloadFromBody({ title: plan.title, advertiserName: plan.advertiserName, settingsRevision: plan.settingsRevision, payload: { ...plan.payload, profile } }),
      actor: actorName(req),
    }, expectedRevision);
    console.log(`[MANUAL AUDIT] Plan ${plan.id}: applied ${applied.length} of ${accepted.length} approved fix(es), ${accepted.length - current.length} stale, ${rejected.length} rejected; ${verify ? `verified ${verify.totalScore}/100` : "not re-verified"}.`);
    res.json({ success: true, plan: updated, applied: applied.length, stale: accepted.length - current.length, verifyError });
  } catch (err: any) {
    if (err instanceof RevisionConflictError) {
      respondToStorageError(res, err, "apply audit fixes");
      return;
    }
    console.error("[MANUAL AUDIT] Apply failed:", err);
    res.status(err?.status || 502).json({ error: "The approved fixes could not be applied.", details: err?.message || String(err) });
  }
});

// ---- ScoutAI plan assistant ----
// Chat answers questions about the saved plan and may propose edits as operations. A proposal is
// dry-run here, so the planner approves the computed result, not the model's description of it.
// Nothing is written until /apply, which re-runs the same operations against the revision the
// proposal was built from and saves with compare-and-swap.

app.post("/api/plans/:id/assistant/chat", async (req, res) => {
  req.socket.setTimeout(0);
  logUsageOnFinish(req, res, "scout_chat", { planId: req.params.id });
  let streaming = false;
  let analysisTurn = false;
  const startedAt = Date.now();
  // The conversation log (src/assistant/scoutLog.ts): filled in as the turn runs, saved once it
  // ends either way. Null until the plan is found, so a malformed request is not logged.
  let logDraft: Omit<ScoutLogInput, "ok" | "durationMs"> | null = null;
  try {
    const turns = sanitizeTurns(req.body?.messages);
    if (turns.length === 0 || turns[turns.length - 1].role !== "user") {
      res.status(400).json({ error: "Send the planner's message to answer." });
      return;
    }
    const storage = await getStorage();
    const plan = await storage.getPlan(req.params.id);
    if (!plan || plan.archived) {
      res.status(404).json({ error: `Plan '${req.params.id}' was not found.`, code: "NOT_FOUND" });
      return;
    }
    res.locals.usage = { advertiserName: plan.advertiserName };
    const context = await scoutApplyContext(storage, plan);
    const linked = context.linked;
    const performanceAt = (depth: PerformanceDepth) => buildPerformanceContext(linked, {
      planAdvertiser: plan.advertiserName || "",
      plan: (plan.payload as any)?.profile?.channelStrategy?.mediaPlan,
      planPublishers: ((plan.payload as any)?.profile?.ctvPublishers || []).map((p: any) => String(p?.publisher ?? "")).filter(Boolean),
      catalog: context.publisherCatalog,
      profile: (plan.payload as any)?.profile,
      kpis: Array.isArray((plan.payload as any)?.kpis) ? (plan.payload as any).kpis : [],
      depth,
    });
    const question = turns[turns.length - 1].text;
    const hasLive = linked.some((l) => l.campaign.kind === "live");
    // A prompt from the library says what kind of turn it is; a typed message is judged by its
    // words. buildPerformanceContext is empty exactly when no campaign is linked.
    const promptId = typeof req.body?.promptId === "string" ? req.body.promptId : null;
    const libraryPrompt = promptId ? mergeWithDefaults((await storage.getScoutPrompts())?.prompts).find((p) => p.id === promptId && p.enabled) : undefined;
    analysisTurn = linked.length > 0 && (libraryPrompt ? libraryPrompt.mode !== "plan" : PERFORMANCE_QUESTION.test(question));
    // For the dashboard: which prompt (never the question's text) and what kind of turn. A typed
    // analysis with a live campaign linked reads it as live, since that is what the model is told.
    const fromRecap = req.body?.from === "recap";
    res.locals.usage = {
      ...res.locals.usage,
      detail: fromRecap ? "recap" : promptId ? promptId : "typed",
      label: fromRecap ? "Campaign recap recommendation" : promptId ? libraryPrompt?.title || promptId : "Typed question",
      kind: !analysisTurn ? "plan" : libraryPrompt ? (libraryPrompt.needs.includes("liveCampaign") ? "live" : "past") : hasLive ? "live" : "past",
    };
    const clientTurn = Number(req.body?.turn);
    logDraft = {
      id: crypto.randomUUID(),
      at: new Date(startedAt).toISOString(),
      actor: actorName(req),
      planId: plan.id,
      advertiserName: plan.advertiserName || undefined,
      planRevision: plan.revision,
      conversationId: sanitizeConversationId(req.body?.conversationId),
      turn: Number.isInteger(clientTurn) && clientTurn > 0 ? clientTurn : turns.filter((t) => t.role === "user").length,
      promptId: res.locals.usage.detail,
      promptLabel: res.locals.usage.label,
      kind: res.locals.usage.kind,
      question,
    };
    // Analysis starts from the reviews and the recap when every past campaign has a current
    // review, unless the question needs rows the summary leaves out (see wantsFullData). Any
    // other turn reads the full context, as it always has.
    let depth: PerformanceDepth = analysisTurn && libraryPrompt?.mode !== "analysisFull" && canSummarize(linked) && !wantsFullData(question, linked) ? "summary" : "full";
    let performance = performanceAt(depth);
    const planContext = buildPlanContext(plan, context);
    // Figures about past performance must come from its data or the plan; anything else is flagged.
    // Checked against each campaign's whole digest, not the part that fit in the prompt: a row
    // cut for length is still a real figure.
    const knownFigures = performance ? [performance, planContext, ...linked.map((l) => renderDigest(l.analysis, { maxChars: 1_000_000 }))] : null;

    // Newline-delimited JSON: thought headlines while the model works, then one result line.
    res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    streaming = true;
    const send = (event: Record<string, unknown>) => res.write(`${JSON.stringify(event)}\n`);

    const askModel = (performanceText: string) => generateStructuredJsonWithFallback(
      getAiClient(),
      {
        systemInstruction: performanceText ? `${SCOUT_SYSTEM_INSTRUCTION}\n\n${PERFORMANCE_INSTRUCTION}${hasLive ? `\n\n${LIVE_INSTRUCTION}` : ""}` : SCOUT_SYSTEM_INSTRUCTION,
        input: buildScoutInput(planContext, turns, performanceText),
        schema: scoutResponseSchema,
        onThought: (text) => send({ type: "thought", text }),
      },
      analysisTurn ? SCOUT_ANALYSIS_ATTEMPTS : SCOUT_ATTEMPTS,
    );
    let { data, thinkingLevel } = await askModel(performance);
    let response = normalizeScoutResponse(data);
    // The summary was not enough: answer again from the full rows. The first reply is discarded.
    if (depth === "summary" && response.needsFullData) {
      console.log(`[SCOUTAI] Plan ${plan.id}: summary not enough (${response.needsFullData}); reading the full campaign data.`);
      send({ type: "thought", text: "Reading the full campaign data" });
      depth = "full";
      performance = performanceAt("full");
      ({ data, thinkingLevel } = await askModel(performance));
      response = normalizeScoutResponse(data);
    }
    let reply = response.reply;
    let proposal: Record<string, unknown> | null = null;
    // Each item is dry-run on its own, so the planner sees what each recommendation does, and
    // then together, which is what Apply saves when every item is kept.
    const dropped: string[] = [];
    const items = response.items.flatMap((item, index) => {
      const dryRun = item.ops.length > 0 ? applyOps(plan.payload, item.ops, context) : null;
      const reasons = [...item.rejected, ...(dryRun?.rejected ?? [])].map((r) => r.reason);
      if (!dryRun || dryRun.changes.length === 0) {
        if (item.ops.length > 0 || item.rejected.length > 0) dropped.push(`${item.title}: ${reasons.join("; ") || "it would not change anything"}`);
        return [];
      }
      return [{ id: `item-${index}`, title: item.title, why: item.why, evidence: item.evidence, unverifiedFigures: [] as string[], ops: dryRun.ops, changes: dryRun.changes, rejected: reasons }];
    });
    if (items.length > 0) {
      const combined = applyOps(plan.payload, items.flatMap((item) => item.ops), context);
      proposal = { summary: response.summary, items, changes: combined.changes, rejected: combined.rejected.map((r) => r.reason), baseRevision: plan.revision };
    }
    if (dropped.length > 0) reply += `\n\n_Left out because the plan doesn't allow it: ${dropped.join(" · ")}._`;
    // The proposal's own results ("OLV 25% · $62,500") are known figures too: the card computed them.
    const proposed = items.flatMap((item) => item.changes.map((c) => `${c.before} ${c.after}`));
    const figures = knownFigures ? figureReference(...knownFigures, ...proposed) : null;
    if (figures) for (const item of items) item.unverifiedFigures = unverifiedFigures([item.title, item.why, item.evidence ?? "", ...opTexts(item.ops)].join(" \n "), figures);
    const replyUnverified = figures ? unverifiedFigures(response.reply, figures) : [];
    if (replyUnverified.length > 0) reply += `\n\n_Not found in the campaign data or the plan, so check before using: ${replyUnverified.join(", ")}._`;
    console.log(`[SCOUTAI] Plan ${plan.id} r${plan.revision}: ${turns.length} turn(s)${libraryPrompt ? `, library prompt "${libraryPrompt.id}"` : ""}, ${linked.length ? `${hasLive ? "live campaign + " : ""}${linked.length - (hasLive ? 1 : 0)} past campaign(s)${analysisTurn ? " (analysis)" : ""}, ` : ""}${proposal ? `${items.length} item(s), ${(proposal.changes as unknown[]).length} change(s)` : "no proposal"}${dropped.length ? `, ${dropped.length} dropped` : ""} via ${GEMINI_FLASH_MODEL} (${thinkingLevel} thinking${analysisTurn ? `, ${depth} data` : ""}).`);
    res.locals.usage = { ...res.locals.usage, count: items.length };
    recordScoutLog({
      ...logDraft,
      ok: true,
      durationMs: Date.now() - startedAt,
      reply,
      proposal: proposal ? { summary: response.summary, items } : null,
      dropped,
      depth: analysisTurn ? depth : undefined,
      model: GEMINI_FLASH_MODEL,
      thinkingLevel: String(thinkingLevel),
    });
    send({ type: "result", reply, proposal, executiveSummaryInstructions: response.executiveSummaryInstructions, revision: plan.revision, depth: analysisTurn ? depth : null, logId: logDraft.id });
    res.end();
  } catch (err: any) {
    const code = classifyScoutError(err);
    const attempts = Array.isArray(err?.attempts) ? err.attempts.map((a: any) => `${a.thinkingLevel} ${a.error.includes("timed out") ? "timed out" : "failed"} after ${a.seconds}s`).join(", ") : "";
    console.error(`[SCOUTAI] Chat failed (${code}${analysisTurn ? ", analysis" : ""}${attempts ? `; ${attempts}` : ""}):`, err);
    const limitMs = (analysisTurn ? SCOUT_ANALYSIS_ATTEMPTS : SCOUT_ATTEMPTS).reduce((sum, a) => sum + a.timeoutMs, 0);
    const error = scoutFailureMessage(code, analysisTurn, limitMs);
    if (logDraft) recordScoutLog({ ...logDraft, ok: false, durationMs: Date.now() - startedAt, error: { code, message: `${error} (${err?.message || String(err)})` } });
    if (streaming) {
      res.write(`${JSON.stringify({ type: "error", error, code, details: err?.message || String(err) })}\n`);
      res.end();
    } else {
      res.status(502).json({ error, code, details: err?.message || String(err) });
    }
  }
});

// Thumbs up/down on an answer, from the planner who asked it. A null rating clears it.
app.post("/api/scout-logs/:id/feedback", async (req, res) => {
  const rating = req.body?.rating;
  if (rating !== "up" && rating !== "down" && rating !== null) {
    res.status(400).json({ error: "Rating must be up, down or null." });
    return;
  }
  try {
    const storage = await getStorage();
    const log = await storage.getScoutLog(req.params.id);
    if (!log) {
      res.status(404).json({ error: "That answer is no longer on record.", code: "NOT_FOUND" });
      return;
    }
    if (!(await samePerson(log.actor, actorName(req)))) {
      res.status(403).json({ error: "Only the person who asked can rate this answer.", code: "FORBIDDEN" });
      return;
    }
    const comment = typeof req.body?.comment === "string" ? req.body.comment.trim().slice(0, 1000) : "";
    await storage.updateScoutLog(log.id, {
      feedback: rating === null ? undefined : { rating, ...(comment ? { comment } : {}), by: actorName(req), at: new Date().toISOString() },
    });
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: "Failed to save the rating", details: err?.message || String(err) });
  }
});

// Every ScoutAI question and answer, newest first, for the review page (/scout-review).
// Admin-only: questions can carry client details, and this names who asked.
// The window a review-page request covers: `days` back from `until` (default now), or from
// `since` when given, capped at the retention period.
function scoutLogRange(source: Record<string, unknown>): { since: string; until: string } {
  const until = typeof source.until === "string" && !Number.isNaN(Date.parse(source.until)) ? new Date(source.until).toISOString() : new Date().toISOString();
  const earliest = Date.parse(until) - SCOUT_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  if (typeof source.since === "string" && !Number.isNaN(Date.parse(source.since))) {
    return { since: new Date(Math.min(Date.parse(until), Math.max(earliest, Date.parse(source.since)))).toISOString(), until };
  }
  const days = Math.min(SCOUT_LOG_RETENTION_DAYS, Math.max(1, Math.round(Number(source.days) || 30)));
  return { since: new Date(Date.parse(until) - days * 24 * 60 * 60 * 1000).toISOString(), until };
}

// The review page reads at most this many questions per range, newest first.
const SCOUT_REVIEW_LIMIT = 1000;

app.get("/api/scout-logs", requireAdmin, async (req, res) => {
  try {
    const { since, until } = scoutLogRange(req.query as Record<string, unknown>);
    const limit = Math.min(SCOUT_REVIEW_LIMIT, Math.max(1, Math.round(Number(req.query.limit) || 200)));
    const logs = withCanonicalActors(await (await getStorage()).listScoutLogs({ sinceIso: since, untilIso: until, limit }), await loadPeopleIndex());
    res.json({ success: true, logs, since, until });
  } catch (err: any) {
    res.status(500).json({ error: "Failed to load ScoutAI logs", details: err?.message || String(err) });
  }
});

// Tags the topic of questions saved before tagging existed (or whose tagging failed), up to
// TAG_PER_REQUEST at a time; the page calls again while any remain.
const TAG_PER_REQUEST = 160;
app.post("/api/scout-logs/tag-topics", requireAdmin, async (req, res) => {
  holdOpenForLongRequest(req, res);
  try {
    const storage = await getStorage();
    const { since, until } = scoutLogRange(req.body ?? {});
    const untagged = (await storage.listScoutLogs({ sinceIso: since, untilIso: until, limit: SCOUT_REVIEW_LIMIT })).filter((l) => !l.topic);
    const tagged = untagged.length ? await tagScoutTopics(storage, untagged.slice(0, TAG_PER_REQUEST)) : 0;
    console.log(`[SCOUTAI] Tagged ${tagged} of ${untagged.length} untagged question(s) for ${actorName(req)}.`);
    res.json({ success: true, tagged, remaining: Math.max(0, untagged.length - tagged) });
  } catch (err: any) {
    console.error("[SCOUTAI] Topic tagging failed:", err);
    res.status(502).json({ error: "The questions could not be tagged just now. Try again in a minute.", details: err?.message || String(err) });
  }
});

// Ask on the review page: an admin's question about the questions in scope (the page's date
// range and filters, applied here again). Counts come from src/scoutReview/scoutAsk.ts, never
// from the model. The exchange is not stored: only that it happened, in the usage log.
const SCOUT_ASK_ATTEMPTS: Array<{ thinkingLevel: GeminiThinkingLevel; timeoutMs: number }> = [
  { thinkingLevel: "medium", timeoutMs: 120000 },
  { thinkingLevel: "low", timeoutMs: 90000 },
];
app.post("/api/scout-logs/ask", requireAdmin, async (req, res) => {
  holdOpenForLongRequest(req, res);
  logUsageOnFinish(req, res, "scout_review_ask");
  const startedAt = Date.now();
  try {
    const turns = sanitizeAskTurns(req.body?.messages);
    if (turns.length === 0 || turns[turns.length - 1].role !== "admin") {
      res.status(400).json({ error: "Ask a question first." });
      return;
    }
    const { since, until } = scoutLogRange(req.body ?? {});
    const filters = sanitizeReviewFilters(req.body?.filters);
    const all = withCanonicalActors(await (await getStorage()).listScoutLogs({ sinceIso: since, untilIso: until, limit: SCOUT_REVIEW_LIMIT }), await loadPeopleIndex());
    const logs = filterScoutLogs(all, filters);
    if (logs.length === 0) {
      res.status(400).json({ error: "No questions match the dates and filters, so there is nothing to ask about." });
      return;
    }
    const datasets = buildAskDatasets(logs);
    const scope = typeof req.body?.scope === "string" && req.body.scope.trim() ? req.body.scope.trim().slice(0, 500) : `${since.slice(0, 10)} to ${until.slice(0, 10)}`;
    const { input, listed } = buildAskInput({ scope, logs, datasets, turns });
    const { data, thinkingLevel } = await generateStructuredJsonWithFallback(
      getAiClient(),
      { systemInstruction: ASK_SYSTEM_INSTRUCTION, input, schema: askResponseSchema(datasets.map((d) => d.id)) },
      SCOUT_ASK_ATTEMPTS,
    );
    const blocks = resolveAskBlocks(data, datasets, logs, askKnownText(datasets, logs));
    const durationMs = Date.now() - startedAt;
    res.locals.usage = { count: logs.length };
    console.log(`[SCOUTAI] Review ask by ${actorName(req)}: ${logs.length} question(s) in scope, ${listed} listed, ${blocks.length} block(s) via ${GEMINI_FLASH_MODEL} (${thinkingLevel} thinking) in ${Math.round(durationMs / 1000)}s.`);
    res.json({
      success: true,
      blocks,
      text: askBlocksAsText(blocks),
      basedOn: { total: logs.length, listed, capped: all.length >= SCOUT_REVIEW_LIMIT },
      model: GEMINI_FLASH_MODEL,
      thinkingLevel,
      durationMs,
    });
  } catch (err: any) {
    console.error("[SCOUTAI] Review ask failed:", err);
    res.status(502).json({ error: "The question could not be answered just now. Try again, or narrow the dates.", details: err?.message || String(err) });
  }
});

// An admin's own rating of an answer on the review page. Writes only `review`
// (scoutReviewUpdate), so the planner's thumbs stay as they gave them.
app.post("/api/scout-logs/:id/review", requireAdmin, async (req, res) => {
  const parsed = scoutReviewUpdate(req.body, actorName(req));
  if ("error" in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  try {
    const log = await (await getStorage()).updateScoutLog(req.params.id, parsed.update);
    if (!log) {
      res.status(404).json({ error: "That answer is no longer on record.", code: "NOT_FOUND" });
      return;
    }
    res.json({ success: true, log });
  } catch (err: any) {
    res.status(500).json({ error: "Failed to save the review", details: err?.message || String(err) });
  }
});

// The free text an operation would write into the plan, for the number check. Ids and keys are not text.
const NON_TEXT_KEYS = new Set(["type", "channelId", "segmentId", "recordId", "recordType", "campaignId", "findingId", "path", "section", "panel", "dimension", "tier", "list"]);
function opTexts(ops: unknown[]): string[] {
  const out: string[] = [];
  const walk = (value: unknown, key = "") => {
    if (typeof value === "string" && !NON_TEXT_KEYS.has(key)) out.push(value);
    else if (Array.isArray(value)) value.forEach((v) => walk(v, key));
    else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) walk(v, k);
  };
  walk(ops);
  return out;
}

/** A live campaign against the plan as it stands now. */
function liveComparison(live: LinkedCampaign, payload: any) {
  const profile = payload?.profile ?? {};
  return comparePlanToActual(live.analysis, {
    mediaPlan: profile.channelStrategy?.mediaPlan,
    kpis: Array.isArray(payload?.kpis) ? payload.kpis : [],
    ctvPublishers: (profile.ctvPublishers || []).map((p: any) => String(p?.publisher ?? "")).filter(Boolean),
  }, { flightStart: live.campaign.flightStart ?? null, flightEnd: live.campaign.flightEnd, snapshots: live.campaign.snapshots ?? [] });
}

const enabledPublishersForHistory = (publishers: any[]) => publishers.filter((p) => p && p.enabled !== false && p.name).map((p) => String(p.name));

// The past campaigns linked to a plan, analysed. A campaign that fails to load is left out rather
// than failing the chat: the plan conversation still works without it.
async function linkedCampaigns(storage: StorageAdapter, planId: string): Promise<LinkedCampaign[]> {
  try {
    const summaries = (await storage.listPerformanceCampaigns()).filter((c) => c.linkedPlanIds.includes(planId));
    return await campaignsById(storage, summaries.map((c) => c.id));
  } catch (err) {
    console.error("[SCOUTAI] Could not load past campaigns:", err);
    return [];
  }
}

async function campaignsById(storage: StorageAdapter, ids: string[]): Promise<LinkedCampaign[]> {
  const campaigns = await Promise.all(ids.map((id) => storage.getPerformanceCampaign(id)));
  return campaigns.filter((c): c is PerformanceCampaign => Boolean(c && !c.archived)).map((campaign) => {
    const review = readStoredReview(campaign.review);
    return { campaign, analysis: analyzeFiles(campaign.files, campaign), review, reviewStale: Boolean(review && review.fingerprint !== reviewFingerprint(campaign)) };
  });
}

// What operations need beyond the plan: the publisher catalog a CTV publisher may be added from,
// and the settings the plan was built with, whose catalog its channel records come from. A plan
// pins its settings revision, so a later settings change cannot offer it records it was not built
// against.
async function scoutApplyContext(storage: StorageAdapter, plan: { id: string; advertiserName?: string; settingsRevision?: number | null }) {
  const [{ publishers }, settingsRecord] = await Promise.all([
    storage.getCurrentPublishers(),
    Number.isInteger(plan.settingsRevision) ? storage.getSettingsRevision(plan.settingsRevision as number) : storage.getCurrentSettings(),
  ]);
  const validated = validatePlanningSettings(migrateStoredSettings(settingsRecord?.settings));
  // Client learnings are checked against the campaigns linked to the plan when they are proposed
  // and again when they are applied, so a campaign unlinked in between cannot slip one through.
  const linked = await linkedCampaigns(storage, plan.id);
  return {
    publisherCatalog: publishers.map((p) => ({ name: p.name, category: p.category, enabled: p.enabled, notes: p.notes })),
    planningSettings: validated.valid && validated.settings ? validated.settings : DEFAULT_PLANNING_SETTINGS,
    linked,
    learningCampaigns: linked.map((l) => toLearningCampaign(l, plan.advertiserName || "")),
  };
}

// The Campaign Recap's proposed changes are re-checked against the plan on every save, so they
// always show their real result (see refreshRecapProposals). Only what the dry run needs is
// loaded: the publisher catalog and the plan's settings, not the campaign files.
async function refreshCampaignRecap(storage: StorageAdapter, plan: { id: string; settingsRevision?: number | null }, payload: any): Promise<void> {
  const recs: any[] = hasCampaignRecap(payload?.profile) ? payload.profile.campaignRecap.recommendations || [] : [];
  if (!recs.some((r) => !r.appliedAt && (r.baseOps ?? r.ops ?? []).length)) return;
  try {
    const [{ publishers }, settingsRecord] = await Promise.all([
      storage.getCurrentPublishers(),
      Number.isInteger(plan.settingsRevision) ? storage.getSettingsRevision(plan.settingsRevision as number) : storage.getCurrentSettings(),
    ]);
    const validated = validatePlanningSettings(migrateStoredSettings(settingsRecord?.settings));
    const context = {
      publisherCatalog: publishers.map((p) => ({ name: p.name, category: p.category, enabled: p.enabled })),
      planningSettings: validated.valid && validated.settings ? validated.settings : DEFAULT_PLANNING_SETTINGS,
    };
    refreshRecapProposals(payload, (ops) => applyOps(payload, ops, context));
  } catch (err) {
    // A save never fails over the recap; its proposals are re-checked on the next one.
    console.error(`[RECAP] Could not re-check the recap's proposals on plan ${plan.id}:`, err);
  }
}

// Dry run of the items a planner has kept, so the card shows the combined result before Apply.
app.post("/api/plans/:id/assistant/preview", async (req, res) => {
  try {
    const storage = await getStorage();
    const plan = await storage.getPlan(req.params.id);
    if (!plan || plan.archived) {
      res.status(404).json({ error: `Plan '${req.params.id}' was not found.`, code: "NOT_FOUND" });
      return;
    }
    if (plan.revision !== Number(req.body?.baseRevision)) {
      res.status(409).json({ error: "This plan changed after ScoutAI proposed this.", code: "REVISION_CONFLICT", currentRevision: plan.revision });
      return;
    }
    const { ops, rejected: unreadable } = parseOps(req.body?.ops);
    const result = applyOps(plan.payload, ops, await scoutApplyContext(storage, plan));
    res.json({ changes: result.changes, rejected: [...unreadable, ...result.rejected].map((r) => r.reason) });
  } catch (err: any) {
    respondToStorageError(res, err, "preview the ScoutAI change");
  }
});

app.post("/api/plans/:id/assistant/apply", async (req, res) => {
  // Only the ScoutAI panel's Apply and Undo count as ScoutAI use; the plan view's recap buttons
  // share this route but are not the assistant.
  if (req.body?.from === "scout") {
    const promptId = typeof req.body?.promptId === "string" ? req.body.promptId : "";
    logUsageOnFinish(req, res, "scout_apply", { planId: req.params.id, detail: promptId || "typed", kind: req.body?.revert === true ? "reverted" : "applied" });
  }
  try {
    const expectedRevision = Number(req.body?.baseRevision);
    if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
      res.status(428).json({ error: "The revision this change was proposed against is required.", code: "REVISION_REQUIRED" });
      return;
    }
    const storage = await getStorage();
    const plan = await storage.getPlan(req.params.id);
    if (!plan || plan.archived) {
      res.status(404).json({ error: `Plan '${req.params.id}' was not found.`, code: "NOT_FOUND" });
      return;
    }
    if (plan.revision !== expectedRevision) {
      res.status(409).json({ error: "This plan changed after ScoutAI proposed this. Ask ScoutAI to propose it again.", code: "REVISION_CONFLICT", currentRevision: plan.revision });
      return;
    }
    // A revert may restore a removed publisher; a model proposal may not.
    const { ops, rejected: unreadable } = parseOps(req.body?.ops, { allowRestore: req.body?.revert === true });
    if (ops.length === 0 || unreadable.length > 0) {
      res.status(400).json({ error: "The change to apply is missing or unreadable.", reasons: unreadable.map((r) => r.reason) });
      return;
    }
    // The planner approved a specific result. If any part of it no longer applies, apply none of it.
    const result = applyOps(plan.payload, ops, await scoutApplyContext(storage, plan));
    if (result.rejected.length > 0 || result.changes.length === 0) {
      res.status(422).json({
        error: result.changes.length === 0 ? "This change would not alter the plan." : "Part of this change no longer applies to the plan, so nothing was changed.",
        reasons: result.rejected.map((r) => r.reason),
      });
      return;
    }
    await refreshCampaignRecap(storage, plan, result.payload);
    await checkpointBeforeWrite(storage, plan.id, "scout", actorName(req), { existing: plan });
    const updated = await storage.updatePlan(plan.id, {
      ...planPayloadFromBody({ title: plan.title, advertiserName: plan.advertiserName, settingsRevision: plan.settingsRevision, payload: result.payload }),
      actor: actorName(req),
    }, expectedRevision);
    res.locals.usage = { advertiserName: plan.advertiserName, count: result.changes.length };
    const logId = typeof req.body?.logId === "string" ? req.body.logId : "";
    if (req.body?.from === "scout" && logId) {
      storage
        .updateScoutLog(logId, { outcome: { status: req.body?.revert === true ? "reverted" : "applied", changes: result.changes.length, by: actorName(req), at: new Date().toISOString() } })
        .catch((err) => console.error("[SCOUTAI] Could not record the outcome on the conversation log:", err?.message || err));
    }
    console.log(`[SCOUTAI] Plan ${plan.id}: ${req.body?.revert === true ? "reverted" : "applied"} ${result.changes.length} change(s) by ${actorName(req)}, r${expectedRevision} -> r${updated.revision}.`);
    res.json({ success: true, plan: updated, changes: result.changes, revertOps: result.revertOps, followUps: detectFollowUps(plan.payload, result.payload) });
  } catch (err: any) {
    respondToStorageError(res, err, "apply the ScoutAI change");
  }
});

// ---- Past campaign performance ----
// An advertiser's library of past campaigns: report sets the planner uploads so ScoutAI can say
// what worked and what to change. A campaign is its own record, linked to plans, so an upload
// never moves a plan's revision. Its analysis is recomputed from the stored files on every read.

function respondToCampaignError(res: any, err: any, context: string) {
  if (err instanceof RevisionConflictError) {
    res.status(409).json({ error: "This campaign was changed by someone else. Reload it and try again.", code: "REVISION_CONFLICT", currentRevision: err.currentRevision });
    return;
  }
  if (err instanceof CampaignNotFoundError) {
    res.status(404).json({ error: err.message, code: "NOT_FOUND" });
    return;
  }
  if (err instanceof CampaignTooLargeError) {
    res.status(413).json({ error: err.message, code: "TOO_LARGE" });
    return;
  }
  console.error(`Error in ${context}:`, err);
  res.status(500).json({ error: `Failed to ${context}`, details: err?.message || String(err) });
}

async function linkablePlanIds(storage: StorageAdapter, ids: unknown[]): Promise<string[]> {
  const plans = await Promise.all(ids.filter((id): id is string => typeof id === "string" && id.length > 0).map((id) => storage.getPlan(id)));
  return plans.filter((p): p is NonNullable<typeof p> => Boolean(p && !p.archived)).map((p) => p.id);
}

function campaignResponse(campaign: PerformanceCampaign) {
  const analysis = analyzeFiles(campaign.files, campaign);
  const review = readStoredReview(campaign.review);
  return {
    campaign: publicCampaign(campaign),
    analysis,
    advertiserMismatch: advertiserMismatch(campaign, analysis),
    review,
    reviewStale: Boolean(review && review.fingerprint !== reviewFingerprint(campaign)),
  };
}

app.get("/api/performance/campaigns", async (req, res) => {
  try {
    const advertiser = typeof req.query.advertiser === "string" ? toAdvertiserKey(req.query.advertiser) : "";
    const planId = typeof req.query.planId === "string" ? req.query.planId : "";
    const campaigns = (await (await getStorage()).listPerformanceCampaigns())
      .filter((c) => (!advertiser && !planId) || (advertiser && c.advertiserKey === advertiser) || (planId && c.linkedPlanIds.includes(planId)));
    res.json({ campaigns, goals: CAMPAIGN_GOALS });
  } catch (err: any) {
    respondToCampaignError(res, err, "list campaigns");
  }
});

// What a set of files would add up to, before anything is saved: the planner confirms the flight,
// the conversion event and the advertiser against what was read.
app.post("/api/performance/preview", async (req, res) => {
  try {
    const { files: added, rejected } = readUploadedFiles(req.body?.files, actorName(req));
    let existing: any = null;
    if (typeof req.body?.campaignId === "string" && req.body.campaignId) {
      existing = await (await getStorage()).getPerformanceCampaign(req.body.campaignId);
      if (!existing || existing.archived) throw new CampaignNotFoundError(req.body.campaignId);
    }
    const kind: "past" | "live" = existing?.kind ?? (req.body?.kind === "live" ? "live" : "past");
    const { files, duplicates, replaced } = mergeFiles(existing?.files ?? [], added, { replaceSameReport: kind === "live" });
    const suggested = suggestedDetails(analyzeFiles(files, { flightStart: null, flightEnd: null, conversionLabel: null, kind }));
    // What the planner has set wins over what was saved, which wins over what the files suggest.
    const saved = Object.fromEntries(Object.entries(existing ?? {}).filter(([, v]) => v !== null && v !== ""));
    const merged = { ...suggested, ...saved, ...(req.body?.details ?? {}) };
    const details = readCampaignDetails({ ...merged, advertiserName: merged.advertiserName || "Unnamed advertiser" }).details;
    const analysis = analyzeFiles(files, { ...(details ?? { flightStart: null, flightEnd: null, conversionLabel: null }), kind });
    res.json({ analysis, suggested, duplicates, replaced, rejected, advertiserMismatch: merged.advertiserName ? advertiserMismatch({ advertiserName: merged.advertiserName }, analysis) : null });
  } catch (err: any) {
    respondToCampaignError(res, err, "read the reports");
  }
});

app.post("/api/performance/campaigns", async (req, res) => {
  logUsageOnFinish(req, res, "performance_upload", { advertiserName: typeof req.body?.advertiserName === "string" ? req.body.advertiserName : undefined });
  try {
    const storage = await getStorage();
    const { files: uploaded, rejected } = readUploadedFiles(req.body?.files, actorName(req));
    if (uploaded.length === 0) {
      res.status(400).json({ error: rejected[0] || "Add at least one report.", reasons: rejected });
      return;
    }
    const { files, duplicates } = mergeFiles([], uploaded);
    const { details, error } = readCampaignDetails(req.body?.details, suggestedDetails(analyzeFiles(files, { flightStart: null, flightEnd: null, conversionLabel: null })));
    if (!details) {
      res.status(400).json({ error });
      return;
    }
    const linkedPlanIds = await linkablePlanIds(storage, [req.body?.planId]);
    // A live campaign is the running campaign of one plan, so it needs that plan, and a plan has one.
    const kind: "past" | "live" = req.body?.kind === "live" ? "live" : "past";
    if (kind === "live") {
      if (linkedPlanIds.length !== 1) {
        res.status(400).json({ error: "A live campaign is uploaded from the plan it is running." });
        return;
      }
      const current = (await storage.listPerformanceCampaigns()).find((c) => c.kind === "live" && c.linkedPlanIds.includes(linkedPlanIds[0]));
      if (current) {
        res.status(409).json({ error: `This plan already has a live campaign (${current.name}). Add the new reports to it.`, code: "LIVE_EXISTS", campaignId: current.id });
        return;
      }
    }
    const snapshots = kind === "live" ? [snapshotOf(analyzeFiles(files, { ...details, kind }), actorName(req))] : [];
    const campaign = await storage.createPerformanceCampaign({ ...details, kind, snapshots, linkedPlanIds, files, actor: actorName(req) });
    console.log(`[PERFORMANCE] Campaign ${campaign.id} for ${campaign.advertiserName}: ${files.length} file(s) by ${actorName(req)}.`);
    res.json({ ...campaignResponse(campaign), rejected, duplicates });
  } catch (err: any) {
    respondToCampaignError(res, err, "save the campaign");
  }
});

app.get("/api/performance/campaigns/:id", async (req, res) => {
  try {
    const campaign = await (await getStorage()).getPerformanceCampaign(req.params.id);
    if (!campaign || campaign.archived) throw new CampaignNotFoundError(req.params.id);
    res.json(campaignResponse(campaign));
  } catch (err: any) {
    respondToCampaignError(res, err, "load the campaign");
  }
});

// One export's text, for the planner to look through. The campaign response never carries file
// contents; this is fetched only when a file is opened. Touch-level exports have no rows to send:
// only the browser's summary of them was ever uploaded.
app.get("/api/performance/campaigns/:id/files/:fileId", async (req, res) => {
  try {
    const campaign = await (await getStorage()).getPerformanceCampaign(req.params.id);
    if (!campaign || campaign.archived) throw new CampaignNotFoundError(req.params.id);
    const file = campaign.files.find((f) => f.id === req.params.fileId);
    if (!file) {
      res.status(404).json({ error: "That report is no longer in this campaign." });
      return;
    }
    if (typeof file.text !== "string") {
      res.status(404).json({ error: `${file.fileName} was summarised in the browser; its rows were never uploaded.`, code: "SUMMARY_ONLY" });
      return;
    }
    res.json({ fileName: file.fileName, text: file.text });
  } catch (err: any) {
    respondToCampaignError(res, err, "load the report");
  }
});

// Details, files and plan links in one revision-checked write. Every field is optional; what is
// left out stays as it is.
app.put("/api/performance/campaigns/:id", async (req, res) => {
  logUsageOnFinish(req, res, "performance_upload", { detail: "update", advertiserName: typeof req.body?.advertiserName === "string" ? req.body.advertiserName : undefined });
  try {
    const expectedRevision = Number(req.get("If-Match"));
    if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
      res.status(428).json({ error: "An If-Match revision is required to update a campaign.", code: "REVISION_REQUIRED" });
      return;
    }
    const storage = await getStorage();
    const existing = await storage.getPerformanceCampaign(req.params.id);
    if (!existing || existing.archived) throw new CampaignNotFoundError(req.params.id);
    const { details, error } = readCampaignDetails(req.body?.details ?? {}, existing);
    if (!details) {
      res.status(400).json({ error });
      return;
    }
    const remove = new Set(Array.isArray(req.body?.removeFileIds) ? req.body.removeFileIds : []);
    const { files: added, rejected } = readUploadedFiles(req.body?.addFiles, actorName(req));
    const { files, duplicates, replaced } = mergeFiles(existing.files.filter((f) => !remove.has(f.id)), added, { replaceSameReport: existing.kind === "live" });
    if (files.length === 0) {
      res.status(400).json({ error: "A campaign needs at least one report. Archive it instead." });
      return;
    }
    const unlink = new Set(Array.isArray(req.body?.unlinkPlanIds) ? req.body.unlinkPlanIds : []);
    const linkedPlanIds = [
      ...existing.linkedPlanIds.filter((id) => !unlink.has(id)),
      ...(await linkablePlanIds(storage, Array.isArray(req.body?.linkPlanIds) ? req.body.linkPlanIds : [])),
    ];
    // Each upload to a live campaign is recorded, so the next comparison can say what changed since.
    const filesChanged = added.length > 0 || remove.size > 0;
    const snapshots = existing.kind === "live" && filesChanged
      ? [...existing.snapshots, snapshotOf(analyzeFiles(files, { ...details, kind: "live" }), actorName(req))]
      : undefined;
    const campaign = await storage.updatePerformanceCampaign(existing.id, { ...details, linkedPlanIds, files, ...(snapshots ? { snapshots } : {}), actor: actorName(req) }, expectedRevision);
    res.json({ ...campaignResponse(campaign), rejected, duplicates, replaced });
  } catch (err: any) {
    respondToCampaignError(res, err, "update the campaign");
  }
});

// The saved review: one high-thinking read of the campaign, figures checked against its data.
// The planner waits for it once, after upload, and can rewrite it when the files change.
// Writes and saves a campaign's review. Shared by the review route and the Campaign Recap, which
// writes one first when the campaign has none or its files changed after it was written.
async function writeCampaignReview(storage: StorageAdapter, campaign: PerformanceCampaign, actor: string): Promise<PerformanceCampaign> {
  const analysis = analyzeFiles(campaign.files, campaign);
  const { data, thinkingLevel } = await generateStructuredJsonWithFallback(
    getAiClient(),
    { systemInstruction: REVIEW_SYSTEM_INSTRUCTION, input: buildReviewInput(campaign, analysis), schema: reviewSchema },
    BRIEF_ATTEMPTS,
  );
  const review = normalizeReview(data, analysis, { actor, fingerprint: reviewFingerprint(campaign) });
  if (review.findings.length === 0) throw new Error("The review came back with no findings.");
  const { files, review: _old, ...details } = campaign;
  const updated = await storage.updatePerformanceCampaign(campaign.id, { ...details, files, review, actor }, campaign.revision);
  const unverified = review.findings.filter((f) => f.unverified.length).length;
  console.log(`[PERFORMANCE] Review of ${campaign.id}: ${review.findings.length} finding(s)${unverified ? `, ${unverified} with unverified figures` : ""} via ${GEMINI_FLASH_MODEL} (${thinkingLevel} thinking).`);
  return updated;
}

app.post("/api/performance/campaigns/:id/review", async (req, res) => {
  req.socket.setTimeout(0);
  holdOpenForLongRequest(req, res);
  try {
    const expectedRevision = Number(req.get("If-Match"));
    if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
      res.status(428).json({ error: "An If-Match revision is required to review a campaign.", code: "REVISION_REQUIRED" });
      return;
    }
    const storage = await getStorage();
    const campaign = await storage.getPerformanceCampaign(req.params.id);
    if (!campaign || campaign.archived) throw new CampaignNotFoundError(req.params.id);
    if (campaign.revision !== expectedRevision) throw new RevisionConflictError(campaign.revision);
    res.json(campaignResponse(await writeCampaignReview(storage, campaign, actorName(req))));
  } catch (err: any) {
    respondToCampaignError(res, err, "write the review");
  }
});

// The Campaign Recap: the client's own past campaigns linked to this plan (or used to generate
// it), summarised for the client. Figures are fixed from the data in code; the model writes the
// words, which are checked (see src/performance/recap). A campaign with no current review gets
// one first. Written onto the saved plan with the usual revision check.
// --- partner research library ---------------------------------------------------------
// Licensed third-party research (src/research/partnerData.ts). Uploading reads the files once into
// fact cards; a person approves them; generation uses only approved facts. Nothing here runs
// inside a generation run.

let researchFileStorePromise: Promise<ResearchFileStore> | null = null;

/** Originals live where headshots do: the bucket when plans are in Firestore, disk otherwise. */
async function getResearchFileStore(): Promise<ResearchFileStore> {
  if (!researchFileStorePromise) {
    researchFileStorePromise = (async () => {
      const storage = await getStorage();
      return createResearchFileStore(storage.name, storage.name === "firestore" ? await resolveProjectId() : null);
    })().catch((err) => {
      researchFileStorePromise = null;
      throw err;
    });
  }
  return researchFileStorePromise;
}

async function currentPartnerProviders() {
  const record = await (await getStorage()).getPartnerProviders();
  return { providers: resolveProviders(record?.overrides ?? []), revision: record?.revision ?? 0 };
}

async function currentVerticals() {
  const record = await (await getStorage()).getResearchVerticals();
  return { verticals: record?.verticals?.length ? record.verticals : DEFAULT_VERTICALS, revision: record?.revision ?? 0 };
}

function respondToResearchError(res: any, err: any, context: string) {
  if (err instanceof RevisionConflictError) {
    res.status(409).json({ error: "This research was changed by someone else. Reload it and try again.", code: "REVISION_CONFLICT", currentRevision: err.currentRevision });
    return;
  }
  if (err instanceof ResearchDatasetNotFoundError) {
    res.status(404).json({ error: err.message, code: "NOT_FOUND" });
    return;
  }
  if (err instanceof ResearchDatasetTooLargeError) {
    res.status(413).json({ error: err.message, code: "TOO_LARGE" });
    return;
  }
  console.error(`Error in ${context}:`, err);
  res.status(500).json({ error: `Failed to ${context}`, details: err?.message || String(err) });
}

app.get("/api/research/providers", async (_req, res) => {
  try {
    res.json(await currentPartnerProviders());
  } catch (err) {
    respondToResearchError(res, err, "load the data partners");
  }
});

// Admins set each partner's logo (an /api/images URL) and the line the client reads under it.
app.put("/api/research/providers", requireAdmin, async (req, res) => {
  try {
    const overrides: PartnerProviderOverride[] = (Array.isArray(req.body?.overrides) ? req.body.overrides : [])
      .filter((o: any) => isPartnerProviderId(o?.id))
      .map((o: any) => ({
        id: o.id,
        // Only a stored image: a data URL would put the logo in every plan that shows it.
        logoUrl: typeof o.logoUrl === "string" && (o.logoUrl === "" || imageIdFromUrl(o.logoUrl)) ? o.logoUrl : "",
        description: typeof o.description === "string" ? o.description.trim().slice(0, 200) : "",
      }));
    await (await getStorage()).savePartnerProviders(overrides, actorName(req), Number(req.body?.revision) || 0);
    res.json(await currentPartnerProviders());
  } catch (err) {
    respondToResearchError(res, err, "save the data partners");
  }
});

app.get("/api/research/verticals", async (_req, res) => {
  try {
    res.json(await currentVerticals());
  } catch (err) {
    respondToResearchError(res, err, "load the verticals");
  }
});

// Plans made lately, by vertical: the library's Coverage view puts the gaps that matter most on top.
app.get("/api/research/plan-verticals", async (_req, res) => {
  try {
    res.json(plansByVertical(await (await getStorage()).listPlans()));
  } catch (err) {
    respondToResearchError(res, err, "count the plans");
  }
});

app.put("/api/research/verticals", requireAdmin, async (req, res) => {
  try {
    const { verticals } = await currentVerticals();
    await (await getStorage()).saveResearchVerticals(normalizeVerticalList(req.body?.verticals, verticals), actorName(req), Number(req.body?.revision) || 0);
    res.json(await currentVerticals());
  } catch (err) {
    respondToResearchError(res, err, "save the verticals");
  }
});

// Proposed labels for research nobody has labelled, from titles and descriptions only. Saves
// nothing: a person confirms each one, which is an ordinary dataset edit.
app.post("/api/research/suggest-labels", async (_req, res) => {
  try {
    const [library, { verticals }] = await Promise.all([(await getStorage()).listResearchDatasets(), currentVerticals()]);
    const unlabeled = library.filter(needsLabels).slice(0, MAX_LABEL_SUGGESTIONS);
    if (unlabeled.length === 0) {
      res.json({ proposals: [] });
      return;
    }
    const data = await generateStructuredJson(getAiClient(), {
      ...labelSuggestionPrompt(unlabeled, verticals, tagsInUse(library)),
      schema: labelSuggestionSchema,
      thinkingLevel: "low",
      timeoutMs: TIMEOUT_LABEL_SUGGESTIONS_MS,
    });
    res.json({ proposals: normalizeLabelSuggestions(data, unlabeled, verticals) });
  } catch (err) {
    respondToResearchError(res, err, "suggest labels");
  }
});

// The brief's vertical and subject tags, so the picker can offer research that fits. The
// advertiser's last plan is asked first: someone has already settled it there.
app.post("/api/research/suggest-brief-labels", async (req, res) => {
  try {
    const brief = {
      advertiserName: typeof req.body?.advertiserName === "string" ? req.body.advertiserName.trim().slice(0, 200) : "",
      url: typeof req.body?.url === "string" ? req.body.url.trim().slice(0, 300) : "",
      text: typeof req.body?.text === "string" ? req.body.text.trim().slice(0, 1500) : "",
    };
    if (!brief.advertiserName && !brief.url && !brief.text) {
      res.json({ verticals: [], tags: [], source: "suggested" });
      return;
    }
    const storage = await getStorage();
    const { verticals } = await currentVerticals();
    const key = toAdvertiserKey(brief.advertiserName);
    if (key) {
      const latest = (await storage.listPlans()).filter((p) => toAdvertiserKey(p.advertiserName || "") === key).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))[0];
      const payload = latest ? ((await storage.getPlan(latest.id))?.payload as any) : null;
      const settled = normalizeVerticalIds(payload?.verticals, verticals.filter((v) => !v.retired), MAX_BRIEF_VERTICALS);
      if (settled.length > 0) {
        res.json({ verticals: settled, tags: normalizeTags(payload?.briefTags), source: "advertiser" });
        return;
      }
    }
    const subjectTags = tagsInUse(await storage.listResearchDatasets()).filter(isSubjectTag).slice(0, 120);
    const data = await generateStructuredJson(getAiClient(), {
      ...briefLabelPrompt(brief, verticals, subjectTags),
      schema: briefLabelSchema,
      thinkingLevel: "low",
      timeoutMs: TIMEOUT_BRIEF_LABELS_MS,
    });
    res.json({ ...normalizeBriefLabels(data, verticals, subjectTags), source: "suggested" });
  } catch (err) {
    respondToResearchError(res, err, "suggest the vertical");
  }
});

app.get("/api/research/datasets", async (_req, res) => {
  try {
    res.json({ datasets: await (await getStorage()).listResearchDatasets() });
  } catch (err) {
    respondToResearchError(res, err, "list research");
  }
});

app.get("/api/research/datasets/:id", async (req, res) => {
  try {
    const dataset = await (await getStorage()).getResearchDataset(req.params.id);
    if (!dataset || dataset.archived) throw new ResearchDatasetNotFoundError(req.params.id);
    res.json({ dataset });
  } catch (err) {
    respondToResearchError(res, err, "load research");
  }
});

// The original file, for a reviewer checking a fact against its source.
app.get("/api/research/datasets/:id/files/:fileId", async (req, res) => {
  try {
    const dataset = await (await getStorage()).getResearchDataset(req.params.id);
    const file = dataset?.files.find((f) => f.id === req.params.fileId);
    const stored = file ? await (await getResearchFileStore()).get(file.storedId) : null;
    if (!file || !stored) {
      res.status(404).json({ error: "That file was not found." });
      return;
    }
    res.set("Content-Type", stored.contentType);
    res.set("Content-Disposition", `inline; filename="${file.fileName.replace(/[^\w .()-]/g, "_")}"`);
    res.set("Cache-Control", "private, max-age=300");
    res.send(stored.bytes);
  } catch (err) {
    respondToResearchError(res, err, "load the research file");
  }
});

async function researchSourceSheets(file: ResearchFileRef): Promise<SourceSheet[] | null> {
  const stored = await (await getResearchFileStore()).get(file.storedId);
  return stored ? cachedSourceSheets(file.storedId, file.fileName, stored.bytes) : null;
}

// The part of a spreadsheet or document a figure came from, to show beside it. PDFs and images are
// shown by the browser itself, from the file route above.
app.get("/api/research/datasets/:id/files/:fileId/view", async (req, res) => {
  try {
    const dataset = await (await getStorage()).getResearchDataset(req.params.id);
    const file = dataset?.files.find((f) => f.id === req.params.fileId);
    if (!file || !(isSpreadsheet(file.fileName) || isTextDocument(file.fileName))) {
      res.status(404).json({ error: "That file cannot be shown here." });
      return;
    }
    let sheets: SourceSheet[] | null = null;
    try {
      sheets = await researchSourceSheets(file);
    } catch (err: any) {
      console.error(`[RESEARCH] Could not read ${file.storedId} for viewing:`, err?.message || err);
      res.status(422).json({ error: "This file could not be opened here. Open the original instead." });
      return;
    }
    if (!sheets) {
      res.status(404).json({ error: "That file was not found." });
      return;
    }
    const q = (key: string) => (typeof req.query[key] === "string" ? (req.query[key] as string).slice(0, 200) : "");
    res.set("Cache-Control", "private, no-store");
    res.json(viewSource(sheets, isSpreadsheet(file.fileName) ? "table" : "text", { location: q("location"), figure: q("figure"), sheet: q("sheet") }));
  } catch (err) {
    respondToResearchError(res, err, "open the source");
  }
});

// Figures whose number is nowhere in the spreadsheet they came from. Worked out on request rather
// than at upload, so it also covers research uploaded before this check existed.
app.get("/api/research/datasets/:id/checks", async (req, res) => {
  try {
    const dataset = await (await getStorage()).getResearchDataset(req.params.id);
    if (!dataset) throw new ResearchDatasetNotFoundError(req.params.id);
    const notInSource: string[] = [];
    const unreadable: string[] = [];
    for (const file of dataset.files.filter((f) => isSpreadsheet(f.fileName))) {
      const facts = dataset.facts.filter((f) => f.fileName === file.fileName);
      if (facts.length === 0) continue;
      try {
        const sheets = await researchSourceSheets(file);
        if (sheets) notInSource.push(...figuresNotInSource(facts, sheets));
        else unreadable.push(file.fileName);
      } catch {
        unreadable.push(file.fileName);
      }
    }
    res.json({ notInSource, unreadable });
  } catch (err) {
    respondToResearchError(res, err, "check the figures");
  }
});

// Finds a dataset's highlights and saves them beside any a person chose. The asking takes a while, so
// the answer is joined to the dataset as it stands when it arrives, and the write is compare-and-swap.
const HIGHLIGHT_WRITE_ATTEMPTS = 3;
async function findHighlights(storage: StorageAdapter, id: string, actor: string): Promise<ResearchDataset> {
  const asked = await storage.getResearchDataset(id);
  if (!asked || asked.archived) throw new ResearchDatasetNotFoundError(id);
  const ask = highlightsInput(asked);
  const startedAt = Date.now();
  const data = ask
    ? (await generateStructuredJsonWithFallback(getAiClient(), { systemInstruction: HIGHLIGHTS_SYSTEM_INSTRUCTION, input: ask.input, schema: highlightsSchema }, PARTNER_SIDE_ATTEMPTS)).data
    : null;
  for (let attempt = 1; ; attempt++) {
    const latest = await storage.getResearchDataset(id);
    if (!latest || latest.archived) throw new ResearchDatasetNotFoundError(id);
    const reworded: string[] = [];
    const found = ask ? normalizeHighlights(data, ask.refs, latest, () => crypto.randomUUID(), (reason) => reworded.push(reason)) : [];
    try {
      const dataset = await storage.updateResearchDataset(id, { ...latest, highlights: mergeHighlights(latest, found), actor }, latest.revision);
      const proposed = Array.isArray((data as any)?.highlights) ? (data as any).highlights.length : 0;
      console.log(`[HIGHLIGHTS] ${id}: ${found.length} of ${proposed} proposed kept, ${reworded.length} on the partner's own words${reworded.length ? ` (${reworded.join("; ")})` : ""}, ${viewHighlights(dataset).length} shown, in ${((Date.now() - startedAt) / 1000).toFixed(1)}s.`);
      return dataset;
    } catch (err) {
      if (!(err instanceof RevisionConflictError) || attempt >= HIGHLIGHT_WRITE_ATTEMPTS) throw err;
    }
  }
}

/** The same after a reading, where losing the highlights must not lose the figures. */
async function withHighlights(storage: StorageAdapter, dataset: ResearchDataset, actor: string): Promise<ResearchDataset> {
  if (dataset.facts.length === 0) return dataset;
  try {
    return await findHighlights(storage, dataset.id, actor);
  } catch (err: any) {
    console.error(`[HIGHLIGHTS] None found for ${dataset.id}:`, err?.message || err);
    return dataset;
  }
}

app.post("/api/research/datasets/:id/highlights", async (req, res) => {
  req.socket.setTimeout(0);
  holdOpenForLongRequest(req, res);
  logUsageOnFinish(req, res, "research_highlights");
  try {
    res.json({ dataset: await findHighlights(await getStorage(), req.params.id, actorName(req)) });
  } catch (err) {
    respondToResearchError(res, err, "find highlights");
  }
});

const researchUpload = multer({ dest: os.tmpdir(), limits: { fileSize: MAX_PACKAGE_FILE_BYTES, files: MAX_RESEARCH_FILES } });
const receiveResearchFiles: express.RequestHandler = (req, res, next) => {
  researchUpload.array("files", MAX_RESEARCH_FILES)(req, res, (err: any) => {
    if (!err) return next();
    const message = err?.code === "LIMIT_FILE_SIZE"
      ? `Each file must be under ${Math.round(MAX_PACKAGE_FILE_BYTES / 1024 / 1024)} MB.`
      : err?.code === "LIMIT_FILE_COUNT" || err?.code === "LIMIT_UNEXPECTED_FILE"
        ? `Upload at most ${MAX_RESEARCH_FILES} files at once.`
        : "The upload could not be read.";
    res.status(400).json({ error: message });
  });
};

// One call reads every file of an upload together, so a write-up and the export it describes are
// read side by side. Images go in as images; everything else as files the code interpreter opens.
async function runResearchExtraction(
  openai: OpenAI,
  files: Array<{ name: string; buffer: Buffer; mimeType: string; role: ResearchFileRef["role"] }>,
  providerHint: string | null,
  uploaded: string[],
  labeling: { verticals: Vertical[]; tags: string[] },
  alreadyRead: string[] = [],
): Promise<string> {
  const content: any[] = [];
  for (const file of files) {
    if (file.mimeType.startsWith("image/")) {
      content.push({ type: "input_image", image_url: `data:${file.mimeType};base64,${file.buffer.toString("base64")}`, detail: "high" });
      content.push({ type: "input_text", text: `(The image above is the file "${file.name}".)` });
      continue;
    }
    const stored = await openai.files.create({ file: await toFile(file.buffer, file.name, { type: file.mimeType }), purpose: "assistants" });
    uploaded.push(stored.id);
    content.push({ type: "input_file", file_id: stored.id });
  }
  content.push({ type: "input_text", text: "Read these research files and return the JSON object described." });
  const response = await openai.responses.create({
    model: "gpt-5.6",
    tools: [{ type: "code_interpreter", container: { type: "auto", memory_limit: "4g" } }],
    input: [{ role: "user", content }],
    instructions: extractionInstructions(files.map((f) => ({ fileName: f.name, role: f.role })), isPartnerProviderId(providerHint) ? providerHint : null, labeling, alreadyRead),
  } as any);
  return response.output_text || "";
}

app.post("/api/research/datasets", receiveResearchFiles, async (req, res) => {
  req.socket.setTimeout(0);
  // Reading a few PDFs and spreadsheets takes minutes, past Cloudflare's 100-second limit.
  holdOpenForLongRequest(req, res);
  logUsageOnFinish(req, res, "research_upload", { advertiserName: typeof req.body?.advertiserName === "string" ? req.body.advertiserName : undefined });
  const received = (req.files as Express.Multer.File[] | undefined) ?? [];
  const openaiFileIds: string[] = [];
  let openai: OpenAI | null = null;
  try {
    if (received.length === 0) {
      res.status(400).json({ error: "No file was uploaded." });
      return;
    }
    const rejected = received.filter((f) => !isResearchFileType(f.originalname || ""));
    if (rejected.length > 0) {
      res.status(400).json({ error: `These files are not a type the library reads: ${rejected.map((f) => f.originalname).join(", ")}. Use PDF, Word, Excel, CSV or an image.` });
      return;
    }
    const files = received.map((f) => {
      const buffer = fs.readFileSync(f.path);
      return {
        name: f.originalname,
        buffer,
        mimeType: f.mimetype || "application/octet-stream",
        role: fileRoleOf(f.originalname),
        sha256: crypto.createHash("sha256").update(buffer).digest("hex"),
      };
    });

    // The same file twice in the library would double its facts in a plan.
    const storage = await getStorage();
    const [library, { verticals }] = await Promise.all([storage.listResearchDatasets(), currentVerticals()]);
    const duplicates = files.flatMap((f) => {
      const match = library.find((d) => (d.fileHashes ?? []).includes(f.sha256));
      return match ? [`"${f.name}" is already in the library as "${match.title}"`] : [];
    });
    const fresh = files.filter((f, i) => !library.some((d) => (d.fileHashes ?? []).includes(f.sha256)) && files.findIndex((g) => g.sha256 === f.sha256) === i);
    if (fresh.length === 0) {
      res.status(409).json({ error: `${duplicates.join("; ")}.`, code: "DUPLICATE" });
      return;
    }

    const actor = actorName(req);
    const now = new Date().toISOString();
    const fileStore = await getResearchFileStore();
    sendLongRequestProgress(res, { status: "storing", files: fresh.length });
    const refs: ResearchFileRef[] = await Promise.all(fresh.map(async (f) => ({
      id: crypto.randomUUID(),
      fileName: f.name,
      sizeBytes: f.buffer.length,
      contentType: f.mimeType,
      sha256: f.sha256,
      storedId: await fileStore.put(f.buffer, f.name),
      role: f.role,
      uploadedAt: now,
      uploadedBy: actor,
    })));

    const providerHint = typeof req.body?.provider === "string" && req.body.provider !== "auto" ? req.body.provider : null;
    sendLongRequestProgress(res, { status: "reading", files: fresh.length });
    let extraction: ResearchDataset["extraction"] = { status: "done", at: now };
    let parsed: any = null;
    try {
      openai = getOpenaiClient();
      const output = await runResearchExtraction(openai, fresh, providerHint, openaiFileIds, { verticals, tags: tagsInUse(library) });
      parsed = parseModelJson(output, fresh[0].name);
    } catch (err: any) {
      // The files are kept: the upload is not lost, and the reviewer can add the facts by re-reading later.
      console.error("[RESEARCH] Extraction failed:", err?.message || err);
      extraction = { status: "failed", at: now, error: String(err?.message || err).slice(0, 300) };
    }
    const read = normalizeExtraction(parsed, refs, () => crypto.randomUUID(), verticals);
    // The uploader's advertiser wins; otherwise whom the material says it was prepared for.
    const preparedFor = (typeof req.body?.advertiserName === "string" ? req.body.advertiserName.trim().slice(0, 120) : "") || read.preparedFor;
    // Research made for someone starts as theirs alone; widening it is a person's decision. The AI's
    // labels are stored unconfirmed, so nothing is suggested from them until the review is saved.
    const labels = normalizeLabels({ ...read.labels, ...(preparedFor ? { audience: "advertiser" } : read.labels.audience === "advertiser" ? { audience: undefined } : {}) }, { advertiserName: preparedFor, verticals });
    const dataset = await storage.createResearchDataset({
      title: read.title,
      provider: isPartnerProviderId(providerHint) ? providerHint : read.provider !== "other" ? read.provider : guessProvider(...fresh.map((f) => f.name)),
      providerLabel: read.providerLabel,
      advertiserName: preparedFor,
      ...labels,
      category: read.category,
      markets: read.markets,
      period: read.period,
      description: read.description,
      notes: read.notes,
      extraction,
      files: refs,
      facts: read.facts,
      actor,
    });
    console.log(`[RESEARCH] ${dataset.id} "${dataset.title}" by ${actor}: ${refs.length} file(s), ${dataset.facts.length} fact(s), extraction ${extraction.status}.`);
    sendLongRequestProgress(res, { status: "highlights", figures: dataset.facts.length });
    res.json({ dataset: await withHighlights(storage, dataset, actor), duplicates });
  } catch (err) {
    respondToResearchError(res, err, "upload research");
  } finally {
    for (const f of received) {
      try {
        if (fs.existsSync(f.path)) fs.unlinkSync(f.path);
      } catch {}
    }
    for (const id of openaiFileIds) {
      openai?.files.delete(id).catch((err: any) => console.error("[RESEARCH] Could not delete OpenAI file:", err?.message || err));
    }
  }
});

// Reads the stored originals again, for an upload that failed or missed figures. The reading takes
// minutes, so it is joined to the dataset as it stands when it finishes: whatever was reviewed
// meanwhile is kept, and the write is still compare-and-swap.
const REREAD_WRITE_ATTEMPTS = 3;
app.post("/api/research/datasets/:id/reread", async (req, res) => {
  req.socket.setTimeout(0);
  holdOpenForLongRequest(req, res);
  const openaiFileIds: string[] = [];
  let openai: OpenAI | null = null;
  try {
    const storage = await getStorage();
    const existing = await storage.getResearchDataset(req.params.id);
    if (!existing || existing.archived) throw new ResearchDatasetNotFoundError(req.params.id);
    logUsageOnFinish(req, res, "research_upload", { advertiserName: existing.advertiserName || undefined, detail: "reread" });
    if (existing.facts.length >= MAX_FACTS_PER_DATASET) {
      res.status(422).json({ error: `This upload already has the most figures one can hold (${MAX_FACTS_PER_DATASET}).`, code: "FULL" });
      return;
    }
    const [library, { verticals }, fileStore] = await Promise.all([storage.listResearchDatasets(), currentVerticals(), getResearchFileStore()]);
    const files = await Promise.all(existing.files.map(async (f) => {
      const stored = await fileStore.get(f.storedId);
      return stored ? { name: f.fileName, buffer: stored.bytes, mimeType: f.contentType, role: f.role } : null;
    }));
    const found = files.filter((f): f is NonNullable<typeof f> => f !== null);
    if (found.length === 0) {
      res.status(404).json({ error: "The original files were not found, so they cannot be read again. Upload them as new research." });
      return;
    }
    sendLongRequestProgress(res, { status: "reading", files: found.length });
    let parsed: any;
    try {
      openai = getOpenaiClient();
      parsed = parseModelJson(await runResearchExtraction(openai, found, existing.provider === "other" ? null : existing.provider, openaiFileIds, { verticals, tags: tagsInUse(library) }, existing.facts.map((f) => f.statement)), found[0].name);
    } catch (err: any) {
      // Nothing is written: a failed second reading must not mark a good upload as failed.
      console.error("[RESEARCH] Reading again failed:", err?.message || err);
      res.status(502).json({ error: "The files could not be read this time. Nothing was changed; try again in a few minutes.", code: "READ_FAILED" });
      return;
    }
    const actor = actorName(req);
    const read = normalizeExtraction(parsed, existing.files, () => crypto.randomUUID(), verticals);
    let saved: ResearchDataset;
    let outcome: { added: number; repeats: number; overLimit: number };
    for (let attempt = 1; ; attempt++) {
      const latest = await storage.getResearchDataset(existing.id);
      if (!latest || latest.archived) throw new ResearchDatasetNotFoundError(existing.id);
      const merged = mergeReread(latest.facts, read.facts);
      const advertiserName = latest.advertiserName || (latest.extraction.status === "failed" ? read.preparedFor : "");
      // A first reading that failed proposed no labels either; labels anyone has set are left alone.
      const labels = needsLabels(latest) && !latest.verticals?.length && !latest.tags?.length
        ? normalizeLabels({ ...read.labels, ...(advertiserName ? { audience: "advertiser" } : read.labels.audience === "advertiser" ? { audience: undefined } : {}) }, { advertiserName, verticals })
        : {};
      try {
        const dataset = await storage.updateResearchDataset(
          latest.id,
          { ...latest, ...fillDetails(latest, read), ...labels, advertiserName, facts: merged.facts, extraction: { status: "done", at: new Date().toISOString() }, actor },
          latest.revision,
        );
        console.log(`[RESEARCH] ${dataset.id} read again by ${actor}: ${merged.added} added, ${merged.repeats} already there, ${merged.overLimit} over the limit.`);
        saved = dataset;
        outcome = { added: merged.added, repeats: merged.repeats, overLimit: merged.overLimit };
        break;
      } catch (err) {
        if (!(err instanceof RevisionConflictError) || attempt >= REREAD_WRITE_ATTEMPTS) throw err;
      }
    }
    // New figures may hold a better highlight; with none, the ones there still stand.
    const dataset = outcome.added > 0 || !saved.highlights ? await withHighlights(storage, saved, actor) : saved;
    res.json({ dataset, ...outcome });
  } catch (err) {
    respondToResearchError(res, err, "read the research again");
  } finally {
    for (const id of openaiFileIds) {
      openai?.files.delete(id).catch((err: any) => console.error("[RESEARCH] Could not delete OpenAI file:", err?.message || err));
    }
  }
});

// The reviewer's changes: metadata, and each fact's wording, measure and approval.
app.put("/api/research/datasets/:id", async (req, res) => {
  try {
    const storage = await getStorage();
    const existing = await storage.getResearchDataset(req.params.id);
    if (!existing || existing.archived) throw new ResearchDatasetNotFoundError(req.params.id);
    const expected = Number(req.get("If-Match") ?? req.body?.revision);
    if (!Number.isInteger(expected)) {
      res.status(428).json({ error: "The research revision is required." });
      return;
    }
    const actor = actorName(req);
    const edited = applyDatasetEdit(existing, req.body, actor, new Date().toISOString(), (await currentVerticals()).verticals);
    const dataset = await storage.updateResearchDataset(existing.id, { ...edited, extraction: existing.extraction, files: existing.files, actor }, expected);
    res.json({ dataset });
  } catch (err) {
    respondToResearchError(res, err, "save research");
  }
});

app.post("/api/research/datasets/:id/archive", async (req, res) => {
  try {
    await (await getStorage()).archiveResearchDataset(req.params.id, actorName(req));
    res.json({ success: true });
  } catch (err) {
    respondToResearchError(res, err, "remove research");
  }
});

// Which figures a plan would be given, before it is built: the same selection generation makes, with
// no model call. An estimate for a new plan, because generation also ranks on the Brief of Record,
// which is written after the run starts. For a saved plan (planId) it is exact.
app.post("/api/research/preview-selection", async (req, res) => {
  try {
    const storage = await getStorage();
    const planId = typeof req.body?.planId === "string" ? req.body.planId : "";
    const plan = planId ? await storage.getPlan(planId) : null;
    if (planId && (!plan || plan.archived)) {
      res.status(404).json({ error: `Plan '${planId}' was not found.`, code: "NOT_FOUND" });
      return;
    }
    const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
    const [datasets, { providers }] = await Promise.all([loadPartnerDatasets(storage, req.body?.datasetIds), currentPartnerProviders()]);
    const pinned = normalizePins(req.body?.pinned);
    const partner = buildPartnerDossier(datasets, {
      advertiserName: plan ? plan.advertiserName || "" : text(req.body?.advertiserName, 200),
      providers,
      brief: plan ? partnerBriefFromPlan(plan) : { text: text(req.body?.text, 20000), geography: text(req.body?.geography, 4000) },
      pinned,
    });
    res.json({
      used: partner?.evidence.figures ?? [],
      leftOut: partner?.leftOut.flatMap((d) => d.figures) ?? [],
      pinned: partner?.evidence.pinned ?? [],
      droppedPins: partner ? partner.droppedPins : pinned.length,
    });
  } catch (err) {
    respondToResearchError(res, err, "preview the partner figures");
  }
});

// ---- Partner research on a finished plan ----
// The same partner dossier generation uses, added after the fact: the narrative is rewritten by the
// generation writer with the partner figures, the competitive landscape is drawn from spend data,
// and the model may propose budget moves the figures argue for. Preview changes nothing; the planner
// keeps what they want, and /apply re-checks each piece against the plan and the facts as they now
// stand before one compare-and-swap write.

const PARTNER_SIDE_ATTEMPTS: Array<{ thinkingLevel: "high" | "medium"; timeoutMs: number }> = [
  { thinkingLevel: "medium", timeoutMs: 75000 },
  { thinkingLevel: "medium", timeoutMs: 45000 },
];

// It reads the whole plan beside every figure, which takes longer than the others. A second try thinks
// less, so it answers when the first could not.
const PLAN_HIGHLIGHT_ATTEMPTS: Array<{ thinkingLevel: "medium" | "low"; timeoutMs: number }> = [
  { thinkingLevel: "medium", timeoutMs: 150000 },
  { thinkingLevel: "low", timeoutMs: 60000 },
];

async function loadPartnerDatasets(storage: StorageAdapter, rawIds: unknown): Promise<ResearchDataset[]> {
  const ids = [...new Set((Array.isArray(rawIds) ? rawIds : []).filter((id): id is string => typeof id === "string" && id.length > 0))].slice(0, 20);
  const datasets = await Promise.all(ids.map((id) => storage.getResearchDataset(id)));
  return datasets.filter((d): d is ResearchDataset => Boolean(d && !d.archived));
}

/**
 * What a saved plan is about, for choosing partner figures. Preview and apply must both use this:
 * a different brief would put different figures on the plan than the ones the planner reviewed.
 */
function partnerBriefFromPlan(plan: any): PartnerBrief {
  const payload = (plan?.payload || {}) as any;
  return partnerBrief({ ...payload, advertiser: plan?.advertiserName, geography: geographyForPrompt(payload.geography, payload.geographyConfig), briefOfRecord: payload.profile?.briefOfRecord });
}

function partnerBrief(from: { advertiser?: string; campaignFocus?: string; audienceDescription?: string; additionalContext?: string; targetPersonas?: string[]; geography?: string; briefOfRecord?: BriefOfRecord | null }): PartnerBrief {
  const record = from.briefOfRecord;
  return {
    text: [from.advertiser, from.campaignFocus, from.audienceDescription, from.additionalContext, ...(Array.isArray(from.targetPersonas) ? from.targetPersonas : []), record?.whatTheySell, ...(record?.productCategories ?? []), record?.primaryAudience].filter(Boolean).join(" "),
    geography: from.geography || "",
  };
}

/** The competitive landscape for a plan, or null when no dataset has the spend figures for one. */
async function buildCompetitiveLandscape(datasets: ResearchDataset[], planAdvertiser: string, providers: PartnerProvider[]): Promise<CompetitiveLandscape | null> {
  const source = competitiveSource(datasets);
  if (!source) return null;
  const { input, refs } = competitiveInput(source, planAdvertiser, providers);
  const { data } = await generateStructuredJsonWithFallback(getAiClient(), { systemInstruction: COMPETITIVE_SYSTEM_INSTRUCTION, input, schema: competitiveSchema }, PARTNER_SIDE_ATTEMPTS);
  return normalizeCompetitive(data, source, refs, { planAdvertiser, providers });
}

/** Up to three charts from the partner figures, or none when no figures make a fair comparison. */
async function buildPartnerCharts(datasets: ResearchDataset[], planAdvertiser: string, providers: PartnerProvider[], brief: PartnerBrief): Promise<PartnerChart[]> {
  const ask = chartsInput(datasets, { planAdvertiser, providers, brief, campaign: `CAMPAIGN: ${planAdvertiser}\nMarkets: ${brief.geography || "National"}\n${brief.text.slice(0, 2000)}` });
  if (!ask) return [];
  const { data } = await generateStructuredJsonWithFallback(getAiClient(), { systemInstruction: CHARTS_SYSTEM_INSTRUCTION, input: ask.input, schema: chartsSchema }, PARTNER_SIDE_ATTEMPTS);
  const charts = normalizeCharts(data, ask.refs, { planAdvertiser, providers, newId: () => crypto.randomUUID() });
  const asked = Array.isArray((data as any)?.charts) ? (data as any).charts.length : 0;
  console.log(`[PARTNER CHARTS] ${charts.length} of ${asked} proposed chart(s) kept.`);
  return charts;
}

/**
 * The few partner findings that matter most to a plan, what each means for it, and the figures that back
 * up its decisions. One call, so the two agree. Reads the profile it
 * is given, so a preview passes the text the planner is about to accept.
 */
async function findPlanHighlights(profile: any, about: { advertiser: string; briefBlock: string; campaignLine: string; campaignFocus?: string }, datasets: ResearchDataset[], providers: PartnerProvider[]): Promise<{ highlights: PartnerHighlight[]; proof: PartnerProof[] }> {
  // The page shows top domains on every plan but a CTV-first one, and publishers on every plan but a
  // display one. A figure beside something the page leaves out would be sent to a client unseen.
  const noDomains = about.campaignFocus === "CTV-first digital media plan";
  const noPublishers = about.campaignFocus === "Display/social/video plan";
  const places = proofInput(profile, (p) => p.target.section === "domainAffinity" && (p.kind === "publisher" ? noPublishers : noDomains));
  const ask = planHighlightsInput(profile, datasets, {
    planAdvertiser: about.advertiser,
    providers,
    places,
    plan: [about.briefBlock, about.campaignLine, describeChannelPlan(profile)].filter(Boolean).join("\n\n"),
  });
  if (!ask) return { highlights: [], proof: [] };
  const startedAt = Date.now();
  const { data } = await generateStructuredJsonWithFallback(getAiClient(), {
    systemInstruction: `${PLAN_HIGHLIGHTS_SYSTEM_INSTRUCTION}\n\n${PROOF_INSTRUCTION}`,
    input: ask.input,
    schema: { ...planHighlightsSchema, properties: { ...planHighlightsSchema.properties, proof: proofSchema }, required: [...planHighlightsSchema.required, "proof"] },
  }, PLAN_HIGHLIGHT_ATTEMPTS);
  const reworded: string[] = [];
  const context = {
    planAdvertiser: about.advertiser,
    providers,
    charts: profile.partnerEvidence?.charts,
    absentChannels: addableChannels(profile.channelStrategy?.mediaPlan).map((c) => c.product.displayName),
    newId: () => crypto.randomUUID(),
  };
  const found = normalizePlanHighlights(data, ask, profile, datasets, { ...context, onReworded: (reason) => reworded.push(reason) });
  const dropped: string[] = [];
  const proof = normalizeProof(data, ask, datasets, { ...context, onDropped: (reason) => dropped.push(reason) });
  const proposed = Array.isArray((data as any)?.highlights) ? (data as any).highlights.length : 0;
  console.log(`[PLAN HIGHLIGHTS] ${found.length} of ${proposed} proposed kept from ${ask.figures.size} figures${reworded.length ? `, words dropped: ${reworded.join("; ")}` : ""}, in ${((Date.now() - startedAt) / 1000).toFixed(1)}s.`);
  console.log(`[PROOF] ${proof.length} of ${Array.isArray((data as any)?.proof) ? (data as any).proof.length : 0} proposed kept for ${ask.places.size} places${dropped.length ? `, dropped: ${dropped.join("; ")}` : ""}.`);
  return { highlights: found, proof };
}

// Finds a saved plan's highlights and proof. Sent by the browser once a new plan is delivered and saved, so it
// costs the generation run nothing and reads the text QA left. Saves nothing: the browser adds them and
// auto-save writes them, the same as publisher justifications.
app.post("/api/plans/:id/partner-highlights", async (req, res) => {
  req.socket.setTimeout(0);
  holdOpenForLongRequest(req, res);
  logUsageOnFinish(req, res, "plan_highlights", { planId: req.params.id, detail: req.body?.auto === true ? "auto" : "manual" });
  try {
    const storage = await getStorage();
    const plan = await storage.getPlan(req.params.id);
    if (!plan || plan.archived) {
      res.status(404).json({ error: `Plan '${req.params.id}' was not found.`, code: "NOT_FOUND" });
      return;
    }
    const { profile, inputs } = auditInputsFromPlan(plan);
    const evidence: PartnerEvidence | undefined = profile.partnerEvidence;
    if (!evidence?.figures) {
      res.status(422).json({ error: "This plan kept no record of its partner figures. Use Update research to add highlights.", code: "NO_FIGURES" });
      return;
    }
    const advertiser = plan.advertiserName || "";
    const [datasets, { providers }] = await Promise.all([loadPartnerDatasets(storage, evidence.datasets.map((d) => d.id)), currentPartnerProviders()]);
    const { highlights, proof } = await findPlanHighlights(profile, { advertiser, briefBlock: inputs.briefBlock, campaignLine: inputs.campaignLine, campaignFocus: (plan.payload as any)?.campaignFocus }, datasets, providers);
    res.locals.usage = { advertiserName: advertiser, count: highlights.length + proof.length };
    res.json({ highlights, proof, figures: highlightFigures([...highlights, ...proof], evidence, datasets, advertiser, providers) });
  } catch (err: any) {
    console.error("[PLAN HIGHLIGHTS] Failed:", err?.message || err);
    respondToStorageError(res, err, "find the research highlights for this plan");
  }
});

function allocationChannelsOf(profile: any) {
  const mediaPlan = profile?.channelStrategy?.mediaPlan;
  const locked: string[] = profile?.channelStrategy?.lockedAllocationChannelIds || [];
  return {
    channels: (mediaPlan?.channels || []).map((c: any) => ({
      channelId: c.channelId,
      channelName: c.channelName,
      allocationPercent: c.allocationPercent,
      minPercent: c.manuallyForced ? 1 : c.minimumAllocationPercent,
      maxPercent: c.maximumAllocationPercent,
      locked: locked.includes(c.channelId),
    })),
    addable: addableChannels(mediaPlan).map((c) => ({ channelId: c.product.id, channelName: c.product.displayName })),
  };
}

app.post("/api/plans/:id/partner-research/preview", async (req, res) => {
  req.socket.setTimeout(0);
  holdOpenForLongRequest(req, res);
  try {
    const expectedRevision = Number(req.body?.expectedRevision);
    if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
      res.status(428).json({ error: "The plan's current revision is required.", code: "REVISION_REQUIRED" });
      return;
    }
    const storage = await getStorage();
    const plan = await storage.getPlan(req.params.id);
    if (!plan || plan.archived) {
      res.status(404).json({ error: `Plan '${req.params.id}' was not found.`, code: "NOT_FOUND" });
      return;
    }
    if (plan.revision !== expectedRevision) {
      res.status(409).json({ error: "This plan changed since you opened it. Reload it and try again.", code: "REVISION_CONFLICT", currentRevision: plan.revision });
      return;
    }
    const advertiser = plan.advertiserName || "";
    const [datasets, { providers }] = await Promise.all([loadPartnerDatasets(storage, req.body?.datasetIds), currentPartnerProviders()]);
    const partner = buildPartnerDossier(datasets, { advertiserName: advertiser, providers, brief: partnerBriefFromPlan(plan), pinned: normalizePins(req.body?.pinned) });
    if (!partner) {
      res.status(422).json({ error: "None of the chosen research has approved figures yet. Approve its figures in the research library first.", code: "NO_APPROVED_FACTS" });
      return;
    }
    const { profile, inputs } = auditInputsFromPlan(plan);
    const research = [...inputs.research.filter((d) => d.label !== PARTNER_DOSSIER_LABEL), { ...partner.dossier, failed: false }];

    const narrativeTask = (async () => {
      const draft = JSON.parse(JSON.stringify(profile));
      const { data } = await generateStructuredJsonWithFallback(
        getAiClient(),
        {
          systemInstruction: NARRATIVE_SYSTEM_INSTRUCTION,
          input: buildNarrativeInput({
            briefBlock: inputs.briefBlock,
            campaign: inputs.campaignLine,
            personas: describePersonas(profile),
            charts: describeCharts(profile),
            channelPlan: describeChannelPlan(profile),
            publishers: publishersLine(profile),
            ledger: ledgerFor(profile, { ...inputs, research }),
            research: `${partnerRulesFor(partner.evidence)}\n\n${researchForPrompt(research)}`,
            draft: currentNarrative(profile),
            planNote: planNarrativeNote(profile),
          }),
          schema: narrativeSchema,
        },
        NARRATIVE_ATTEMPTS,
      );
      applyNarrative(draft, data);
      return narrativeChanges(profile, draft);
    })();

    const { channels, addable } = allocationChannelsOf(profile);
    const allocationTask = (async () => {
      if (channels.length < 2) return [];
      const refs = factRefs(datasets, providers, undefined, undefined, partnerBriefFromPlan(plan), advertiser);
      const { data } = await generateStructuredJsonWithFallback(
        getAiClient(),
        { systemInstruction: ALLOCATION_SYSTEM_INSTRUCTION, input: allocationInput({ campaign: inputs.campaignLine, channels, addable, refs, planAdvertiser: advertiser }), schema: allocationSchema },
        PARTNER_SIDE_ATTEMPTS,
      );
      const proposals = normalizeAllocationProposals(data, { channels, addable, refs, planAdvertiser: advertiser, newId: () => crypto.randomBytes(5).toString("hex") });
      // Each is dry-run through the plan's own operations, so the planner sees the exact result.
      const context = await scoutApplyContext(storage, plan);
      const current = channels.map((c: any) => c.channelId);
      return proposals.flatMap((p) => {
        const result = applyOps(plan.payload, proposalOps(p, current), context);
        return result.rejected.length === 0 && result.changes.length > 0 ? [{ ...p, changes: result.changes }] : [];
      });
    })();

    // Written for the text the planner is about to accept, so this waits for the rewrite and nothing
    // else. The charts are left out: only /apply knows which are kept, and it removes any repeat.
    const highlightsTask = narrativeTask.catch(() => []).then((changes) => {
      const proposed = JSON.parse(JSON.stringify(profile));
      applyNarrativeChanges(proposed, changes);
      proposed.partnerEvidence = partner.evidence;
      return findPlanHighlights(proposed, { advertiser, briefBlock: inputs.briefBlock, campaignLine: inputs.campaignLine, campaignFocus: (plan.payload as any)?.campaignFocus }, datasets, providers);
    });

    const [narrative, proposals, competitive, charts, highlights] = await Promise.allSettled([narrativeTask, allocationTask, buildCompetitiveLandscape(datasets, advertiser, providers), buildPartnerCharts(datasets, advertiser, providers, partnerBriefFromPlan(plan)), highlightsTask]);
    const failure = (r: PromiseSettledResult<unknown>) => (r.status === "rejected" ? (r.reason?.message || String(r.reason)) : null);
    if (narrative.status === "rejected") console.error("[PARTNER RESEARCH] Narrative rewrite failed:", narrative.reason);
    if (proposals.status === "rejected") console.error("[PARTNER RESEARCH] Budget proposals failed:", proposals.reason);
    if (charts.status === "rejected") console.error("[PARTNER RESEARCH] Charts failed:", charts.reason);
    if (highlights.status === "rejected") console.error("[PARTNER RESEARCH] Highlights failed:", highlights.reason);
    if (competitive.status === "rejected") console.error("[PARTNER RESEARCH] Competitive landscape failed:", competitive.reason);
    console.log(`[PARTNER RESEARCH] Preview for plan ${plan.id} r${plan.revision}: ${partner.evidence.factCount} figures, ${narrative.status === "fulfilled" ? narrative.value.length : "no"} narrative change(s), ${proposals.status === "fulfilled" ? proposals.value.length : "no"} budget proposal(s), ${competitive.status === "fulfilled" && competitive.value ? "a" : "no"} competitive landscape.`);
    res.json({
      success: true,
      revision: plan.revision,
      evidence: partner.evidence,
      leftOut: partner.leftOut,
      droppedPins: partner.droppedPins,
      narrative: narrative.status === "fulfilled" ? narrative.value : [],
      proposals: proposals.status === "fulfilled" ? proposals.value : [],
      competitive: competitive.status === "fulfilled" ? competitive.value : null,
      charts: charts.status === "fulfilled" ? charts.value : [],
      highlights: highlights.status === "fulfilled" ? highlights.value.highlights : [],
      proof: highlights.status === "fulfilled" ? highlights.value.proof : [],
      errors: { highlights: failure(highlights), narrative: failure(narrative), proposals: failure(proposals), competitive: failure(competitive), charts: failure(charts) },
    });
  } catch (err: any) {
    console.error("[PARTNER RESEARCH] Preview failed:", err);
    respondToStorageError(res, err, "prepare the partner research for this plan");
  }
});

app.post("/api/plans/:id/partner-research/apply", async (req, res) => {
  logUsageOnFinish(req, res, "partner_research", { planId: req.params.id });
  try {
    const expectedRevision = Number(req.body?.expectedRevision);
    if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
      res.status(428).json({ error: "The revision this was prepared against is required.", code: "REVISION_REQUIRED" });
      return;
    }
    const storage = await getStorage();
    const plan = await storage.getPlan(req.params.id);
    if (!plan || plan.archived) {
      res.status(404).json({ error: `Plan '${req.params.id}' was not found.`, code: "NOT_FOUND" });
      return;
    }
    if (plan.revision !== expectedRevision) {
      res.status(409).json({ error: "This plan changed after the partner research was prepared. Prepare it again.", code: "REVISION_CONFLICT", currentRevision: plan.revision });
      return;
    }
    res.locals.usage = { advertiserName: plan.advertiserName };
    const advertiser = plan.advertiserName || "";
    const [datasets, { providers }] = await Promise.all([loadPartnerDatasets(storage, req.body?.datasetIds), currentPartnerProviders()]);
    // Rebuilt from the facts as they stand now, not taken from the browser.
    const partner = buildPartnerDossier(datasets, { advertiserName: advertiser, providers, brief: partnerBriefFromPlan(plan), pinned: normalizePins(req.body?.pinned) });
    if (!partner) {
      res.status(422).json({ error: "None of the chosen research has approved figures any more.", code: "NO_APPROVED_FACTS" });
      return;
    }
    const payload = JSON.parse(JSON.stringify(plan.payload)) as any;
    const profile = payload.profile;
    if (!profile || typeof profile !== "object") {
      res.status(422).json({ error: "This plan has no profile to add research to." });
      return;
    }
    const { applied, stale } = applyNarrativeChanges(profile, req.body?.narrative);
    const competitive = verifyCompetitive(req.body?.competitive, datasets.find((d) => d.id === req.body?.competitive?.datasetId), advertiser, providers);
    // Charts the planner kept replace the plan's own. With none kept, the plan keeps the ones it has
    // (a planner may have retitled them), unless their research is no longer used.
    const inUse = new Set(partner.evidence.datasets.map((d) => d.id));
    const used = datasets.filter((d) => inUse.has(d.id));
    const kept = verifyCharts(req.body?.charts, used, advertiser, providers);
    const charts = kept.length > 0 ? kept : refreshCharts(profile.partnerEvidence?.charts || [], used);
    partner.evidence = withChartFigures(partner.evidence, charts, datasets, advertiser, providers);
    // The same for highlights, except that ones the planner reworded or hid stay beside the new ones.
    const highlightContext = { planAdvertiser: advertiser, providers, charts };
    const own = rebuildHighlights(profile.partnerEvidence?.highlights, used, highlightContext);
    const chosen = rebuildHighlights(req.body?.highlights, used, highlightContext);
    const highlights = chosen.length > 0 ? mergePlanHighlights(withoutHiddenRepeats(own, chosen), chosen) : own;
    // Proof goes the same way. A proof for text the planner did not take says so beside it.
    const ownProof = rebuildProof(profile.partnerEvidence?.proof, used, highlightContext);
    const chosenProof = rebuildProof(req.body?.proof, used, highlightContext);
    const proof = chosenProof.length > 0 ? mergeProof(withoutHiddenProof(ownProof, chosenProof), chosenProof) : ownProof;
    if (highlights.length + proof.length > 0) partner.evidence = withPlanHighlights(partner.evidence, highlights, highlightFigures([...highlights, ...proof], partner.evidence, datasets, advertiser, providers), proof);
    attachPartnerResearch(profile, partner, { competitive, snapshotMaxChars: RESEARCH_SNAPSHOT_MAX_CHARS });

    // Budget moves: every kept proposal's operations are solved together, and if any part no
    // longer applies, none of them is (the planner approved a combined result).
    const accepted = (Array.isArray(req.body?.proposals) ? req.body.proposals : []).slice(0, 2);
    const verified = accepted.map((p: any) => verifyProposal(p, datasets, advertiser, providers));
    if (verified.some((p: unknown) => !p)) {
      res.status(422).json({ error: "A budget move no longer matches the partner figures it cites, so nothing was changed. Prepare the research again.", code: "PROPOSAL_STALE" });
      return;
    }
    let finalPayload = payload;
    let budgetChanges = 0;
    if (verified.length > 0) {
      const current = (profile.channelStrategy?.mediaPlan?.channels || []).map((c: any) => c.channelId);
      const ops = verified.flatMap((p: any) => proposalOps(p, current));
      const result = applyOps(payload, ops, await scoutApplyContext(storage, plan));
      if (result.rejected.length > 0 || result.changes.length === 0) {
        res.status(422).json({ error: "A budget move no longer applies to the plan, so nothing was changed.", reasons: result.rejected.map((r) => r.reason), code: "PROPOSAL_STALE" });
        return;
      }
      finalPayload = result.payload;
      budgetChanges = result.changes.length;
      const at = new Date().toISOString();
      const made: PartnerAllocationChange[] = verified.map((p: any) => ({ title: p.title, reason: p.reason, credits: p.credits, appliedAt: at, by: actorName(req) }));
      const evidence = finalPayload.profile.partnerEvidence;
      evidence.allocationChanges = [...(evidence.allocationChanges || []), ...made].slice(-6);
      await refreshCampaignRecap(storage, plan, finalPayload);
    }

    await checkpointBeforeWrite(storage, plan.id, "partner_research", actorName(req), { existing: plan });
    const updated = await storage.updatePlan(plan.id, {
      ...planPayloadFromBody({ title: plan.title, advertiserName: plan.advertiserName, settingsRevision: plan.settingsRevision, payload: finalPayload }),
      actor: actorName(req),
    }, expectedRevision);
    res.locals.usage = { advertiserName: plan.advertiserName, count: partner.evidence.factCount, detail: [...new Set(partner.evidence.providers.map((p) => p.id))].join(",") };
    console.log(`[PARTNER RESEARCH] Plan ${plan.id}: ${partner.evidence.factCount} figures, ${applied.length} narrative field(s) (${stale.length} stale), ${competitive ? "competitive landscape" : "no landscape"}, ${budgetChanges} budget change(s); r${expectedRevision} -> r${updated.revision}.`);
    // Told to the planner now rather than saved as a notice: the Data Partners panel keeps showing it
    // for as long as it is true.
    res.json({ success: true, plan: updated, applied, stale, budgetChanges, missedPins: (figureUse(finalPayload.profile)?.missedPins ?? []).map((f) => f.statement) });
  } catch (err: any) {
    respondToStorageError(res, err, "add the partner research to this plan");
  }
});

app.post("/api/plans/:id/campaign-recap", async (req, res) => {
  req.socket.setTimeout(0);
  holdOpenForLongRequest(req, res);
  logUsageOnFinish(req, res, "campaign_recap", { planId: req.params.id });
  let writingPlan = false;
  try {
    const expectedRevision = Number(req.body?.baseRevision);
    if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
      res.status(428).json({ error: "The plan revision is required to build the recap.", code: "REVISION_REQUIRED" });
      return;
    }
    const storage = await getStorage();
    const plan = await storage.getPlan(req.params.id);
    if (!plan || plan.archived) {
      res.status(404).json({ error: `Plan '${req.params.id}' was not found.`, code: "NOT_FOUND" });
      return;
    }
    if (plan.revision !== expectedRevision) {
      res.status(409).json({ error: "This plan changed since you opened it. Reload it and try again.", code: "REVISION_CONFLICT", currentRevision: plan.revision });
      return;
    }
    const profile: any = (plan.payload as any)?.profile ?? {};
    const usedIds = (Array.isArray(profile.pastCampaignsUsed) ? profile.pastCampaignsUsed : []).map((c: any) => String(c?.id ?? "")).filter(Boolean);
    const linkedIds = (await storage.listPerformanceCampaigns()).filter((c) => c.linkedPlanIds.includes(plan.id)).map((c) => c.id);
    let linked = (await campaignsById(storage, [...new Set([...linkedIds, ...usedIds])]))
      .filter((l) => l.campaign.kind !== "live" && isOwnCampaign(l, plan.advertiserName || ""));
    if (linked.length === 0) {
      res.status(422).json({ error: `No past campaigns of ${plan.advertiserName || "this advertiser"}'s are linked to this plan. Link one in Past performance first.`, code: "NO_CAMPAIGNS" });
      return;
    }
    // A missing or out-of-date review is written now: the recap's cards come from its findings.
    for (const l of linked.filter((x) => !x.review || x.reviewStale)) {
      try {
        await writeCampaignReview(storage, l.campaign as PerformanceCampaign, actorName(req));
      } catch (err) {
        // Another request may have written the same review meanwhile; the re-read below decides.
        if (!(err instanceof RevisionConflictError)) throw err;
      }
    }
    linked = await campaignsById(storage, linked.map((l) => l.campaign.id));
    if (linked.some((l) => !l.review || l.reviewStale)) throw new RevisionConflictError(0, "This campaign was changed by someone else.");
    const previous = hasCampaignRecap(profile) ? profile.campaignRecap : null;
    const keep = (previous?.recommendations || []).filter((r) => r.appliedAt);
    const mediaPlan = profile.channelStrategy?.mediaPlan;
    const applyContext = await scoutApplyContext(storage, plan);
    const planPublishers = (profile.ctvPublishers || []).map((p: any) => String(p?.publisher || "")).filter(Boolean);
    // The brief's KPIs decide what the recap is read against.
    const briefKpis: string[] = (Array.isArray((plan.payload as any)?.kpis) ? (plan.payload as any).kpis : []).map(String);
    const { data } = await generateStructuredJsonWithFallback(
      getAiClient(),
      {
        systemInstruction: RECAP_SYSTEM_INSTRUCTION,
        input: buildRecapInput(linked, {
          channels: (mediaPlan?.channels || []).map((c: any) => ({
            channelId: c.channelId,
            channelName: c.channelName,
            allocationPercent: c.allocationPercent,
            minPercent: c.manuallyForced ? 1 : c.minimumAllocationPercent,
            maxPercent: c.maximumAllocationPercent,
            locked: (profile.channelStrategy?.lockedAllocationChannelIds || []).includes(c.channelId),
          })),
          addable: addableChannels(mediaPlan).map((c) => ({ channelId: c.product.id, channelName: c.product.displayName })),
          publishers: planPublishers,
          addablePublishers: applyContext.publisherCatalog.filter((p) => p.enabled && !planPublishers.some((n: string) => n.toLowerCase() === p.name.toLowerCase())).map((p) => p.name),
          briefKpis,
        }, keep),
        schema: recapSchema,
      },
      BRIEF_ATTEMPTS,
    );
    const copy = normalizeRecapCopy(data, linked, () => crypto.randomBytes(5).toString("hex"), { briefKpis });
    const channels = (mediaPlan?.evaluatedCandidates || []).map((c: any) => ({ id: c.product.id, name: c.product.displayName, aliases: Array.isArray(c.product.aliases) ? c.product.aliases : [] }));
    const recap = assembleRecap(linked, copy, previous, { actor: actorName(req), benchmarks: channelBenchmarks(linked[0], channels), briefKpis });
    const hidden = new Set<string>(Array.isArray(profile.hiddenSections) ? profile.hiddenSections : []);
    // The model takes minutes, and the app's own background saves (segment recommendations, the
    // executive brief, persona headshots) can land on the plan meanwhile. The recap is a field of
    // its own, so it is written onto the plan as it now stands, still compare-and-swap. Only a
    // recap that itself changed during the build (another build, a removal) is a real conflict.
    writingPlan = true;
    let base = plan;
    let written: { updated: Awaited<ReturnType<typeof storage.updatePlan>>; recap: typeof recap } | null = null;
    for (let attempt = 0; !written; attempt++) {
      const baseProfile: any = (base.payload as any)?.profile ?? {};
      if (base !== plan && JSON.stringify(baseProfile.campaignRecap ?? null) !== JSON.stringify(profile.campaignRecap ?? null)) {
        throw new RevisionConflictError(base.revision, "The recap changed while this one was building.");
      }
      // Each change is dry-run on the plan as it stands, so the client sees its exact result. One
      // that does not apply keeps its words and evidence, and the planner works out a new change.
      const attemptRecap = structuredClone(recap);
      const payload = { ...(base.payload as any), profile: { ...baseProfile, campaignRecap: attemptRecap } };
      refreshRecapProposals(payload, (ops) => applyOps(payload, ops, applyContext));
      try {
        await checkpointBeforeWrite(storage, base.id, "recap", actorName(req), { existing: base });
        const updated = await storage.updatePlan(base.id, {
          ...planPayloadFromBody({ title: base.title, advertiserName: base.advertiserName, settingsRevision: base.settingsRevision, payload }),
          actor: actorName(req),
        }, base.revision);
        written = { updated, recap: attemptRecap };
      } catch (err) {
        if (!(err instanceof RevisionConflictError) || attempt >= 2) throw err;
        const latest = await storage.getPlan(plan.id);
        if (!latest || latest.archived) throw err;
        console.log(`[RECAP] Plan ${plan.id} moved to r${latest.revision} while the recap was building; writing it onto the latest revision.`);
        base = latest;
      }
    }
    const updated = written.updated;
    for (const rec of written.recap.recommendations) if (rec.needsReview) copy.dropped.push(`the plan change for "${rec.title}" (it does not fit the plan; work one out with ScoutAI)`);
    console.log(`[RECAP] Plan ${plan.id}: built from ${linked.length} campaign(s), ${recap.campaigns.reduce((n, c) => n + c.cards.length, 0)} card(s), ${recap.recommendations.length} recommendation(s)${copy.dropped.length ? `; left out ${copy.dropped.join("; ")}` : ""}.`);
    res.json({ success: true, plan: updated, dropped: copy.dropped, hidden: hidden.has(RECAP_SECTION) });
  } catch (err: any) {
    // A conflict on the plan's own write is the plan's, not a campaign's.
    if (writingPlan && err instanceof RevisionConflictError) {
      res.status(409).json({ error: "The plan changed while the recap was building. Reload the plan and try again.", code: "REVISION_CONFLICT", currentRevision: err.currentRevision });
      return;
    }
    respondToCampaignError(res, err, "build the campaign recap");
  }
});

// The plan's live campaign against the plan: pacing, delivery by media type, publishers.
app.get("/api/plans/:id/live", async (req, res) => {
  try {
    const storage = await getStorage();
    const plan = await storage.getPlan(req.params.id);
    if (!plan || plan.archived) {
      res.status(404).json({ error: `Plan '${req.params.id}' was not found.`, code: "NOT_FOUND" });
      return;
    }
    const live = (await linkedCampaigns(storage, plan.id)).find((l) => l.campaign.kind === "live");
    if (!live) {
      res.json({ live: null });
      return;
    }
    res.json({ live: { campaign: publicCampaign(live.campaign as PerformanceCampaign), comparison: liveComparison(live, plan.payload) } });
  } catch (err: any) {
    respondToCampaignError(res, err, "compare the live campaign with the plan");
  }
});

app.delete("/api/performance/campaigns/:id", async (req, res) => {
  try {
    await (await getStorage()).archivePerformanceCampaign(req.params.id, actorName(req));
    res.json({ success: true });
  } catch (err: any) {
    respondToCampaignError(res, err, "archive the campaign");
  }
});

// Soft delete. Plans are never destroyed, so a mis-click is always recoverable.
app.delete("/api/plans/:id", async (req, res) => {
  try {
    await (await getStorage()).archivePlan(req.params.id, actorName(req));
    logUsage(req, "plan_archive", { planId: req.params.id });
    res.json({ success: true });
  } catch (err: any) {
    respondToStorageError(res, err, "archive plan");
  }
});

// ---- Version history ----
// Checkpoints are taken by planHistory.ts as plans are written; these routes list them and put
// one back. Restoring is itself a write, so it checkpoints the current plan first and can be undone.

app.get("/api/plans/:id/versions", async (req, res) => {
  try {
    const storage = await getStorage();
    const plan = await storage.getPlan(req.params.id);
    if (!plan || plan.archived) {
      res.status(404).json({ error: `Plan '${req.params.id}' was not found.`, code: "NOT_FOUND" });
      return;
    }
    res.json({ success: true, versions: await storage.listPlanVersions(plan.id) });
  } catch (err: any) {
    respondToStorageError(res, err, "list plan versions");
  }
});

app.post("/api/plans/:id/versions/:versionId/restore", async (req, res) => {
  try {
    const expectedRevision = Number(req.get("If-Match") ?? req.body?.expectedRevision);
    if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
      res.status(428).json({ error: "An If-Match revision is required to restore a version.", code: "REVISION_REQUIRED" });
      return;
    }
    const storage = await getStorage();
    const plan = await storage.getPlan(req.params.id);
    if (!plan || plan.archived) {
      res.status(404).json({ error: `Plan '${req.params.id}' was not found.`, code: "NOT_FOUND" });
      return;
    }
    if (plan.revision !== expectedRevision) throw new RevisionConflictError(plan.revision);
    const version = await storage.getPlanVersion(plan.id, req.params.versionId);
    if (!version) {
      res.status(404).json({ error: "That version is no longer kept.", code: "NOT_FOUND" });
      return;
    }
    await checkpointBeforeWrite(storage, plan.id, "restore", actorName(req), { existing: plan });
    // The plan's name is kept: a restore puts the content back, and renaming is its own action.
    const updated = await storage.updatePlan(plan.id, {
      ...planPayloadFromBody({ title: plan.title, advertiserName: version.advertiserName, settingsRevision: version.settingsRevision, payload: version.payload }),
      actor: actorName(req),
    }, expectedRevision);
    console.log(`[HISTORY] Plan ${plan.id}: ${actorName(req)} restored the ${version.reason} version from ${version.createdAt} (r${version.planRevision}), r${expectedRevision} -> r${updated.revision}.`);
    res.json({ success: true, plan: updated });
  } catch (err: any) {
    respondToStorageError(res, err, "restore that version");
  }
});

app.post("/api/plans/:id/restore", async (req, res) => {
  try {
    await (await getStorage()).restorePlan(req.params.id, actorName(req));
    res.json({ success: true });
  } catch (err: any) {
    respondToStorageError(res, err, "restore plan");
  }
});

// --- images -------------------------------------------------------------------

// Stores a headshot the browser has already sized, and returns the URL the plan keeps.
app.post("/api/images", async (req, res) => {
  try {
    const image = decodeImageDataUrl(req.body?.dataUrl);
    if (!image) {
      res.status(400).json({ error: "A JPEG, PNG or WebP data URL is required." });
      return;
    }
    if (image.bytes.length > MAX_IMAGE_BYTES) {
      res.status(413).json({ error: "That image is too large to store." });
      return;
    }
    const id = await (await getImageStore()).put(image.bytes, image.contentType);
    res.json({ success: true, url: imageUrl(id) });
  } catch (err: any) {
    console.error("[IMAGES] Upload failed:", err?.message || err);
    res.status(500).json({ error: "The image could not be stored.", details: err?.message || String(err) });
  }
});

app.get("/api/images/:id", async (req, res) => {
  try {
    const id = req.params.id;
    if (!isImageId(id)) {
      res.status(404).end();
      return;
    }
    const image = await (await getImageStore()).get(id);
    if (!image) {
      res.status(404).end();
      return;
    }
    // Images are never overwritten (an edit makes a new one), so the browser can keep them.
    res.set("Cache-Control", "private, max-age=31536000, immutable");
    res.set("X-Robots-Tag", "noindex, nofollow");
    res.type(image.contentType).send(image.bytes);
  } catch (err: any) {
    console.error("[IMAGES] Read failed:", err?.message || err);
    res.status(502).end();
  }
});

// --- plan sharing -----------------------------------------------------------

// Public, unauthenticated view of an actively shared plan
// Sections built from the client's campaign data are left out of a share link while the planner
// has them switched off. Hiding is otherwise display-only, which is not enough for these: the
// share response would still carry them. Hidden personas and headshots are emptied the same way,
// and the research text and planner notices never go out at all (src/research/partnerShare.ts).
function withoutHiddenClientSections<T extends { payload: any }>(plan: T): T {
  const profile = plan.payload?.profile;
  const hidden: string[] = Array.isArray(profile?.hiddenSections) ? profile.hiddenSections : [];
  const drop = [[RECAP_SECTION, "campaignRecap"], [LEARNINGS_SECTION, "performanceLearnings"]].filter(([section, key]) => hidden.includes(section) && profile?.[key] !== undefined);
  // Detail blocks hidden inside a shown recap go the same way.
  const recap = hasCampaignRecap(profile) && !drop.some(([, key]) => key === "campaignRecap") ? clientRecap(profile.campaignRecap) : null;
  const personas = Array.isArray(profile?.personas) ? personasForShare(profile.personas, profile) : null;
  const executiveBrief = profile?.executiveBrief ? briefForShare(profile.executiveBrief, profile.personas) : null;
  if (!profile || typeof profile !== "object") return plan;
  const nextProfile: Record<string, any> = withoutInternalResearch({ ...profile, ...(recap ? { campaignRecap: recap } : {}), ...(personas ? { personas } : {}), ...(executiveBrief ? { executiveBrief } : {}) });
  for (const [, key] of drop) delete nextProfile[key];
  // The brief's vertical and tags are how research is filed here; a client is not shown them.
  const { verticals, verticalsSource, briefTags, ...payload } = plan.payload;
  return { ...plan, payload: { ...payload, profile: nextProfile } };
}

app.get("/api/share/plan", async (req, res) => {
  res.set("X-Robots-Tag", "noindex, nofollow");
  try {
    const token = String(req.query.token || "").trim();
    if (!token || token.length < 16) {
      res.status(400).json({ error: "A valid share token is required.", code: "INVALID_TOKEN" });
      return;
    }
    const storage = await getStorage();
    const plan = await storage.getPlanByShareToken(token);
    if (!plan || plan.archived || !plan.isShared) {
      res.status(404).json({
        error: "This shared media plan link does not exist, has expired, or was revoked.",
        code: "NOT_FOUND",
      });
      return;
    }
    // A planner checking a link before sending it is told apart from a client opening it, even
    // after their session has expired (see STAFF_DEVICE_COOKIE).
    const staff = staffViewerName(req);
    logUsage(req, "share_view", { planId: plan.id, advertiserName: plan.advertiserName, detail: staff ? "staff_preview" : "client", ...(staff ? { actor: staff } : {}) });
    // The link cannot read settings itself (no session), and the plan's pinned revision holds the
    // show/hide switches as they were when it was made, not as the admin has them now.
    const displaySettings = displaySettingsOf((await storage.getCurrentSettings()).settings);
    // The link cannot read the partner list itself either; logos uploaded since the plan was made should show.
    const partnerProviders = plan.payload?.profile && (plan.payload.profile as any).partnerEvidence
      ? (await currentPartnerProviders()).providers.map(({ id, name, logoUrl, color }) => ({ id, name, logoUrl, color }))
      : undefined;
    res.json({ success: true, plan: withoutHiddenClientSections(plan), displaySettings, staffPreview: Boolean(staff), partnerProviders });
  } catch (err: any) {
    respondToStorageError(res, err, "load shared plan");
  }
});

// Generate or enable a cryptographically secure share link (authenticated)
app.post("/api/plans/:id/share", async (req, res) => {
  try {
    const storage = await getStorage();
    const existing = await storage.getPlan(req.params.id);
    if (!existing) {
      res.status(404).json({ error: `Plan '${req.params.id}' was not found.`, code: "NOT_FOUND" });
      return;
    }
    const regenerate = req.body?.regenerate === true;
    let shareToken = existing.shareToken;
    if (!shareToken || regenerate) {
      // 256 bits of cryptographically secure randomness, URL-safe base64
      shareToken = `sec_${crypto.randomBytes(32).toString("base64url")}`;
    }
    const updated = await storage.setPlanShare(req.params.id, true, shareToken);
    // Reopening the share dialog on an already-shared plan is not a new share.
    if (!existing.isShared || shareToken !== existing.shareToken) {
      logUsage(req, "share_create", { planId: existing.id, advertiserName: existing.advertiserName, detail: regenerate ? "regenerated" : undefined });
    }
    res.json({ success: true, shareToken: updated.shareToken, isShared: true });
  } catch (err: any) {
    respondToStorageError(res, err, "enable plan sharing");
  }
});

// Revoke an active share link (authenticated)
app.post("/api/plans/:id/unshare", async (req, res) => {
  try {
    const storage = await getStorage();
    const updated = await storage.setPlanShare(req.params.id, false);
    logUsage(req, "share_revoke", { planId: updated.id, advertiserName: updated.advertiserName });
    res.json({ success: true, shareToken: updated.shareToken, isShared: false });
  } catch (err: any) {
    respondToStorageError(res, err, "revoke plan sharing");
  }
});

// Helper: Generate a realistic profile photo headshot using Gemini 3.1 Flash Image (Nano Banana 2)
/**
 * With a reference, the instruction edits that photo and the person stays the same; without one
 * (a first headshot, or Regenerate) a new face is cast from the persona. Edits used to be sent as
 * text only, so "add glasses" came back as a stranger in glasses.
 * The illustration style redraws the reference (with or without an instruction) in the fixed
 * campaign art direction, or casts a new illustrated face when there is none.
 */
async function generatePersonaHeadshot(persona: any, instruction?: string, retryCount: number = 0, reference: StoredImage | null = null, style: HeadshotStyle = "photo"): Promise<string | null> {
  try {
    const ai = getAiClient();
    
    // Clean up persona characteristics for natural, photorealistic prompt rendering
    const rawGender = persona.gender ? String(persona.gender).replace(/Skews\s+/i, "").replace(/\(\d+%\)/g, "").trim() : "person";
    const rawAge = persona.age ? String(persona.age).trim() : "35";
    const personaName = persona.name || "Audience Persona";

    const customDirective = instruction && instruction.trim()
      ? ` Creative instructions & styling directive: ${instruction.trim()}.`
      : "";

    // New plans carry a casting brief written alongside the other three personas, so the four
    // headshots come out as different people. Plans made before it keep the original prompt.
    const portrait = persona.portrait && typeof persona.portrait === "object" ? persona.portrait : null;
    const clean = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 240);
    const prompt = portrait
      ? [
          `A clean, authentic, high-quality 1:1 square photorealistic headshot portrait of a ${clean(portrait.apparentAge) || rawAge} year old ${clean(portrait.ethnicity)} ${clean(portrait.gender) || rawGender}.`,
          clean(portrait.appearance) && `Appearance: ${clean(portrait.appearance)}.`,
          clean(portrait.wardrobe) && `Wearing: ${clean(portrait.wardrobe)}.`,
          clean(portrait.expression) && `Expression: ${clean(portrait.expression)}, looking toward the camera.`,
          clean(portrait.setting) && `Background: ${clean(portrait.setting)}, softly out of focus.`,
          customDirective.trim(),
          "Natural, flattering portrait lighting. A real, specific individual, not a generic stock model. Single subject, centered on head and shoulders. No text, captions or name tags in the image.",
        ].filter(Boolean).join(" ")
      : `A clean, authentic, high-quality 1:1 square photographic studio headshot portrait of a ${rawAge} year old ${rawGender}, styled as ${personaName}.${customDirective} Professional portrait lighting, neutral soft-focus studio background, warm, confident, approachable facial expression facing directly toward camera. Single subject, tightly centered on head and shoulders.`;

    const illustrated = style === "illustration";
    const editPrompt = illustrated && reference
      ? buildIllustrationPrompt(persona, { hasReference: true, instruction })
      : reference && instruction?.trim()
      ? [
          "Edit this headshot photograph. It must remain the same individual: keep their face, facial features, skin tone, apparent age, hairline and identity exactly as they are.",
          `Apply only this change: ${instruction.trim()}.`,
          "Leave everything the change does not mention as it is. Keep it a 1:1 square photorealistic head-and-shoulders portrait with natural lighting, a single subject, and no text, captions or name tags.",
        ].join(" ")
      : null;
    const contents = editPrompt && reference
      ? [{ role: "user", parts: [{ text: editPrompt }, { inlineData: { mimeType: reference.contentType, data: reference.bytes.toString("base64") } }] }]
      : illustrated
      ? buildIllustrationPrompt(persona, { hasReference: false, instruction })
      : prompt;

    console.log(`[GEMINI IMAGE GEN] ${editPrompt ? "Editing" : "Generating"} headshot ${illustrated ? "illustration" : "photo"} for persona: '${personaName}' (attempt ${retryCount + 1})${instruction ? ` [Instruction: ${instruction.slice(0, 60)}]` : ""}...`);
    
    const response: any = await withTimeout(
      ai.models.generateContent({
        model: "gemini-3.1-flash-image",
        contents: contents as any,
        config: {
          responseModalities: ["IMAGE"],
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.MINIMAL,
          },
          imageConfig: {
            aspectRatio: "1:1",
            imageSize: "1K",
          } as any,
        } as any,
      }),
      45000, // Generous 45s timeout to accommodate queueing
      null
    );

    if (!response) {
      console.warn(`[GEMINI IMAGE GEN] Timed out for persona '${personaName}'.`);
      if (retryCount === 0) {
        console.log(`[GEMINI IMAGE GEN] Retrying headshot for persona '${personaName}'...`);
        return await generatePersonaHeadshot(persona, instruction, retryCount + 1, reference, style);
      }
      return null;
    }

    for (const candidate of response.candidates || []) {
      for (const part of candidate.content?.parts || []) {
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType || "image/jpeg";
          console.log(`[GEMINI IMAGE GEN] Headshot photo generated successfully for persona '${personaName}'.`);
          return `data:${mime};base64,${part.inlineData.data}`;
        }
      }
    }
    console.warn(`[GEMINI IMAGE GEN] No image data found in response for persona '${personaName}'.`);
    if (retryCount === 0) {
      return await generatePersonaHeadshot(persona, instruction, retryCount + 1, reference, style);
    }
  } catch (err: any) {
    console.error(`[GEMINI IMAGE GEN ERROR] Failed to generate headshot for persona '${persona?.name}':`, err?.message || err);
    if (retryCount === 0) {
      console.log(`[GEMINI IMAGE GEN] Retrying after error for persona '${persona?.name}'...`);
      return await generatePersonaHeadshot(persona, instruction, retryCount + 1, reference, style);
    }
  }
  return null;
}

// API: Generate individual persona headshot avatar on demand
app.post("/api/generate-persona-avatar", async (req, res) => {
  try {
    const { persona, instruction, referenceUrl } = req.body;
    const style: HeadshotStyle = isHeadshotStyle(req.body?.style) ? req.body.style : "photo";
    if (!persona || !persona.name) {
      res.status(400).json({ error: "Persona details required." });
      return;
    }
    // Only an edit or an illustration redraw uses a reference. If it cannot be read the request
    // still runs, from text alone.
    const wantsReference = style === "illustration" || (typeof instruction === "string" && instruction.trim());
    const reference = wantsReference ? await loadImageFromUrl(referenceUrl) : null;
    console.log(`[API /api/generate-persona-avatar] Generating ${style} headshot for ${persona.name}${instruction ? ` with custom instruction${reference ? " on the current photo" : ""}` : ""}...`);
    const avatarUrl = await generatePersonaHeadshot(persona, instruction, 0, reference, style);
    if (avatarUrl) {
      res.json({ success: true, avatarUrl });
    } else {
      res.status(500).json({ error: "Failed to generate persona headshot.", details: "Image generation model returned no image." });
    }
  } catch (err: any) {
    console.error("Error in /api/generate-persona-avatar:", err);
    res.status(500).json({ error: "Failed to generate persona headshot.", details: err.message || err });
  }
});

// API: Segment recommendations for a finished profile. Called by the client once the
// profile has rendered - like the headshots - so the final, post-remediation personas are
// the input and none of this time lands on the generate-profile deadline.
app.post("/api/generate-segments", async (req, res) => {
  // High thinking can run 90s and its fallback another 60s, past Cloudflare's 100-second limit
  // on a silent request (a 524 in production).
  holdOpenForLongRequest(req, res);
  logUsageOnFinish(req, res, "segments_generate", { advertiserName: typeof req.body?.advertiserName === "string" ? req.body.advertiserName : undefined });
  try {
    const request = sanitizeSegmentRequest(req.body);
    const usablePersonaIndices = request.personas
      .map((persona, index) => (persona ? index : -1))
      .filter((index) => index >= 0);

    // Top-up asks for a little slack because the normalizer may still drop a duplicate.
    const [minItems, maxItems, maxCount] = request.mode === "initial"
      ? [MIN_AI_SEGMENTS, MAX_AI_SEGMENTS, MAX_AI_SEGMENTS]
      : [request.count, Math.min(MAX_AI_SEGMENTS, request.count + 2), request.count];

    const { systemInstruction, input } = buildSegmentPrompt(request);
    const { data, thinkingLevel } = await generateStructuredJsonWithFallback(
      getAiClient(),
      {
        systemInstruction,
        input,
        schema: buildSegmentResponseSchema(minItems, maxItems, request.personas.length),
      },
      [
        { thinkingLevel: "high", timeoutMs: TIMEOUT_SEGMENTS_HIGH_MS },
        { thinkingLevel: "medium", timeoutMs: TIMEOUT_SEGMENTS_FALLBACK_MS },
      ],
    );

    const segments = normalizeSegments(data, {
      usablePersonaIndices,
      reservedNames: [...request.existingSegments.map((s) => s.name), ...request.removedNames],
      existingDimensions: request.existingSegments.map((s) => s.dimension),
      planAudiences: request.planAudiences,
      maxCount,
    });

    if (segments.length === 0) {
      res.status(502).json({ error: "The model returned no usable segment recommendations. Please try again." });
      return;
    }

    console.log(`[API /api/generate-segments] ${request.mode}: ${segments.length} segment(s) via ${GEMINI_FLASH_MODEL} (${thinkingLevel} thinking).`);
    res.json({ segments, model: GEMINI_FLASH_MODEL, thinkingLevel });
  } catch (err: any) {
    console.error("Error in /api/generate-segments:", err);
    res.status(502).json({ error: "Could not generate segment recommendations.", details: err?.message || String(err) });
  }
});

// The executive brief. The client sends the plan as the planner sees it (edits applied, hidden
// sections left out) rather than a plan id, so an unsaved or just-edited plan is summarised as it
// stands. The model writes the words; normalizeBrief fills the facts back in from the plan.
app.post("/api/executive-brief", async (req, res) => {
  req.socket.setTimeout(0);
  // Same attempts as segments (90s, then 60s): held open so Cloudflare does not end it with a 524.
  holdOpenForLongRequest(req, res);
  logUsageOnFinish(req, res, "exec_brief", { advertiserName: typeof req.body?.snapshot?.advertiserName === "string" ? req.body.snapshot.advertiserName : undefined });
  try {
    const snapshot = sanitizeBriefSnapshot(req.body?.snapshot);
    if (snapshot.channels.length === 0) {
      res.status(400).json({ error: "This plan has no channel plan yet, so there is nothing to summarise." });
      return;
    }
    const instructions = typeof req.body?.instructions === "string" ? req.body.instructions : "";
    const { systemInstruction, input } = buildBriefPrompt(snapshot, instructions);
    const { data, thinkingLevel } = await generateStructuredJsonWithFallback(
      getAiClient(),
      { systemInstruction, input, schema: buildBriefResponseSchema(snapshot) },
      BRIEF_ATTEMPTS,
    );
    const brief = normalizeBrief(data, snapshot, { instructions, model: `${GEMINI_FLASH_MODEL} (${thinkingLevel})` });
    console.log(`[API /api/executive-brief] ${brief.sections.length} section(s), ${brief.plannerNotes.length} planner note(s) via ${GEMINI_FLASH_MODEL} (${thinkingLevel} thinking).`);
    res.json({ brief });
  } catch (err: any) {
    console.error("Error in /api/executive-brief:", err);
    res.status(502).json({ error: "The executive summary could not be written. Please try again.", details: err?.message || String(err) });
  }
});

// Configuration for Presentation Slide Studio Aspect Ratios (gpt-image-2.5-sunburst)
// All sizes adhere to width and height being multiples of 16, within 655,360 - 8,294,400 pixels
const SLIDE_ASPECT_RATIO_CONFIG: Record<
  string,
  { size: string; width: number; height: number; type: "horizontal" | "square" | "vertical"; name: string }
> = {
  "21:9": { size: "2560x1088", width: 2560, height: 1088, type: "horizontal", name: "Ultrawide" },
  "2:1":  { size: "2560x1280", width: 2560, height: 1280, type: "horizontal", name: "Univisium" },
  "16:9": { size: "2560x1440", width: 2560, height: 1440, type: "horizontal", name: "Widescreen" },
  "3:2":  { size: "2160x1440", width: 2160, height: 1440, type: "horizontal", name: "Classic 3:2" },
  "4:3":  { size: "1920x1440", width: 1920, height: 1440, type: "horizontal", name: "Standard 4:3" },
  "1:1":  { size: "2048x2048", width: 2048, height: 2048, type: "square", name: "Square" },
  "3:4":  { size: "1440x1920", width: 1440, height: 1920, type: "vertical", name: "Portrait 3:4" },
  "2:3":  { size: "1440x2160", width: 1440, height: 2160, type: "vertical", name: "Portrait 2:3" },
  "9:16": { size: "1440x2560", width: 1440, height: 2560, type: "vertical", name: "Vertical / Mobile" },
};

// API: Generate Presentation Slides for Personas using gpt-image-2.5-sunburst
app.post("/api/personas/generate-slide", async (req, res) => {
  // Prevent socket timeout on long-running image generation
  req.socket.setTimeout(0);
  logUsageOnFinish(req, res, "slide_generate", { detail: "personas", advertiserName: typeof req.body?.advertiserName === "string" ? req.body.advertiserName : undefined });

  try {
    const {
      mode = "portfolio", // "portfolio" (4-in-1) | "spotlight" (1 persona)
      personaIndex = 0,
      personas: requestedPersonas = [],
      advertiserName = "",
      campaignFocus = "",
      geography = "",
      style = "corporate_light", // "corporate_light" | "modern_dark" | "minimal_slate"
      aspectRatio = "16:9",
      customNotes = "",
    } = req.body || {};

    // Slides go to the client, so they follow the share link even if a client sends hidden ones.
    const personas = personasForSlides(Array.isArray(requestedPersonas) ? requestedPersonas : []);
    if (personas.length === 0) {
      res.status(400).json({ error: "Personas array is required to generate presentation slide." });
      return;
    }
    // A slide is drawn from the persona exactly as generated. A missing field is refused rather
    // than filled with a stock age, income or narrative that would be rendered as fact.
    const REQUIRED_PERSONA_FIELDS = ["name", "age", "gender", "income", "watch", "browse", "buy", "narrative"];
    const slidePersonas = mode === "spotlight"
      ? [personas[Math.max(0, Math.min(personaIndex, personas.length - 1))]]
      : personas.slice(0, 4);
    const incomplete = slidePersonas
      .map((persona: any) => ({ name: persona?.name || "(unnamed persona)", missing: REQUIRED_PERSONA_FIELDS.filter((field) => !String(persona?.[field] ?? "").trim()) }))
      .filter((entry: any) => entry.missing.length > 0);
    if (incomplete.length > 0) {
      res.status(400).json({
        error: "A persona is missing details the slide needs.",
        details: incomplete.map((entry: any) => `${entry.name}: missing ${entry.missing.join(", ")}`).join("; "),
      });
      return;
    }

    let openai: OpenAI;
    try {
      openai = getOpenaiClient();
    } catch (clientErr: any) {
      res.status(500).json({ error: "OpenAI client configuration error.", details: clientErr.message || clientErr });
      return;
    }

    const ratioInfo = SLIDE_ASPECT_RATIO_CONFIG[aspectRatio] || SLIDE_ASPECT_RATIO_CONFIG["16:9"];
    const targetSize = ratioInfo.size;

    console.log(`[API /api/personas/generate-slide] Starting slide generation. Mode: '${mode}', Style: '${style}', Ratio: '${aspectRatio} (${ratioInfo.name} - ${targetSize})', Personas count: ${personas.length}`);

    // EXACT BRAND DESIGN GUIDE (Mandatory across all slide layouts)
    const brandDesignGuide = `
CORE BRAND DESIGN GUIDE & AESTHETIC SPECIFICATION (MANDATORY FOR ALL LAYOUTS):
- COLOR PALETTE & TONAL EXECUTION:
  • Primary Color: Teal #0e8f86 (used for primary brand elements, key highlights, active tags, and primary accents).
  • Dark Surfaces: Deep Teal #0e3b42 for dark surfaces, rich container backgrounds, or high-contrast card blocks.
  • Secondary Color: Indigo #6b63e6 for secondary tags, supporting category indicators, and demographic badges.
  • Limited Accents: Lime #a6cf56 for high-impact metric callouts and limited accent badges only.
  • Neutrals & Body Copy: Cool slate-tinted neutrals with all body text and descriptions rendered strictly at #0c1e24 rather than true black.
  • Elevation & Shadows: Shadows are cool-tinted and low-contrast, providing soft, premium depth without harsh dark edges.
  • Layout & Negative Space: Layout stays generous and breathable because ample whitespace is an intentional part of the premium feel.
  • Persona Imagery Framing: No border around persona images (clean, seamless, borderless portraits with no stroke, outline, or border ring around photos). For the 4-persona multi-card slide, round circular avatars are used; for individual spotlight slides, the persona image is NOT round—instead, use what framing works best for the layout (such as an elegant vertical rectangular or softly rounded-corner editorial portrait).
- TYPOGRAPHY SYSTEM (LEXEND THROUGHOUT):
  • Typeface: Lexend throughout all textual elements.
  • Headlines & Persona Titles: Lexend Bold with tight 1.05 leading and -0.02em tracking.
  • Body Text & Descriptions: Lexend Regular at 1.5 leading with body text in #0c1e24.
  • Eyebrow Labels & Category Badges: Lexend SemiBold in all-caps (UPPERCASE) with 0.08em tracking for teal (#0e8f86) eyebrow labels.
`;

    // Palette & visual styling directives - optimized for white background slide decks
    let paletteDesc = "Pure white presentation canvas (#FFFFFF) with cool slate-tinted neutral card containers (#F8FAFC), subtle 1px cool borders (#E2E8F0), body text at #0c1e24, primary teal #0e8f86 accents, deep teal #0e3b42 dark surfaces, indigo #6b63e6 secondary accents, and limited lime #a6cf56 highlights";
    if (style === "modern_dark") {
      paletteDesc = "Executive dark theme: deep teal (#0e3b42) canvas and surfaces, clean white text, teal #0e8f86 and indigo #6b63e6 accents, limited lime #a6cf56 callouts, with subtle cool-tinted low-contrast borders";
    } else if (style === "minimal_slate") {
      paletteDesc = "Refined minimal editorial theme: pure white canvas (#FFFFFF), high-contrast #0c1e24 typography in Lexend, subtle cool slate borders (#E2E8F0), teal #0e8f86 eyebrow labels, and indigo #6b63e6 accents";
    }

    let prompt = "";
    const referenceFiles: any[] = [];

    if (mode === "spotlight") {
      const pIdx = Math.max(0, Math.min(personaIndex, personas.length - 1));
      const targetPersona = personas[pIdx] || personas[0];
      const personaName = targetPersona.name;
      // The planner hid this headshot from the client: draw a placeholder, never an invented face.
      const photoHidden = Boolean(targetPersona.avatarHiddenFromShare);
      const noPhotoPortrait = "NO PHOTOGRAPH: in place of a portrait, a plain teal (#0e8f86) panel holding a simple white person-silhouette icon. Do NOT draw a face, a person, or any photograph.";
      const roleTag = targetPersona.sourceType === "User"
        ? "Target Specific Persona"
        : targetPersona.sourceType === "RFP"
        ? "Core RFP Target Audience"
        : "ScoutAI Reach Expansion Segment";
      // The plan's own words on how it reaches them. Older plans have none and keep the stock line.
      const reachLine = targetPersona.reach ? `  • How This Plan Reaches Them: "${targetPersona.reach}" (Lexend Regular in #0c1e24)` : "";

      // Check if avatar image is available
      const spotlightAvatar = await loadImageFromUrl(targetPersona.avatarUrl);
      if (spotlightAvatar) {
        try {
          const mime = spotlightAvatar.contentType;
          const ext = mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : "png";
          const file = await toFile(spotlightAvatar.bytes, `persona_${pIdx + 1}.${ext}`, { type: mime });
          referenceFiles.push(file);
          console.log(`[API /api/personas/generate-slide] Added avatar reference for spotlight persona: ${personaName}`);
        } catch (bufErr) {
          console.warn("[API /api/personas/generate-slide] Could not convert avatar to file:", bufErr);
        }
      }

      const layoutSection = ratioInfo.type === "vertical"
        ? `BODY CONTENT & COMPOSITION (Fills the ${aspectRatio} vertical canvas cleanly with generous vertical spacing):
The entire image consists purely of the vertically stacked spotlight body cards arranged from top to bottom:

TOP SECTION:
- Prominent Persona Portrait & Demographics:
  • ${photoHidden ? `Portrait Placeholder: ${noPhotoPortrait}` : `Photographic Studio Portrait: A large, high-definition photorealistic studio headshot portrait of ${personaName} (${targetPersona.age} year old ${targetPersona.gender}). Warm, approachable studio lighting. No border around the photo (completely borderless photo with no stroke, outline, or border ring).`}
  • Eyebrow Label: "${roleTag.toUpperCase()}" in teal #0e8f86 (Lexend SemiBold)
  • Persona Name: "${personaName}" (Lexend Bold)
  • Demographic Pill Badges: Age: ${targetPersona.age} (teal #0e8f86) | Gender: ${targetPersona.gender} (indigo #6b63e6) | HHI: ${targetPersona.income} (lime #a6cf56)
${geography ? `  • Primary Geography: ${geography}` : ""}

MIDDLE SECTION:
- Three Structured Insight Blocks:
  1. 📺 Connected TV & Viewing Patterns:
     • Eyebrow: "CONNECTED TV & STREAMING" in teal #0e8f86 (Lexend SemiBold)
     • Body: "${targetPersona.watch}" (Lexend Regular in #0c1e24)
  2. 🌐 Digital, Mobile & Web Affinity:
     • Eyebrow: "DIGITAL & MOBILE BEHAVIOR" in teal #0e8f86 (Lexend SemiBold)
     • Body: "${targetPersona.browse}" (Lexend Regular in #0c1e24)
  3. 🛍️ Purchase Drivers & Commerce Behavior:
     • Eyebrow: "COMMERCE & PURCHASE DRIVERS" in teal #0e8f86 (Lexend SemiBold)
     • Body: "${targetPersona.buy}" (Lexend Regular in #0c1e24)

BOTTOM SECTION:
- Executive Persona Narrative & Strategic Recommendation:
  • Narrative Text: "${targetPersona.narrative}" (Lexend Regular in #0c1e24)
${reachLine || `  • Strategic Activation Recommendation: "Deploy targeted CTV video creative and synchronized cross-device retargeting to engage ${personaName} during high-attention evening and weekend dayparts."`}`
        : ratioInfo.type === "square"
        ? `BODY CONTENT & COMPOSITION (Fills the 1:1 square canvas cleanly with balanced spacing):
The entire image consists purely of the balanced spotlight presentation cards:

LEFT SECTION:
- ${photoHidden ? "Portrait Placeholder" : "Photographic Studio Portrait"} & Demographics:
  • ${photoHidden ? noPhotoPortrait : `Photorealistic studio headshot portrait of ${personaName} (${targetPersona.age} year old ${targetPersona.gender}) with natural soft corners and NO border.`}
  • Eyebrow Label: "${roleTag.toUpperCase()}" (Lexend SemiBold in teal #0e8f86)
  • Persona Name: "${personaName}" (Lexend Bold)
  • Demographic Badges: Age: ${targetPersona.age} | Gender: ${targetPersona.gender} | HHI: ${targetPersona.income}
${geography ? `  • Primary Geography: ${geography}` : ""}

RIGHT SECTION:
- Executive Narrative & Behavioral Habits:
  • Narrative: "${targetPersona.narrative}"
  • 📺 Watch: ${targetPersona.watch}
  • 🌐 Browse: ${targetPersona.browse}
  • 🛍️ Buy: ${targetPersona.buy}
${reachLine ? `- Container at the bottom:\n${reachLine}` : "- Strategic Activation Recommendation container at the bottom."}`
        : `BODY CONTENT & COMPOSITION (Fills the ${aspectRatio} canvas cleanly with generous whitespace for a premium executive feel):
The entire image consists purely of the two-column slide body cards:

LEFT COLUMN (~38% of width):
- ${photoHidden ? `Portrait Placeholder (fills the top of the card): ${noPhotoPortrait}` : `Photographic Studio Portrait: A large, high-definition photorealistic studio headshot portrait of ${personaName} (${targetPersona.age} year old ${targetPersona.gender}). Warm, approachable, professional studio portrait lighting, facing camera. CRITICAL: For this spotlight layout, the persona image MUST NOT BE ROUND — instead, use what framing works best for the layout (e.g., an elegant vertical portrait or rectangular studio framing with natural soft corners that fills the top of the card). There must be NO border around the persona image (completely borderless, seamless photo placement with no stroke, outline, or border ring).`}
- Demographic Card directly beneath the portrait:
  • Eyebrow Label: "${roleTag.toUpperCase()}" (Lexend SemiBold in uppercase, 0.08em tracking, in teal #0e8f86)
  • Persona Name: "${personaName}" (Lexend Bold with tight 1.05 leading and -0.02em tracking, prominent title in card)
  • Demographic Pill Badges: Age: ${targetPersona.age} (teal #0e8f86) | Gender: ${targetPersona.gender} (indigo #6b63e6) | HHI: ${targetPersona.income} (lime #a6cf56 accent)
${geography ? `  • Primary Geography: ${geography}` : ""}

RIGHT COLUMN (~62% of width):
- Executive Persona Narrative Card:
  • Eyebrow Label: "AUDIENCE ARCHETYPE NARRATIVE" (Lexend SemiBold in uppercase, 0.08em tracking, in teal #0e8f86)
  • Narrative Text: "${targetPersona.narrative}" (Lexend Regular at 1.5 leading in #0c1e24)
${reachLine}
- Three Structured Insight Blocks:
  1. 📺 Connected TV & Viewing Patterns:
     • Eyebrow: "CONNECTED TV & STREAMING" in teal #0e8f86 (Lexend SemiBold, 0.08em tracking)
     • Body: "${targetPersona.watch}" (Lexend Regular at 1.5 leading in #0c1e24)
  2. 🌐 Digital, Mobile & Web Affinity:
     • Eyebrow: "DIGITAL & MOBILE BEHAVIOR" in teal #0e8f86 (Lexend SemiBold, 0.08em tracking)
     • Body: "${targetPersona.browse}" (Lexend Regular at 1.5 leading in #0c1e24)
  3. 🛍️ Purchase Drivers & Commerce Behavior:
     • Eyebrow: "COMMERCE & PURCHASE DRIVERS" in teal #0e8f86 (Lexend SemiBold, 0.08em tracking)
     • Body: "${targetPersona.buy}" (Lexend Regular at 1.5 leading in #0c1e24)
- Media Planning Activation Recommendation:
  • Container: Deep teal (#0e3b42) or cool slate surface with subtle cool-tinted shadow and 1px border.
  • Eyebrow: "STRATEGIC ACTIVATION RECOMMENDATION" in teal #0e8f86 with a small lime #a6cf56 accent tag.
  • Recommendation Text: "Deploy targeted CTV video creative and synchronized cross-device retargeting to engage ${personaName} during high-attention evening and weekend dayparts." (Lexend Regular in #0c1e24 or crisp white if on deep teal)`;

      prompt = `A modern, modular slide body graphic in ${aspectRatio} format (${targetSize}) showcasing an audience persona spotlight, designed to be placed directly onto a white background presentation slide.

CRITICAL PRESENTATION INTEGRATION DIRECTIVES (SLIDE DECK READY):
- ABSOLUTELY NO SLIDE HEADER: Do NOT include any main slide title, do NOT include any slide subtitle, subhead, category banner, or top header text.
- ABSOLUTELY NO LOGO: Do NOT include any company logo, brand mark, insignia, or watermarks anywhere.
- ABSOLUTELY NO FOOTER: Do NOT include any footer bar, disclaimer, confidentiality notice, page number, slide counter, or bottom footer text.
- CANVAS BACKGROUND: PURE SOLID CLEAN WHITE (#FFFFFF) across the entire canvas with no outer border, no framing drop shadow, and no vignette, so it blends seamlessly into a white slide presentation.

${brandDesignGuide}

${layoutSection}

DESIGN & EXECUTION DIRECTIVES:
- Follow all directives in the CORE BRAND DESIGN GUIDE above.
${photoHidden ? "- No photograph of any person anywhere on this slide: the portrait area is the silhouette placeholder described above." : "- Borderless persona imagery (NOT round): For this individual spotlight slide, the persona portrait photo MUST NOT BE ROUND; instead, use whatever framing works best for the layout (e.g. natural vertical rectangular/portrait studio framing) with absolutely NO border around it (borderless photo with no stroke, outline, or framing ring)."}
- Clean graphic card containers with subtle 1px border outlines (#E2E8F0) and rounded corners (12px) on a pure white (#FFFFFF) background.
- Generous whitespace throughout ensuring an uncluttered, high-end presentation feel.
- Razor-sharp, high-contrast, perfectly legible Lexend typography.
- STRICT REMINDER: ONLY produce the visual body cards. NO top slide title, NO subhead, NO logo, NO footer text.
${customNotes ? `ADDITIONAL USER DIRECTIVE: ${customNotes}` : ""}`;

    } else {
      // 4-in-1 Portfolio mode
      const candidatePersonas = personas.slice(0, 4);
      const cardCount = candidatePersonas.length;
      // A headshot the planner hid from the client becomes a placeholder, never an invented face.
      const cardPortrait = (p: any, placement: string) => p.avatarHiddenFromShare
        ? `• Portrait Placeholder (NO PHOTOGRAPH): ${placement}, a plain ROUND teal (#0e8f86) circle holding a simple white person-silhouette icon. Do NOT draw a face, a person, or any photograph on this card.`
        : `• Photographic Studio Portrait: A crisp ROUND (circular) headshot portrait ${placement} showing a realistic ${p.age} year old ${p.gender} with friendly confident expression and professional studio lighting. CRITICAL: The persona image must be ROUND (a perfect circle avatar cutout) and there must be NO border around the persona image (completely borderless circular photo with no stroke, outline, or border ring).`;

      // Collect avatar references if available
      for (let i = 0; i < candidatePersonas.length; i++) {
        const p = candidatePersonas[i];
        const avatar = await loadImageFromUrl(p.avatarUrl);
        if (avatar) {
          try {
            const mime = avatar.contentType;
            const ext = mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : "png";
            const file = await toFile(avatar.bytes, `persona_${i + 1}.${ext}`, { type: mime });
            referenceFiles.push(file);
          } catch (bufErr) {
            console.warn(`[API /api/personas/generate-slide] Could not convert avatar ${i + 1} to file:`, bufErr);
          }
        }
      }
      console.log(`[API /api/personas/generate-slide] Added ${referenceFiles.length} avatar reference(s) for portfolio slide.`);

      let layoutSection = "";
      if (ratioInfo.type === "vertical") {
        // Vertical format: 4 personas vertically stacked as 4 rows from top to bottom
        layoutSection = `LAYOUT DIRECTIVE: VERTICAL STACK FORMAT (${aspectRatio} ratio, ${targetSize}).
The entire image consists purely of exactly ${cardCount} distinct, equal horizontal persona cards vertically stacked one above the other in a single vertical column running from top to bottom across the canvas:
Each stacked card is a full-width horizontal card container featuring:
- On the left: A crisp ROUND (circular) borderless headshot portrait (or the silhouette placeholder where a card says so)
- In the center and right: Eyebrow tag, Persona Name, Demographics pill badges, 3 Key Media & Purchasing Behaviors (Watch / Browse / Buy), and summary highlight.

${candidatePersonas.map((p: any, idx: number) => `
STACKED ROW CARD ${idx + 1}:
${cardPortrait(p, "on the left side of the card")}
• Eyebrow Tag: "${p.sourceType === "User" ? "TARGET SPECIFIC PERSONA" : p.sourceType === "RFP" ? "CORE RFP TARGET" : "SCOUTAI GROWTH SEGMENT"}" in teal #0e8f86 (Lexend SemiBold in uppercase with 0.08em tracking).
• Persona Name: "${p.name}" (Lexend Bold with tight 1.05 leading and -0.02em tracking).
• Demographic Pills: "${p.gender} | Age ${p.age} | HHI ${p.income}" (Teal #0e8f86, secondary indigo #6b63e6, and subtle lime #a6cf56 accents).
• 3 Key Media & Purchasing Behaviors (Lexend Regular text at 1.5 leading in #0c1e24):
  - 📺 Watch: ${p.watch}
  - 🌐 Browse: ${p.browse}
  - 🛍️ Buy: ${p.buy}
• Summary Highlight: "${(p.narrative || "").slice(0, 100)}..." (Lexend Regular in #0c1e24)
`).join("\n")}`;
      } else if (ratioInfo.type === "square") {
        // Square format: 2x2 balanced grid
        layoutSection = `LAYOUT DIRECTIVE: ${cardCount === 4 ? "2x2 BALANCED GRID" : "BALANCED CARD"} FORMAT (1:1 ratio, ${targetSize}).
The entire image consists purely of exactly ${cardCount} distinct persona card${cardCount === 1 ? "" : "s"} ${cardCount === 4 ? "arranged in a clean, balanced 2x2 grid (2 columns by 2 rows) filling the square canvas with clean margins and equal quadrants" : "arranged in a clean, balanced layout filling the square canvas with clean margins and equal card sizes"}:
Each quadrant card features:
- A crisp ROUND (circular) borderless headshot portrait at the top (or the silhouette placeholder where a card says so)
- Eyebrow tag, Persona Name, Demographics pill badges, 3 Key Media & Purchasing Behaviors (Watch / Browse / Buy), and summary highlight.

${candidatePersonas.map((p: any, idx: number) => `
${cardCount === 4 ? `QUADRANT CARD ${idx + 1} (Quadrant ${idx === 0 ? "Top-Left" : idx === 1 ? "Top-Right" : idx === 2 ? "Bottom-Left" : "Bottom-Right"}):` : `CARD ${idx + 1}:`}
${cardPortrait(p, "at the top")}
• Eyebrow Tag: "${p.sourceType === "User" ? "TARGET SPECIFIC PERSONA" : p.sourceType === "RFP" ? "CORE RFP TARGET" : "SCOUTAI GROWTH SEGMENT"}" in teal #0e8f86 (Lexend SemiBold in uppercase with 0.08em tracking).
• Persona Name: "${p.name}" (Lexend Bold with tight 1.05 leading and -0.02em tracking).
• Demographic Pills: "${p.gender} | Age ${p.age} | HHI ${p.income}" (Teal #0e8f86, secondary indigo #6b63e6, and subtle lime #a6cf56 accents).
• 3 Key Media & Purchasing Behaviors (Lexend Regular text at 1.5 leading in #0c1e24):
  - 📺 Watch: ${p.watch}
  - 🌐 Browse: ${p.browse}
  - 🛍️ Buy: ${p.buy}
• Summary Highlight: "${(p.narrative || "").slice(0, 100)}..." (Lexend Regular in #0c1e24)
`).join("\n")}`;
      } else {
        // Horizontal format: 4 cards side-by-side
        layoutSection = `LAYOUT DIRECTIVE: HORIZONTAL ${cardCount}-COLUMN FORMAT (${aspectRatio} ratio, ${targetSize}).
The entire image consists purely of exactly ${cardCount} distinct, equal vertical persona card${cardCount === 1 ? "" : "s"} arranged horizontally side-by-side across the slide:

${candidatePersonas.map((p: any, idx: number) => `
CARD ${idx + 1}:
${cardPortrait(p, "at the top")}
• Eyebrow Tag: "${p.sourceType === "User" ? "TARGET SPECIFIC PERSONA" : p.sourceType === "RFP" ? "CORE RFP TARGET" : "SCOUTAI GROWTH SEGMENT"}" in teal #0e8f86 (Lexend SemiBold in uppercase with 0.08em tracking).
• Persona Name: "${p.name}" (Lexend Bold with tight 1.05 leading and -0.02em tracking).
• Demographic Pills: "${p.gender} | Age ${p.age} | HHI ${p.income}" (Teal #0e8f86, secondary indigo #6b63e6, and subtle lime #a6cf56 accents).
• 3 Key Media & Purchasing Behaviors (Lexend Regular text at 1.5 leading in #0c1e24):
  - 📺 Watch: ${p.watch}
  - 🌐 Browse: ${p.browse}
  - 🛍️ Buy: ${p.buy}
• Summary Highlight: "${(p.narrative || "").slice(0, 100)}..." (Lexend Regular in #0c1e24)
`).join("\n")}`;
      }

      prompt = `A modern, modular slide body graphic in ${aspectRatio} format (${targetSize}) showcasing ${cardCount} audience persona card${cardCount === 1 ? "" : "s"}, designed to be placed directly onto a white background presentation slide.

CRITICAL PRESENTATION INTEGRATION DIRECTIVES (SLIDE DECK READY):
- ABSOLUTELY NO SLIDE HEADER: Do NOT include any main slide title, do NOT include any slide subtitle, subhead, category banner, or top header text.
- ABSOLUTELY NO LOGO: Do NOT include any company logo, brand mark, insignia, or watermarks anywhere.
- ABSOLUTELY NO FOOTER: Do NOT include any footer bar, disclaimer, confidentiality notice, page number, slide counter, or bottom footer text.
- CANVAS BACKGROUND: PURE SOLID CLEAN WHITE (#FFFFFF) across the entire canvas with no outer border, no framing drop shadow, and no vignette, so it blends seamlessly into a white slide presentation.

${brandDesignGuide}

${layoutSection}

DESIGN & EXECUTION DIRECTIVES:
- Follow all directives in the CORE BRAND DESIGN GUIDE above.
- Round persona images with no border: Every persona portrait photo MUST BE ROUND (perfect circular avatars) with absolutely NO border around them (completely borderless circular photos with no outer stroke, ring, or outline). A card marked NO PHOTOGRAPH shows only its silhouette placeholder.
- Clean card containers with cool slate-tinted neutral backgrounds (#F8FAFC), subtle 1px cool borders (#E2E8F0), and cool-tinted low-contrast shadows on a pure white (#FFFFFF) canvas.
- Deep teal #0e3b42 used for prominent card accents or dark surfaces, primary teal #0e8f86 for active tags, indigo #6b63e6 for secondary badges, and lime #a6cf56 for limited high-impact accents.
- All body copy strictly in #0c1e24.
- Generous whitespace between cards and within containers ensuring an uncluttered, high-end executive look.
- Razor-sharp, high-contrast, perfectly legible Lexend typography throughout.
- STRICT REMINDER: ONLY produce the ${cardCount} persona card${cardCount === 1 ? "" : "s"}. NO top slide title, NO subhead, NO logo, NO footer text.
${customNotes ? `ADDITIONAL USER DIRECTIVE: ${customNotes}` : ""}`;
    }

    console.log(`[API /api/personas/generate-slide] Dispatching request to OpenAI model 'gpt-image-2.5-sunburst' (size: ${targetSize})...`);

    let resultImageBase64: string | null = null;
    let revisedPrompt: string | undefined = undefined;

    // Try edit endpoint if reference files exist
    if (referenceFiles.length > 0) {
      try {
        console.log(`[API /api/personas/generate-slide] Attempting openai.images.edit with ${referenceFiles.length} reference image(s) (size: ${targetSize})...`);
        const editResponse = await withTimeout(
          openai.images.edit({
            model: "gpt-image-2.5-sunburst",
            image: referenceFiles.length === 1 ? referenceFiles[0] : referenceFiles,
            prompt,
            size: targetSize,
            quality: "xhigh",
          } as any),
          180000,
          null
        );

        if (editResponse && editResponse.data && editResponse.data[0]?.b64_json) {
          resultImageBase64 = editResponse.data[0].b64_json;
          revisedPrompt = editResponse.data[0].revised_prompt;
          console.log("[API /api/personas/generate-slide] Successfully generated slide using openai.images.edit!");
        }
      } catch (editErr: any) {
        console.warn(`[API /api/personas/generate-slide] openai.images.edit failed (${editErr.message || editErr}). Gracefully falling back to openai.images.generate...`);
      }
    }

    // Fallback or default to images.generate
    if (!resultImageBase64) {
      console.log(`[API /api/personas/generate-slide] Calling openai.images.generate with gpt-image-2.5-sunburst (size: ${targetSize})...`);
      const genResponse = await withTimeout(
        openai.images.generate({
          model: "gpt-image-2.5-sunburst",
          prompt,
          size: targetSize,
          quality: "xhigh",
        } as any),
        180000,
        null
      );

      if (genResponse && genResponse.data && genResponse.data[0]?.b64_json) {
        resultImageBase64 = genResponse.data[0].b64_json;
        revisedPrompt = genResponse.data[0].revised_prompt;
        console.log("[API /api/personas/generate-slide] Successfully generated slide using openai.images.generate!");
      } else {
        throw new Error("gpt-image-2.5-sunburst did not return image data.");
      }
    }

    // Returned as a data URL: Cloud Run instances do not share disk, so slides
    // are never written to the container filesystem.
    const slideDataUrl = `data:image/png;base64,${resultImageBase64}`;
    res.json({
      success: true,
      imageUrl: slideDataUrl,
      dataUrl: slideDataUrl,
      model: "gpt-image-2.5-sunburst",
      mode,
      personaIndex,
      aspectRatio,
      dimensions: { width: ratioInfo.width, height: ratioInfo.height },
      revisedPrompt,
    });

  } catch (err: any) {
    console.error("[API /api/personas/generate-slide ERROR]:", err);
    res.status(500).json({
      error: "Failed to generate presentation slide.",
      details: err.message || String(err),
    });
  }
});

// API: Generate Presentation Slides for Channel Strategy using gpt-image-2.5-sunburst
app.post("/api/channels/generate-slide", async (req, res) => {
  // Prevent socket timeout on long-running image generation
  req.socket.setTimeout(0);
  logUsageOnFinish(req, res, "slide_generate", { detail: "channels", advertiserName: typeof req.body?.advertiserName === "string" ? req.body.advertiserName : undefined });

  try {
    const {
      mode = "overview", // "overview" (all active channels on 1 slide) | "spotlight" (1 channel deep dive)
      channelIndex = 0,
      channels = [],
      workingMediaBudget = 0,
      flightDays = null,
      appliedBudgetTier = "",
      advertiserName = "",
      campaignFocus = "",
      geography = "",
      style = "corporate_light", // "corporate_light" | "modern_dark" | "minimal_slate"
      aspectRatio = "16:9",
      customNotes = "",
      executiveInsight = "",
    } = req.body || {};

    if (!Array.isArray(channels) || channels.length === 0) {
      res.status(400).json({ error: "Active channels array is required to generate channel strategy presentation slide." });
      return;
    }

    let openai: OpenAI;
    try {
      openai = getOpenaiClient();
    } catch (clientErr: any) {
      res.status(500).json({ error: "OpenAI client configuration error.", details: clientErr.message || clientErr });
      return;
    }

    const ratioInfo = SLIDE_ASPECT_RATIO_CONFIG[aspectRatio] || SLIDE_ASPECT_RATIO_CONFIG["16:9"];
    const targetSize = ratioInfo.size;

    console.log(`[API /api/channels/generate-slide] Starting channel slide generation. Mode: '${mode}', Style: '${style}', Ratio: '${aspectRatio} (${ratioInfo.name} - ${targetSize})', Active channels count: ${channels.length}`);

    // EXACT BRAND DESIGN GUIDE (Mandatory across all slide layouts)
    const brandDesignGuide = `
CORE BRAND DESIGN GUIDE & AESTHETIC SPECIFICATION (MANDATORY FOR ALL LAYOUTS):
- COLOR PALETTE & TONAL EXECUTION:
  • Primary Color: Teal #0e8f86 (used for primary brand elements, key allocation metrics, active status tags, and primary accents).
  • Dark Surfaces: Deep Teal #0e3b42 for dark surfaces, rich container backgrounds, or high-contrast header metric blocks.
  • Secondary Color: Indigo #6b63e6 for secondary category tags, tactic badges, and supporting indicators.
  • Limited Accents: Lime #a6cf56 for high-impact metric callouts, budget highlights, and KPI badges only.
  • Neutrals & Body Copy: Cool slate-tinted neutrals with all body text and descriptions rendered strictly at #0c1e24 rather than true black.
  • Elevation & Shadows: Shadows are cool-tinted and low-contrast, providing soft, premium depth without harsh dark edges.
  • Layout & Negative Space: Layout stays generous and breathable because ample whitespace is an intentional part of the premium feel.
- TYPOGRAPHY SYSTEM (LEXEND THROUGHOUT):
  • Typeface: Lexend throughout all textual elements.
  • Headlines & Channel Titles: Lexend Bold with tight 1.05 leading and -0.02em tracking.
  • Body Text & Descriptions: Lexend Regular at 1.5 leading with body text in #0c1e24.
  • Eyebrow Labels & Category Badges: Lexend SemiBold in all-caps (UPPERCASE) with 0.08em tracking for teal (#0e8f86) eyebrow labels.
`;

    let prompt = "";

    if (mode === "spotlight") {
      const cIdx = Math.max(0, Math.min(channelIndex, channels.length - 1));
      const targetChannel = channels[cIdx] || channels[0];
      const channelName = targetChannel.channelName || `Media Channel ${cIdx + 1}`;
      const allocPct = targetChannel.allocationPercent != null ? Math.round(targetChannel.allocationPercent) : 0;
      const allocDollars = targetChannel.allocationDollars ? `$${Math.round(targetChannel.allocationDollars).toLocaleString()}` : "";
      const score = targetChannel.recommendationScore ? targetChannel.recommendationScore.toFixed(1) : "n/a";
      const confidence = targetChannel.confidence || "Not assessed";

      // Extract tactics & publishers
      const tactics = Array.isArray(targetChannel.targetingTactics) && targetChannel.targetingTactics.length > 0
        ? targetChannel.targetingTactics.slice(0, 3).map((t: any) => t.displayName || t.id).join(", ")
        : "Not specified in the plan";

      const publishers = Array.isArray(targetChannel.publishers) && targetChannel.publishers.length > 0
        ? targetChannel.publishers.slice(0, 4).map((p: any) => p.displayName || p.id).join(", ")
        : "Not specified in the plan";

      const enhancements = Array.isArray(targetChannel.creativeEnhancements) && targetChannel.creativeEnhancements.length > 0
        ? targetChannel.creativeEnhancements.slice(0, 3).map((e: any) => e.displayName || e.id).join(", ")
        : "Not specified in the plan";

      const measurement = Array.isArray(targetChannel.measurementCapabilities) && targetChannel.measurementCapabilities.length > 0
        ? targetChannel.measurementCapabilities.slice(0, 3).map((m: any) => m.displayName || m.id).join(", ")
        : "Not specified in the plan";

      let compositionSection = "";
      if (ratioInfo.type === "vertical") {
        compositionSection = `BODY CONTENT & COMPOSITION (Fills the ${aspectRatio} vertical canvas cleanly with generous vertical spacing):
The entire image consists purely of vertically stacked channel strategy cards arranged from top to bottom:

TOP SECTION:
- Prominent Channel Overview Card:
  • Eyebrow Label: "CHANNEL STRATEGY" in teal #0e8f86 (Lexend SemiBold uppercase)
  • Channel Name: "${channelName}" (Lexend Bold)
  • Strategic Role: "${targetChannel.role || "Not specified in the plan"}" (Lexend Regular, #0c1e24)
  • Primary Allocation Metric Callout (Deep teal #0e3b42 card with lime #a6cf56 accent):
    - Percentage: "${allocPct}% of Total Budget"
    - Dollars: "${allocDollars}"
  • Badges: Fit Score: "${score}/100" | Confidence: "${confidence}"

MIDDLE SECTION:
- Structured Execution Cards (stacked vertically):
  1. 🎯 Targeting: "${tactics}"
  2. 📺 Publishers: "${publishers}"
  3. 🎨 Creative & Inventory Controls: "${enhancements}"
  4. 📊 Measurement & Attribution: "${measurement}"

BOTTOM SECTION:
- Strategic Allocation Rationale: "${targetChannel.allocationRationale || "Not specified in the plan"}"`;
      } else if (ratioInfo.type === "square") {
        compositionSection = `BODY CONTENT & COMPOSITION (Fills the 1:1 square canvas cleanly with balanced spacing):
The entire image consists purely of the channel strategy presentation cards:

LEFT SECTION:
- Prominent Channel Overview Card:
  • Eyebrow Label: "CHANNEL STRATEGY" in teal #0e8f86
  • Channel Name: "${channelName}" (Lexend Bold)
  • Strategic Role: "${targetChannel.role || "Not specified in the plan"}"
  • Primary Allocation Metric: "${allocPct}% of Budget" (${allocDollars})
  • Badges: Fit Score: "${score}/100" | Confidence: "${confidence}"

RIGHT SECTION:
- 4 Execution Cards in a 2x2 grid:
  1. 🎯 Targeting: "${tactics}"
  2. 📺 Publishers: "${publishers}"
  3. 🎨 Creative: "${enhancements}"
  4. 📊 Measurement: "${measurement}"
- Strategic Allocation Rationale container along the bottom.`;
      } else {
        compositionSection = `BODY CONTENT & COMPOSITION (Fills the ${aspectRatio} canvas cleanly with generous whitespace for a premium executive feel):
The entire image consists purely of the two-column slide body cards:

LEFT COLUMN (~36% of width):
- Prominent Channel Overview Card:
  • Eyebrow Label: "CHANNEL STRATEGY" (Lexend SemiBold in uppercase, 0.08em tracking, in teal #0e8f86)
  • Channel Name: "${channelName}" (Lexend Bold with tight 1.05 leading and -0.02em tracking, prominent title in card)
  • Strategic Role: "${targetChannel.role || "Not specified in the plan"}" (Lexend Regular, #0c1e24)
  • Primary Allocation Metric Callout (Deep teal #0e3b42 background card with lime #a6cf56 accent):
    - Percentage: "${allocPct}% of Total Budget" (Large bold display)
    - Dollars: "${allocDollars}" (Prominent secondary figure)
  • Key Badges:
    - Fit Score: "${score}/100" (Indigo #6b63e6 pill)
    - Confidence: "${confidence}" (Lime #a6cf56 accent badge)
    - Flight Duration: "${flightDays ? `${flightDays} Days` : "Not set in the plan"}"
  • Strategic Alignment Callout: "${targetChannel.gapAddressed || "Not specified in the plan"}"

RIGHT COLUMN (~64% of width):
- Four Structured Execution Cards in a clean 2x2 grid:
  1. 🎯 Targeting Tactics & Audience Activation:
     • Eyebrow: "TARGETING & AUDIENCE ACTIVATION" in teal #0e8f86
     • Body: "${tactics}" (Lexend Regular at 1.5 leading in #0c1e24)
  2. 📺 Publisher Ecosystem & Inventory Quality:
     • Eyebrow: "PREMIUM PUBLISHER ECOSYSTEM" in teal #0e8f86
     • Body: "${publishers}" (Lexend Regular at 1.5 leading in #0c1e24)
  3. 🎨 Creative Enhancements & Delivery Controls:
     • Eyebrow: "CREATIVE & INVENTORY CONTROLS" in indigo #6b63e6
     • Body: "${enhancements}" (Lexend Regular at 1.5 leading in #0c1e24)
  4. 📊 Measurement & Attribution Alignment:
     • Eyebrow: "MEASUREMENT & ATTRIBUTION" in indigo #6b63e6
     • Body: "${measurement}" (Lexend Regular at 1.5 leading in #0c1e24)
- Bottom Strategic Rationale Container:
  • Container: Light cool slate container (#F8FAFC) with subtle 1px border (#E2E8F0)
  • Eyebrow: "STRATEGIC ALLOCATION RATIONALE" in teal #0e8f86
  • Text: "${targetChannel.allocationRationale || "Not specified in the plan"}" (Lexend Regular in #0c1e24)`;
      }

      prompt = `A modern, modular slide body graphic in ${aspectRatio} format (${targetSize}) showcasing a single media channel strategy spotlight deep dive, designed to be placed directly onto a white background presentation slide.

CRITICAL PRESENTATION INTEGRATION DIRECTIVES (SLIDE DECK READY):
- ABSOLUTELY NO SLIDE HEADER: Do NOT include any main slide title, do NOT include any slide subtitle, subhead, category banner, or top header text.
- ABSOLUTELY NO LOGO: Do NOT include any company logo, brand mark, insignia, or watermarks anywhere.
- ABSOLUTELY NO FOOTER: Do NOT include any footer bar, disclaimer, confidentiality notice, page number, slide counter, or bottom footer text.
- ABSOLUTELY NO "TACTICAL TEST" OR STATUS LABELS: Do NOT include any "Tactical Test", "Recommended Core", or test status tags anywhere.
- ABSOLUTELY NO "KEY BENCHMARK" OR CPM VALUES: Do NOT display any "Key Benchmark", "$CPM", CPM rates, or benchmark pricing numbers anywhere on the slide.
- CANVAS BACKGROUND: PURE SOLID CLEAN WHITE (#FFFFFF) across the entire canvas with no outer border, no framing drop shadow, and no vignette, so it blends seamlessly into a white slide presentation.
- NO UNSELECTED CANDIDATES: Only display this active, funded channel from the approved media plan.

${brandDesignGuide}

${compositionSection}

DESIGN & EXECUTION DIRECTIVES:
- Follow all directives in the CORE BRAND DESIGN GUIDE above.
- Clean graphic card containers with subtle 1px border outlines (#E2E8F0) and rounded corners (12px) on a pure white (#FFFFFF) background.
- Generous whitespace throughout ensuring an uncluttered, high-end presentation feel.
- Razor-sharp, high-contrast, perfectly legible Lexend typography.
- STRICT REMINDER: ONLY produce the visual body cards. NO top slide title, NO subhead, NO logo, NO footer text.
${customNotes ? `ADDITIONAL USER DIRECTIVE: ${customNotes}` : ""}`;

    } else {
      // mode === "overview" (All active funded channels on 1 slide)
      const activeChannels = Array.isArray(channels) ? channels : [];
      const numChannels = activeChannels.length;
      const totalBudgetFormatted = workingMediaBudget ? `$${Math.round(workingMediaBudget).toLocaleString()}` : "$0";

      // Determine adaptive layout geometry and content selectivity based on active channel count and aspect ratio orientation
      let layoutInstruction = "";
      let densityLevel: "spacious" | "moderate" | "compact" | "ultra_compact" = "spacious";
      let selectiveContentRule = "";

      if (ratioInfo.type === "vertical") {
        densityLevel = numChannels <= 4 ? "moderate" : numChannels <= 7 ? "compact" : "ultra_compact";
        layoutInstruction = `A single vertical column of ${numChannels} stacked horizontal channel allocation cards running top to bottom down the ${aspectRatio} vertical canvas, sized proportionally with clean spacing between cards.`;
        selectiveContentRule = `Streamlined vertical card metrics: Channel Name, Allocation (% and $), and Strategic Role (1 concise phrase) so all ${numChannels} channel rows fit cleanly down the vertical canvas.`;
      } else if (ratioInfo.type === "square") {
        densityLevel = numChannels <= 4 ? "spacious" : "compact";
        const rows = Math.ceil(Math.sqrt(numChannels));
        const cols = Math.ceil(numChannels / rows);
        layoutInstruction = `A balanced ${rows}×${cols} modular grid proportioned for the 1:1 square canvas, guaranteeing all ${numChannels} channels have equal visual weight and ample padding.`;
        selectiveContentRule = `Balanced square card metrics: Channel Name, Allocation (% and $), and Concise Strategic Objective.`;
      } else {
        // Horizontal / widescreen ratios
        if (numChannels <= 4) {
          densityLevel = "spacious";
          layoutInstruction = `A single horizontal row of ${numChannels} spacious, equal-width vertical cards arranged side-by-side across the ${aspectRatio} canvas with generous whitespace and margins.`;
          selectiveContentRule = `Full detail included: Channel Name, Allocation (% and $), Strategic Role, Recommendation Fit Score, Publishers, and Core Alignment.`;
        } else if (numChannels === 5) {
          densityLevel = "moderate";
          layoutInstruction = `A single horizontal row of 5 streamlined vertical cards arranged side-by-side with balanced margins across the ${aspectRatio} canvas.`;
          selectiveContentRule = `Streamlined content: Channel Name, Allocation (% and $), Strategic Role, and Top Publishers. Lengthy narrative text is excluded to maintain clean vertical breathing room.`;
        } else if (numChannels === 6) {
          densityLevel = "compact";
          layoutInstruction = `A balanced 2-row × 3-column modular grid (3 equal-sized cards in the top row, 3 equal-sized cards in the bottom row), guaranteeing all 6 channels have ample room, uniform dimensions, and equal visual weight across the ${aspectRatio} slide.`;
          selectiveContentRule = `Selective high-impact metrics: Channel Name, Allocation (% and $), and Concise Strategic Objective (1 phrase). Verbose publisher listings and long narrative paragraphs are selectively excluded to ensure large, crisp, legible typography and zero visual crowding.`;
        } else if (numChannels <= 8) {
          densityLevel = "compact";
          layoutInstruction = `A balanced 2-row modular grid (4 equal-sized cards in the top row, and ${numChannels - 4} equal-sized cards uniformly spaced in the bottom row), sizing all card containers proportionally within the ${aspectRatio} canvas.`;
          selectiveContentRule = `Selective executive metrics: Channel Name, Allocation (% and $), and Concise Strategic Role (single phrase). Secondary narrative is omitted to preserve comfortable spacing, clear card borders, and prominent numbers.`;
        } else {
          densityLevel = "ultra_compact";
          const rows = numChannels <= 12 ? 2 : 3;
          const cols = Math.ceil(numChannels / rows);
          layoutInstruction = `A structured executive allocation matrix organized into ${rows} balanced rows of ${cols} cards, uniformly proportioned so all ${numChannels} channels fit comfortably within the ${aspectRatio} canvas.`;
          selectiveContentRule = `Ultra-streamlined essential metrics: Channel Name, Allocation (% and $), and 1-line Core Role. Publisher lists and descriptions are excluded to ensure crystal-clear readability and comfortable spacing for all ${numChannels} channels.`;
        }
      }

      prompt = `A modern, modular slide body graphic in ${aspectRatio} format (${targetSize}) showcasing an executive media mix and channel allocation portfolio, designed to be placed directly onto a white background presentation slide.

CRITICAL PRESENTATION INTEGRATION DIRECTIVES (SLIDE DECK READY):
- ABSOLUTELY NO SLIDE HEADER: Do NOT include any main slide title, do NOT include any slide subtitle, subhead, category banner, or top header text.
- ABSOLUTELY NO LOGO: Do NOT include any company logo, brand mark, insignia, or watermarks anywhere.
- ABSOLUTELY NO FOOTER: Do NOT include any footer bar, disclaimer, confidentiality notice, page number, slide counter, or bottom footer text.
- ABSOLUTELY NO "TACTICAL TEST" OR STATUS TAGS: Do NOT include "Tactical Test", "Core Strategy", or status tags/eyebrows anywhere on the cards.
- ABSOLUTELY NO "KEY BENCHMARK" OR CPM VALUES: Do NOT display "Key Benchmark", "$CPM", CPM rates, or pricing benchmark numbers anywhere on the slide.
- CANVAS BACKGROUND: PURE SOLID CLEAN WHITE (#FFFFFF) across the entire canvas with no outer border, no framing drop shadow, and no vignette, so it blends seamlessly into a white slide presentation.
- NO UNSELECTED CANDIDATES: Absolutely DO NOT include any out-of-plan channels, rejected options, or "media types not in plan". Strictly feature ONLY the ${numChannels} funded active channels listed below.

${brandDesignGuide}

CRITICAL SLIDE PACKING & ADAPTIVE LAYOUT DIRECTIVE:
- ALL ${numChannels} CHANNELS MUST BE VISIBLE: Every one of the ${numChannels} funded active channels listed below MUST have its own designated card/tile. Do NOT skip, combine, or omit ANY channel.
- ADAPTIVE CARD GEOMETRY:
  ${layoutInstruction}
- CONTENT SELECTIVITY & BREATHING ROOM:
  To guarantee all ${numChannels} channels fit inside the ${aspectRatio} canvas (${targetSize}) without clipping, overflowing, or tiny unreadable text:
  ${selectiveContentRule}
  The cards must maintain comfortable margins, generous internal padding, crisp borders (#E2E8F0), and readable typography.

BODY CONTENT & COMPOSITION (Fills the ${aspectRatio} canvas cleanly with generous whitespace for a premium executive feel):
The entire image consists purely of the executive media allocation portfolio cards:

TOP SUMMARY STRIP:
- High-level allocation summary bar displaying:
  • Working Media Budget: "${totalBudgetFormatted}" (Bold Lexend display with lime #a6cf56 accent)
  • Flight Duration: "${flightDays ? `${flightDays} Days` : "Not set in the plan"}" (Lexend SemiBold)
  • Channels: "${numChannels} Channels" (Indigo #6b63e6 pill)
  (STRICT: Exclude Budget Tier completely from the slide export summary. Do NOT display any "Budget Tier" pill, label, or tier name. Only show Working Media Budget, Flight Duration, and Channels count.)
- Horizontal proportional color-segmented allocation bar visually representing the budget split across all ${numChannels} channels.

ACTIVE CHANNEL PORTFOLIO CARDS (${numChannels} cards arranged according to the adaptive grid layout above):
${activeChannels.map((c: any, idx: number) => {
  const pct = c.allocationPercent != null ? Math.round(c.allocationPercent) : 0;
  const dollars = c.allocationDollars ? `$${Math.round(c.allocationDollars).toLocaleString()}` : "";
  const score = c.recommendationScore ? c.recommendationScore.toFixed(1) : "9.0";
  const pubText = Array.isArray(c.publishers) && c.publishers.length > 0
    ? c.publishers.slice(0, 2).map((p: any) => p.displayName || p.id).join(", ")
    : "Not specified in the plan";

  if (densityLevel === "spacious") {
    return `
CARD ${idx + 1}: ${c.channelName}
• Channel Title: "${c.channelName}" (Lexend Bold)
• Allocation Callout: "${pct}%" / "${dollars}" (Large bold metric with lime #a6cf56 highlight)
• Strategic Role: "${c.role || "Not specified in the plan"}" (Lexend Regular in #0c1e24)
• Fit Score: "${score}/100" (Indigo #6b63e6 badge)
• Key Publishers / Environments: "${pubText}"
• Strategic Alignment: "${c.gapAddressed || "Not specified in the plan"}"
`;
  }

  if (densityLevel === "moderate") {
    return `
CARD ${idx + 1}: ${c.channelName}
• Channel Title: "${c.channelName}" (Lexend Bold)
• Allocation Callout: "${pct}%" / "${dollars}" (Large bold metric with lime #a6cf56 highlight)
• Strategic Role: "${c.role || "Not specified in the plan"}" (Lexend Regular, 1 concise sentence)
• Key Environment: "${pubText}"
(Selective Content Fit: Lengthy tactical narrative excluded to preserve vertical breathing space)`;
  }

  if (densityLevel === "compact") {
    return `
CARD ${idx + 1}: ${c.channelName}
• Channel Title: "${c.channelName}" (Lexend Bold)
• Allocation Callout: "${pct}%" / "${dollars}" (Prominent bold metric with lime #a6cf56 highlight)
• Strategic Objective: "${c.role || "Not specified in the plan"}" (Concise single phrase)
(Selective Content Fit: Publishers list and narrative excluded so all ${numChannels} cards fit cleanly into the 2-row grid with high legibility)`;
  }

  // ultra_compact
  return `
CARD ${idx + 1}: ${c.channelName}
• Channel Title: "${c.channelName}" (Lexend Bold)
• Allocation Callout: "${pct}%" / "${dollars}" (Prominent bold metric with lime #a6cf56 highlight)
• Primary Objective: "${c.role || "Not specified in the plan"}" (Brief 1-phrase summary)
(Selective Content Fit: Streamlined core metrics so all ${numChannels} channels fit effortlessly with generous spacing)`;
}).join("\n")}

DESIGN & EXECUTION DIRECTIVES:
- Follow all directives in the CORE BRAND DESIGN GUIDE above.
- Clean card containers with cool slate-tinted neutral backgrounds (#F8FAFC), subtle 1px cool borders (#E2E8F0), and soft shadows on a pure white (#FFFFFF) canvas.
- Deep teal #0e3b42 used for prominent summary surfaces, primary teal #0e8f86 for active channel highlights, indigo #6b63e6 for secondary badges, and lime #a6cf56 for budget percentages.
- All body copy strictly in #0c1e24.
- Generous whitespace between cards and within containers ensuring an uncluttered, high-end executive look.
- Razor-sharp, high-contrast, perfectly legible Lexend typography throughout.
- STRICT REMINDER: ONLY produce the visual allocation body cards. NO top slide title, NO subhead, NO logo, NO footer text.
${customNotes ? `ADDITIONAL USER DIRECTIVE: ${customNotes}` : ""}`;
    }

    console.log(`[API /api/channels/generate-slide] Dispatching request to OpenAI model 'gpt-image-2.5-sunburst' (size: ${targetSize})...`);

    const genResponse = await withTimeout(
      openai.images.generate({
        model: "gpt-image-2.5-sunburst",
        prompt,
        size: targetSize,
        quality: "xhigh",
      } as any),
      180000,
      null
    );

    if (!genResponse || !genResponse.data || !genResponse.data[0]?.b64_json) {
      throw new Error("gpt-image-2.5-sunburst did not return image data for channel slide.");
    }

    const resultImageBase64 = genResponse.data[0].b64_json;
    const revisedPrompt = genResponse.data[0].revised_prompt;
    console.log("[API /api/channels/generate-slide] Successfully generated channel slide using openai.images.generate!");

    // Returned as a data URL: Cloud Run instances do not share disk, so slides
    // are never written to the container filesystem.
    const slideDataUrl = `data:image/png;base64,${resultImageBase64}`;
    res.json({
      success: true,
      imageUrl: slideDataUrl,
      dataUrl: slideDataUrl,
      model: "gpt-image-2.5-sunburst",
      mode,
      channelIndex,
      aspectRatio,
      dimensions: { width: ratioInfo.width, height: ratioInfo.height },
      revisedPrompt,
    });

  } catch (err: any) {
    console.error("[API /api/channels/generate-slide ERROR]:", err);
    res.status(500).json({
      error: "Failed to generate channel strategy presentation slide.",
      details: err.message || String(err),
    });
  }
});

// API: Generate Presentation Slides for Recommended Segments using gpt-image-2.5-sunburst
app.post("/api/segments/generate-slide", async (req, res) => {
  // Prevent socket timeout on long-running image generation
  req.socket.setTimeout(0);
  logUsageOnFinish(req, res, "slide_generate", { detail: "segments", advertiserName: typeof req.body?.advertiserName === "string" ? req.body.advertiserName : undefined });

  try {
    const {
      segments = [],
      advertiserName = "",
      campaignFocus = "",
      geography = "",
      style = "corporate_light", // "corporate_light" | "modern_dark" | "minimal_slate"
      aspectRatio = "16:9",
      customNotes = "",
    } = req.body || {};

    if (!Array.isArray(segments) || segments.length === 0) {
      res.status(400).json({ error: "Segments array is required to generate presentation slide." });
      return;
    }

    let openai: OpenAI;
    try {
      openai = getOpenaiClient();
    } catch (clientErr: any) {
      res.status(500).json({ error: "OpenAI client configuration error.", details: clientErr.message || clientErr });
      return;
    }

    const ratioInfo = SLIDE_ASPECT_RATIO_CONFIG[aspectRatio] || SLIDE_ASPECT_RATIO_CONFIG["16:9"];
    const targetSize = ratioInfo.size;

    console.log(`[API /api/segments/generate-slide] Starting segment slide generation. Style: '${style}', Ratio: '${aspectRatio} (${ratioInfo.name} - ${targetSize})', Segments count: ${segments.length}`);

    // EXACT BRAND DESIGN GUIDE (Mandatory across all slide layouts)
    const brandDesignGuide = `
CORE BRAND DESIGN GUIDE & AESTHETIC SPECIFICATION (MANDATORY FOR ALL LAYOUTS):
- COLOR PALETTE & TONAL EXECUTION:
  • Primary Color: Teal #0e8f86 (used for primary brand elements, key highlights, active tags, and primary accents).
  • Dark Surfaces: Deep Teal #0e3b42 for dark surfaces, rich container backgrounds, or high-contrast card blocks.
  • Secondary Color: Indigo #6b63e6 for secondary tags, supporting category indicators, and demographic badges.
  • Limited Accents: Lime #a6cf56 for high-impact metric callouts, core targeting badges, and tier indicators.
  • Neutrals & Body Copy: Cool slate-tinted neutrals with all body text and descriptions rendered strictly at #0c1e24 rather than true black.
  • Elevation & Shadows: Shadows are cool-tinted and low-contrast, providing soft, premium depth without harsh dark edges.
  • Layout & Negative Space: Layout stays generous and breathable because ample whitespace is an intentional part of the premium feel.
- TYPOGRAPHY SYSTEM (LEXEND THROUGHOUT):
  • Typeface: Lexend throughout all textual elements.
  • Headlines & Dimension Titles: Lexend Bold with tight 1.05 leading and -0.02em tracking.
  • Body Text & Justifications: Lexend Regular at 1.4 leading with body text in #0c1e24.
  • Eyebrow Labels & Category Badges: Lexend SemiBold in all-caps (UPPERCASE) with 0.08em tracking for teal (#0e8f86) eyebrow labels.
`;

    // Palette & visual styling directives - optimized for white background slide decks
    let paletteDesc = "Pure white presentation canvas (#FFFFFF) with cool slate-tinted neutral card containers (#F8FAFC), subtle 1px cool borders (#E2E8F0), body text at #0c1e24, primary teal #0e8f86 accents, deep teal #0e3b42 dark surfaces, indigo #6b63e6 secondary accents, and limited lime #a6cf56 highlights";
    if (style === "modern_dark") {
      paletteDesc = "Executive dark theme: deep teal (#0e3b42) canvas and surfaces, clean white text, teal #0e8f86 and indigo #6b63e6 accents, limited lime #a6cf56 callouts, with subtle cool-tinted low-contrast borders";
    } else if (style === "minimal_slate") {
      paletteDesc = "Refined minimal editorial theme: pure white canvas (#FFFFFF), high-contrast #0c1e24 typography in Lexend, subtle cool slate borders (#E2E8F0), teal #0e8f86 eyebrow labels, and indigo #6b63e6 accents";
    }

    // Group segments by dimension
    const dimensionOrder = ["In-Market / Intent", "Behavioral", "Interest & Affinity", "Demographics"] as const;
    const groupedSegments: Record<string, any[]> = {};
    for (const d of dimensionOrder) {
      const match = segments.filter((s: any) => s.dimension === d);
      if (match.length > 0) {
        groupedSegments[d] = match;
      }
    }
    // Also include any segments with other dimensions if present
    const otherSegments = segments.filter((s: any) => !dimensionOrder.includes(s.dimension));
    if (otherSegments.length > 0) {
      groupedSegments["Strategic Target Segments"] = otherSegments;
    }

    const activeDimensions = Object.keys(groupedSegments);
    const numDimensions = activeDimensions.length || 1;

    let bentoLayoutInstruction = "";
    if (ratioInfo.type === "vertical") {
      bentoLayoutInstruction = `STRUCTURED VERTICAL BENTO BANDS OF AUDIENCE SEGMENTS (Stacked in ${numDimensions} horizontal rows/bands from top to bottom across the ${aspectRatio} vertical canvas):`;
    } else if (ratioInfo.type === "square") {
      bentoLayoutInstruction = `STRUCTURED 2x2 QUADRANT BENTO GRID OF AUDIENCE SEGMENTS (Arranged into 4 balanced quadrants for the 1:1 square canvas):`;
    } else {
      bentoLayoutInstruction = `STRUCTURED BENTO GRID OF AUDIENCE SEGMENTS (Arranged across ${numDimensions} balanced columns/containers side-by-side):`;
    }

    const prompt = `A modern, modular slide body graphic in ${aspectRatio} format (${targetSize}) showcasing target audience segment recommendations, designed to be placed directly onto a white background presentation slide.

CRITICAL PRESENTATION INTEGRATION DIRECTIVES (SLIDE DECK READY):
- ABSOLUTELY NO SLIDE HEADER: Do NOT include any main slide title, do NOT include any slide subtitle, subhead, category banner, or top header text.
- ABSOLUTELY NO LOGO: Do NOT include any company logo, brand mark, insignia, or watermarks anywhere.
- ABSOLUTELY NO FOOTER: Do NOT include any footer bar, disclaimer, confidentiality notice, page number, slide counter, or bottom footer text.
- CANVAS BACKGROUND: ${style === "modern_dark" ? "DEEP TEAL (#0e3b42)" : "PURE SOLID CLEAN WHITE (#FFFFFF)"} across the entire canvas with no outer border, no framing drop shadow, and no vignette, so it blends seamlessly into a presentation deck.

${brandDesignGuide}
VISUAL THEME: ${paletteDesc}

BODY CONTENT & COMPOSITION (Fills the ${aspectRatio} canvas cleanly with generous whitespace for a premium executive feel):
The entire image consists purely of the structured audience segment recommendation containers:

TOP SUMMARY STRIP:
- High-level audience segment summary bar displaying:
  • Scope: "${segments.length} Curated Audience Segments" (Bold Lexend display with teal #0e8f86 highlight)
  • Categories: "${activeDimensions.length} Targeting Dimensions" (Indigo #6b63e6 pill)
  • Core Focus: "${advertiserName ? `${advertiserName} Campaign` : "Digital Media Campaign"}" (Lexend SemiBold in #0c1e24)
  ${geography ? `• Target Geography: "${geography}"` : ""}

${bentoLayoutInstruction}
${activeDimensions.map((dim, colIdx) => {
  const dimSegs = groupedSegments[dim];
  const colorAccent = colIdx % 3 === 0 ? "teal #0e8f86" : colIdx % 3 === 1 ? "indigo #6b63e6" : "deep teal #0e3b42";
  return `
SECTION ${colIdx + 1}: ${dim.toUpperCase()} (${dimSegs.length} Segments)
- Container Header:
  • Dimension Label: "${dim.toUpperCase()}" (Lexend Bold with ${colorAccent} badge)
  • Subtitle: "${dimSegs.length} Active Segments"
- Segment Cards within this container:
${dimSegs.map((s: any, sIdx: number) => {
  const tier = s.tier || "Core";
  const tierColor = tier === "Core" ? "teal #0e8f86" : tier === "Expansion" ? "indigo #6b63e6" : "lime #a6cf56";
  const signal = s.dataSignal ? `Data Signal: ${s.dataSignal}` : "";
  const just = s.justification ? `Rationale: ${s.justification}` : "";
  return `  • Segment ${sIdx + 1}: "${s.name}"
    - Tier: "${tier.toUpperCase()}" (${tierColor} pill badge)
    ${signal ? `- Signal: "${s.dataSignal}"` : ""}
    ${just ? `- Activation Rationale: "${just}" (Lexend Regular in #0c1e24, 1 concise sentence)` : ""}
  `;
}).join("\n")}
`;
}).join("\n")}

DESIGN & EXECUTION DIRECTIVES:
- Follow all directives in the CORE BRAND DESIGN GUIDE above.
- Clean graphic card containers with subtle 1px cool borders (#E2E8F0) and softly rounded corners (12px).
- Crisp typography in Lexend with clear hierarchy between Segment Name (Bold), Tier/Data Signal badges, and concise rationale copy.
- Generous whitespace throughout ensuring an uncluttered, high-end presentation feel.
- STRICT REMINDER: ONLY produce the visual body cards. NO top slide title, NO subhead, NO logo, NO footer text.
${customNotes ? `ADDITIONAL USER DIRECTIVE: ${customNotes}` : ""}`;

    console.log(`[API /api/segments/generate-slide] Dispatching request to OpenAI model 'gpt-image-2.5-sunburst' (size: ${targetSize})...`);

    const genResponse = await withTimeout(
      openai.images.generate({
        model: "gpt-image-2.5-sunburst",
        prompt,
        size: targetSize,
        quality: "xhigh",
      } as any),
      180000,
      null
    );

    if (!genResponse || !genResponse.data || !genResponse.data[0]?.b64_json) {
      throw new Error("gpt-image-2.5-sunburst did not return image data for segments slide.");
    }

    const resultImageBase64 = genResponse.data[0].b64_json;
    const revisedPrompt = genResponse.data[0].revised_prompt;
    console.log("[API /api/segments/generate-slide] Successfully generated segments slide using openai.images.generate!");

    // Returned as a data URL: Cloud Run instances do not share disk, so slides
    // are never written to the container filesystem.
    const slideDataUrl = `data:image/png;base64,${resultImageBase64}`;
    res.json({
      success: true,
      imageUrl: slideDataUrl,
      dataUrl: slideDataUrl,
      model: "gpt-image-2.5-sunburst",
      aspectRatio,
      dimensions: { width: ratioInfo.width, height: ratioInfo.height },
      revisedPrompt,
    });
  } catch (err: any) {
    console.error("[API /api/segments/generate-slide ERROR]:", err);
    res.status(500).json({
      error: "Failed to generate segment recommendations presentation slide.",
      details: err.message || String(err),
    });
  }
});

// API: Summarize Publisher Insights with AI if text is too long for presentation slides
// The executive brief as a slide. The client sends the slide text it built from the brief (and
// the planner may have edited); it is rendered verbatim, then read back by Gemini and compared,
// since image models misspell and misnumber dense text. The image is returned inline rather
// than written to disk: files under assets/ exist only on the Cloud Run instance that wrote them.
const SLIDE_LAYOUTS = new Set<BriefSlideLayout>(["highlights", "strategy", "audience", "execution", "history"]);
const SLIDE_STYLES = new Set<BriefSlideStyle>(["corporate_light", "modern_dark", "minimal_slate"]);
const MAX_SLIDE_TEXT = 4000;

app.post("/api/executive-brief/generate-slide", async (req, res) => {
  req.socket.setTimeout(0);
  logUsageOnFinish(req, res, "slide_generate", { detail: "executive_brief" });
  try {
    const text = typeof req.body?.text === "string" ? req.body.text.trim().slice(0, MAX_SLIDE_TEXT) : "";
    if (!text) {
      res.status(400).json({ error: "The slide has no content." });
      return;
    }
    const layout: BriefSlideLayout = SLIDE_LAYOUTS.has(req.body?.layout) ? req.body.layout : "highlights";
    const style: BriefSlideStyle = SLIDE_STYLES.has(req.body?.style) ? req.body.style : "corporate_light";
    const aspectRatio = SLIDE_ASPECT_RATIO_CONFIG[req.body?.aspectRatio] ? String(req.body.aspectRatio) : "16:9";
    const ratioInfo = SLIDE_ASPECT_RATIO_CONFIG[aspectRatio];
    const customNotes = typeof req.body?.customNotes === "string" ? req.body.customNotes.trim().slice(0, 600) : "";
    const proofread = req.body?.proofread !== false;

    const prompt = buildSlideImagePrompt({ text, layout, style, aspectRatio, size: ratioInfo.size, customNotes });
    console.log(`[API /api/executive-brief/generate-slide] ${layout} slide, ${style}, ${aspectRatio} (${ratioInfo.size}), proofread ${proofread ? "on" : "off"}.`);
    const genResponse: any = await withTimeout(
      getOpenaiClient().images.generate({ model: "gpt-image-2.5-sunburst", prompt, size: ratioInfo.size, quality: "xhigh" } as any),
      180000,
      null,
    );
    const base64 = genResponse?.data?.[0]?.b64_json;
    if (!base64) throw new Error("gpt-image-2.5-sunburst did not return image data for the executive summary slide.");

    let check: ProofreadResult | null = null;
    if (proofread) {
      try {
        const { data } = await generateStructuredJsonWithFallback(
          getAiClient(),
          {
            systemInstruction: PROOFREAD_SYSTEM_INSTRUCTION,
            input: `SOURCE TEXT (what the slide was meant to show):\n${text}\n\nThe generated slide image follows. List the differences.`,
            images: [{ data: base64, mimeType: "image/png" }],
            schema: proofreadSchema,
          },
          PROOFREAD_ATTEMPTS,
        );
        check = normalizeProofread(data);
      } catch (err: any) {
        console.warn("[API /api/executive-brief/generate-slide] Proofread failed:", err?.message || err);
        check = { status: "unavailable", issues: [], error: err?.message || String(err) };
      }
      console.log(`[API /api/executive-brief/generate-slide] Proofread: ${check.status}${check.issues.length ? ` (${check.issues.length} issue(s))` : ""}.`);
    }

    res.json({
      success: true,
      dataUrl: `data:image/png;base64,${base64}`,
      model: "gpt-image-2.5-sunburst",
      aspectRatio,
      dimensions: { width: ratioInfo.width, height: ratioInfo.height },
      proofread: check,
    });
  } catch (err: any) {
    console.error("[API /api/executive-brief/generate-slide ERROR]:", err);
    res.status(500).json({ error: "Failed to generate the executive summary slide.", details: err?.message || String(err) });
  }
});

app.post("/api/summarize-publisher-insights", async (req, res) => {
  try {
    const { text, maxWords = 65, maxCharacters = 450 } = req.body || {};
    if (!text || typeof text !== "string" || text.trim().length === 0) {
      res.json({ summary: "", reduced: false });
      return;
    }

    const trimmed = normalizePlanText(text);
    const words = trimmed.split(/\s+/);

    // If it's already within limits, return immediately without calling AI
    if (trimmed.length <= maxCharacters && words.length <= maxWords) {
      res.json({ summary: trimmed, reduced: false });
      return;
    }

    console.log(`[AI SUMMARIZER] Summarizing publisher insights (${trimmed.length} chars, ${words.length} words) to max ${maxWords} words...`);

    const ai = getAiClient();
    // A planner who asked for bullets should still get bullets on the slide, just shorter ones.
    const isList = hasPlanTextList(trimmed);
    const shape = isList
      ? `4. Keep the same structure: the lead-in sentence (if any), then the same bullets in the same order, one per line starting with "- ". Keep each bullet's short label before its colon and shorten the text after it to one brief clause.
5. No markdown: no asterisks, bold, headers or quotes. Return ONLY the summarized text.`
      : `4. Do NOT use bullet points, headers, quotes, or markdown.
5. Return ONLY the single summarized paragraph.`;
    const prompt = `You are a media planning strategist.
Summarize the following CTV "Publisher Alignment" insight ${isList ? "text" : "paragraph"} into ${isList ? "concise, high-impact text" : "a single concise, high-impact paragraph"} designed for an executive presentation slide.

STRICT REQUIREMENTS:
1. Maximum ${maxWords} words total.
2. Under ${maxCharacters} characters total.
3. Preserve the core strategic rationale (the strategic combination of premium SVOD, ad-supported FAST, OS reach, and contextual network affinity) and campaign fit.
${shape}

Original text:
${trimmed}`;

    const response = await generateText(ai, {
      input: prompt,
      thinkingLevel: "low",
      timeoutMs: TIMEOUT_SUMMARIZE_INSIGHTS_MS,
    });

    const summaryText = normalizePlanText(response.text.trim().replace(/^["']|["']$/g, ""));

    if (summaryText && summaryText.length > 20) {
      console.log(`[AI SUMMARIZER] Successfully summarized to ${summaryText.split(/\s+/).length} words (${summaryText.length} chars).`);
      res.json({ summary: summaryText, reduced: true });
    } else {
      console.warn(`[AI SUMMARIZER] Model returned no usable summary (${summaryText.length} chars).`);
      res.status(502).json({ error: "The publisher insight could not be summarized.", details: "The model returned no usable summary." });
    }
  } catch (err: any) {
    console.error("[AI SUMMARIZER] Error summarizing publisher insights:", err);
    // No sentence-truncation fallback: a clipped paragraph reads as a finished summary.
    res.status(502).json({ error: "The publisher insight could not be summarized.", details: err?.message || String(err) });
  }
});

// API: Justification for CTV publishers a planner added by hand. Returns the text; the browser
// merges it into the plan and auto-save writes it, so this never races the planner's own save.
app.post("/api/publisher-rationale", async (req, res) => {
  try {
    const pool = (await (await getStorage()).getCurrentPublishers()).publishers;
    const request = sanitizePublisherRationaleRequest(req.body, pool);
    if (!request) {
      res.status(400).json({ error: "Publishers and the plan's audience are required." });
      return;
    }
    const data = await generateStructuredJson(getAiClient(), {
      systemInstruction: PUBLISHER_RATIONALE_SYSTEM_INSTRUCTION,
      input: buildPublisherRationaleInput(request),
      schema: publisherRationaleSchema,
      thinkingLevel: "low",
      timeoutMs: TIMEOUT_PUBLISHER_RATIONALE_MS,
    });
    const publishers = normalizePublisherRationale(data, request.publishers);
    console.log(`[PUBLISHER RATIONALE] Wrote ${publishers.length} of ${request.publishers.length}.`);
    res.json({ publishers });
  } catch (err: any) {
    console.error("[PUBLISHER RATIONALE] Failed:", err?.message || err);
    res.status(502).json({ error: "Could not write the publisher justifications.", details: err?.message || String(err) });
  }
});

// API: Justification for audience segments a planner added without one. Same contract as
// /api/publisher-rationale: returns the text, and the browser's auto-save writes it.
app.post("/api/segment-rationale", async (req, res) => {
  try {
    const request = sanitizeSegmentRationaleRequest(req.body);
    if (!request) {
      res.status(400).json({ error: "Segments and the plan's audience are required." });
      return;
    }
    const data = await generateStructuredJson(getAiClient(), {
      systemInstruction: SEGMENT_RATIONALE_SYSTEM_INSTRUCTION,
      input: buildSegmentRationaleInput(request),
      schema: segmentRationaleSchema,
      thinkingLevel: "low",
      timeoutMs: TIMEOUT_PUBLISHER_RATIONALE_MS,
    });
    const segments = normalizeSegmentRationale(data, request.segments);
    console.log(`[SEGMENT RATIONALE] Wrote ${segments.length} of ${request.segments.length}.`);
    res.json({ segments });
  } catch (err: any) {
    console.error("[SEGMENT RATIONALE] Failed:", err?.message || err);
    res.status(502).json({ error: "Could not write the segment justifications.", details: err?.message || String(err) });
  }
});

// API: Generate profile using search grounding with live real-time research feedback
app.post("/api/generate-profile", async (req, res) => {
  // Prevent Express or Node from timing out socket connections on this long-running streaming endpoint
  req.socket.setTimeout(0);
  const runStartedAt = Date.now();
  
  const {
    advertiserName,
    kpis,
    audienceDescription,
    url,
    geography,
    campaignFocus,
    additionalContext,
    targetPersonas,
    regenerateType,
    selectedPlanOptions,
    budgetStrategyMode,
    rfpAnalysis,
    workingMediaBudget,
    additionalBudget,
    campaignFlightDays,
    planningSettings,
    ctvPublishers,
    draft,
  } = req.body;
  const quickMode = req.body?.quickMode === true;
  // Prompts get the computed footprint and the planner's notes; the engine keeps `geography`,
  // which gates product eligibility and must stay a scope it knows.
  const promptGeography = geographyForPrompt(geography, draft?.geographyConfig);
  // The footprint resolved once, for the engine, the QA checks and the saved plan.
  const geoSnapshot = geoSnapshotFromBrief(draft?.geographyConfig);
  // The brief's media-type picker. Only ids from the live catalog survive buildCampaignFacts.
  const briefMediaTypeIds: string[] = Array.isArray(req.body?.requiredChannelIds)
    ? req.body.requiredChannelIds.filter((id: unknown): id is string => typeof id === "string" && id.length > 0).slice(0, 50)
    : [];
  const briefMediaTypesOnly = req.body?.requiredChannelsOnly === true && briefMediaTypeIds.length > 0;
  const pastCampaignIds: string[] = Array.isArray(req.body?.pastCampaignIds)
    ? req.body.pastCampaignIds.filter((id: unknown): id is string => typeof id === "string" && id.length > 0).slice(0, 10)
    : [];
  // Partner research the planner ticked in the brief. Only its approved facts are used.
  const pinnedFigureIds = normalizePins(req.body?.pinnedFigureIds);
  const researchDatasetIds: string[] = Array.isArray(req.body?.researchDatasetIds)
    ? [...new Set<string>(req.body.researchDatasetIds.filter((id: unknown): id is string => typeof id === "string" && id.length > 0))].slice(0, 20)
    : [];
  // "Retry channel plan": the research and synthesis of a run whose channel plan failed, sent back
  // so this run starts at the channel plan instead of redoing ~7 minutes of work that succeeded.
  const resume = parseRunCheckpoint(req.body?.resumeCheckpoint, RESEARCH_LABELS);
  // "Regenerate This Plan": the open plan, and the revision it was at when the run started.
  const replacePlan = typeof req.body?.replacePlan?.id === "string" && Number.isInteger(req.body.replacePlan.revision)
    ? { id: req.body.replacePlan.id as string, revision: req.body.replacePlan.revision as number }
    : null;

  // SSE Setup Headers
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");

  let lastEventTime = Date.now();
  // Every step the console shows, saved with the plan so it can be reviewed after the run.
  // A retry continues the failed run's log, so the saved plan shows the whole story.
  const generationLog: GenerationLogEntry[] = resume ? [...resume.log] : [];
  const sendEvent = (type: string, data: any) => {
    lastEventTime = Date.now();
    if ((type === "status" || type === "research_result") && generationLog.length < GENERATION_LOG_MAX_ENTRIES) {
      generationLog.push({
        at: new Date(lastEventTime).toISOString(),
        type,
        ...(data.message ? { message: String(data.message) } : {}),
        ...(data.label ? { label: String(data.label) } : {}),
        ...(Array.isArray(data.sources) ? { sources: data.sources.slice(0, GENERATION_LOG_MAX_SOURCES).map((src: any) => ({ title: String(src?.title ?? ""), uri: String(src?.uri ?? "") })) } : {}),
        ...(data.blurb ? { blurb: String(data.blurb) } : {}),
        ...(data.failed ? { failed: true } : {}),
      });
    }
    // Stamped here so the client log shows when each step ran, not when it was displayed.
    res.write(`data: ${JSON.stringify({ type, ...data, at: new Date(lastEventTime).toISOString() })}\n\n`);
    if ((res as any).flush) {
      (res as any).flush();
    }
  };

  // A long model call streams what it is weighing to the console, at most one line per ~12s,
  // so the planner sees progress instead of "Still working...". Call `done()` when the call ends.
  const thoughtsFor = (who: string) => {
    const progress = throttledProgress((line) => sendEvent("status", { message: `${who}: ${line}...` }));
    return { onThought: progress.report, done: progress.stop };
  };

  // One usage record per run, whichever way it ends (the stream is a 200 even when it fails).
  let generationLogged = false;
  const logGeneration = (ok: boolean, detail?: string, plan: { planId?: string; budget?: number; channels?: Record<string, number> } = {}) => {
    if (generationLogged) return;
    generationLogged = true;
    logUsage(req, "plan_generate", {
      ...plan,
      advertiserName: typeof advertiserName === "string" ? advertiserName : undefined,
      durationMs: Date.now() - runStartedAt,
      ok,
      detail: detail ?? (resume ? "channel_retry" : regenerateType ? `regenerate_${regenerateType}` : replacePlan ? "regenerate_plan" : quickMode ? "quick" : undefined),
    });
  };
  // A planner who closes the tab mid-run never sees an error; count it as a failed run.
  res.on("close", () => logGeneration(false, "abandoned"));

  // Heartbeat to prevent connection timeouts during longer generation phases (e.g. synthesis)
  const keepAlive = setInterval(() => {
    res.write(":\n\n");
  }, 4000);

  // Watchdog timer: monitor if streaming stalls for > 4 minutes (240,000 ms) with no event
  const watchdog = setInterval(() => {
    if (Date.now() - lastEventTime > 240000) {
      console.warn("[WATCHDOG] Generation pipeline stalled without output for over 4 minutes. Terminating stream.");
      res.write(`data: ${JSON.stringify({ type: "error", error: "The research generation pipeline stalled. Please try again or simplify parameters." })}\n\n`);
      logGeneration(false, "stalled");
      clearInterval(keepAlive);
      clearInterval(watchdog);
      res.end();
    }
  }, 15000);

  if (!process.env.GEMINI_API_KEY) {
    sendEvent("error", { error: "API key is not configured on the server. Please check your environment settings." });
    clearInterval(keepAlive);
    clearInterval(watchdog);
    res.end();
    return;
  }

  // Validate requirement: Advertiser URL is mandatory when a media plan is uploaded
  if (selectedPlanOptions && selectedPlanOptions.length > 0 && (!url || !url.trim())) {
    sendEvent("error", { error: "Advertiser URL is mandatory when a media plan is uploaded so ScoutAI can ground the advertiser context." });
    clearInterval(keepAlive);
    clearInterval(watchdog);
    res.end();
    return;
  }

  if (req.body?.resumeCheckpoint && !resume) {
    sendEvent("error", { error: "This run's saved research could not be reused. Generate the plan again." });
    logGeneration(false, "channel_retry_invalid");
    clearInterval(keepAlive);
    clearInterval(watchdog);
    res.end();
    return;
  }

  try {
    // Sanitize and trim prompt inputs for search grounding to strictly prevent token limit (1,048,576 tokens) errors
    const cleanAdvertiserName = (advertiserName || "").slice(0, 300);
    const cleanKpis = Array.isArray(kpis) ? kpis.map(k => String(k).slice(0, 300)).filter(k => k.trim().length > 0) : [];
    const cleanAudienceDesc = (audienceDescription || "").slice(0, 1500);
    const cleanUrl = (url || "").slice(0, 500);
    const cleanAdditionalContext = (additionalContext || "").slice(0, 500);
    const cleanTargetPersonas: string[] = Array.isArray(targetPersonas)
      ? targetPersonas.map((p: any) => String(p || "").trim().slice(0, 150)).filter((p: string) => p.length > 0).slice(0, 4)
      : [];

    const audienceSnippet = cleanAudienceDesc ? `"${cleanAudienceDesc.slice(0, 50)}${cleanAudienceDesc.length > 50 ? '...' : ''}"` : "Target Audience";
    sendEvent("status", { message: resume
      ? `Retrying the channel plan for ${audienceSnippet}, reusing this run's website crawl, research and synthesis...`
      : `Initializing campaign parameters for ${audienceSnippet} in ${geography || 'United States'}...` });

    // Everything that failed or was not found, carried on the delivered profile. A retry keeps
    // what its research and synthesis raised.
    const generationAlerts: GenerationAlert[] = resume ? [...resume.alerts] : [];

    let crawl: CrawlResult | null = null;
    if (url && !resume) {
      sendEvent("status", { message: `Crawling website ${url} to extract brand positioning, offering details, and market context...` });
      crawl = await crawlSite(url);
      if (crawl.ok) {
        sendEvent("status", { message: `Crawl complete: extracted ${crawl.text.length} characters of brand text from ${crawl.url}.` });
      } else {
        console.warn(`[CRAWL] ${url} failed: ${crawl.errors.join("; ")}`);
        pushAlert(generationAlerts, { section: "research", severity: "failed", message: `The website crawl of ${url} failed (${crawl.errors.join("; ")}), so the advertiser was researched through web search only.` });
        sendEvent("status", { message: `Website crawl failed (${crawl.errors.join("; ")}). Continuing with web search research.` });
      }
    }
    const crawledPageText = crawl?.ok ? crawl.text : "";

    // Brief of Record: one settled answer to "who is this plan for?", written before research so
    // the dossiers, synthesis, channel reasoning and QA all work from the same definition rather
    // than each inferring its own. When the crawl got nothing usable, a grounded search stands in.
    let briefOfRecord: BriefOfRecord | null = null;
    // A planner who edited the Brief of Record (through ScoutAI) and regenerates wants the plan
    // rebuilt from their brief, not a fresh one written from the form inputs.
    const pinnedBrief = req.body?.pinnedBriefOfRecord
      ? normalizeBriefOfRecord(req.body.pinnedBriefOfRecord, ["brief + website", "brief + web search", "brief only"].includes(req.body.pinnedBriefOfRecord?.basis) ? req.body.pinnedBriefOfRecord.basis : "brief only")
      : null;
    if (resume) {
      briefOfRecord = resume.briefOfRecord;
    } else if (pinnedBrief) {
      briefOfRecord = pinnedBrief;
      sendEvent("status", { message: `Using the planner's edited brief of record: ${pinnedBrief.primaryAudience}` });
    } else try {
      sendEvent("status", { message: "Defining the brief of record: advertiser offering, audience in scope and campaign objective..." });
      const briefAi = getAiClient();
      let searchSummary = "";
      if (!crawledPageText && (cleanAdvertiserName || cleanUrl)) {
        searchSummary = await generateGroundedText(briefAi, {
          input: buildAdvertiserSearchPrompt(cleanAdvertiserName, cleanUrl),
          thinkingLevel: "low",
          timeoutMs: TIMEOUT_BRIEF_OF_RECORD_MS,
        }).then((result) => result.text.trim()).catch((err: any) => {
          console.warn(`[BRIEF OF RECORD] Advertiser search failed: ${err?.message || err}`);
          return "";
        });
      }
      const raw = await generateStructuredJson(briefAi, {
        systemInstruction: BRIEF_OF_RECORD_SYSTEM_INSTRUCTION,
        input: buildBriefOfRecordInput({
          advertiserName: cleanAdvertiserName,
          url: cleanUrl,
          audienceDescription: cleanAudienceDesc,
          targetPersonas: cleanTargetPersonas,
          kpis: cleanKpis,
          campaignFocus: campaignFocus || "",
          geography: promptGeography,
          additionalContext: cleanAdditionalContext,
          crawlText: crawledPageText.slice(0, 6000),
          searchSummary,
        }),
        schema: briefOfRecordSchema,
        thinkingLevel: "medium",
        timeoutMs: TIMEOUT_BRIEF_OF_RECORD_MS,
      });
      briefOfRecord = normalizeBriefOfRecord(raw, crawledPageText ? "brief + website" : searchSummary ? "brief + web search" : "brief only");
      if (!briefOfRecord) throw new Error("the model returned no audience definition");
      sendEvent("status", { message: `Brief of record: ${briefOfRecord.primaryAudience} Core segments: ${briefOfRecord.coreSegments?.join("; ") || "as described"}. Also in scope: ${briefOfRecord.includedSegments.length} group(s) in total.` });
    } catch (err: any) {
      console.warn(`[BRIEF OF RECORD] Failed: ${err?.message || err}`);
      pushAlert(generationAlerts, { section: "research", severity: "flagged", message: `The brief of record could not be written (${err?.message || err}), so each research step inferred the audience from the brief on its own.` });
    }
    const briefBlock = formatBriefOfRecord(briefOfRecord);
    // The one-line audience the chart estimate calls see. A bare URL told the skew model nothing
    // about who the charts describe.
    const audienceLine = briefOfRecord
      ? `${briefOfRecord.primaryAudience}${briefOfRecord.coreSegments?.length ? ` (core segments: ${briefOfRecord.coreSegments.join("; ")})` : ""}`
      : cleanAudienceDesc || cleanUrl;

    if (selectedPlanOptions && selectedPlanOptions.length > 0) {
      const planCount = selectedPlanOptions.length;
      const totalSpend = selectedPlanOptions.reduce((sum: number, opt: any) => sum + (Number(opt.budget) || 0), 0);
      sendEvent("status", { message: `Loaded RFP Media Plan context: ${planCount} scenario(s) totaling $${totalSpend.toLocaleString()} across selected line items.` });
    }

    const cleanCrawledText = (crawledPageText || "").slice(0, 1000);

    // Prepare systemic constraints and guidance based on req context
    let contextGuidance = "";
    if (regenerateType === "stricter_sourcing") {
      contextGuidance = "\nCRITICAL REGENERATE COMMAND: Prioritize absolute Tier 1 & Tier 2 sources. Refuse any Tier 4 context. If precise data does not exist, explicitly label planning assumptions as modeled proxy.";
    } else if (regenerateType === "more_strategic") {
      contextGuidance = "\nCRITICAL REGENERATE COMMAND: Provide deeper strategic CTV-first recommendations and highly actionable target definitions that can be translated directly into programmatic platforms (DSPs) or CTV direct buys.";
    }

    const currentYear = new Date().getFullYear();

    // Strategy 1: The Parallel Research Dossier
    // Construct 4 specialized parallel sub-queries to query separate search instances,
    // thereby bypassing the single-query 4-source limitation and gathering a massive pool of 12-25+ real sources.

    // 1. Demographics Sub-Call Prompt
    const promptDemographics = `Research and compile specific demographics for this target audience.
Advertiser Name: ${cleanAdvertiserName || "Not specified"}
Target Campaign KPIs (Goals): ${cleanKpis.length > 0 ? cleanKpis.join("; ") : "Not specified"}
Target Audience Description: ${cleanAudienceDesc || "Inferred from Brand Website"}
Geography/Market: ${promptGeography}
Campaign Focus/Goal: ${campaignFocus}
Brand Website (if any): ${cleanUrl || "None provided"}
${cleanUrl ? `Direct website crawled snippet: "${cleanCrawledText}"` : ""}
Additional Context: ${cleanAdditionalContext || "None provided"}
${briefBlock ? `\n${briefBlock}\nResearch the audience defined above, across every in-scope group.\n` : ""}
TASK:
Search the web for real, reputable statistics regarding:
1. Age distribution ranges (specifically looking for percentage splits across 18-24, 25-34, 35-44, 45-54, 55+ or similar cohorts).
2. Gender split percentages (Male, Female, Non-Binary/Other).
3. Household Income distribution splits (e.g., <$50k, $50k-$75k, $75k-$100k, $100k-$150k, $150k+).
4. Geographic/regional or DMA concentrations (e.g. urban, suburban skews).
5. Racial/ethnic composition of this audience or the category's buyers, where a source reports it (e.g. share of Hispanic, Black, Asian and White adults, or an over/under-index against the population). Report it only as found; if no source covers it, say so.

INSTRUCTIONS:
- Search for and cite real stats from high-authority sources (e.g., Census Bureau, Pew Research, GWI, MRI-Simmons, eMarketer, Statista, trade associations).
- Write a highly detailed, fact-packed, quantitative demographic report detailing exact percentages with explicit source names and links if found.`;

    // 2. Browser & Domain Affinity Sub-Call Prompt
    const promptWebAffinity = `Research and compile digital touchpoints, web traffic, and domain affinities for this target audience.
Target Audience Description: ${cleanAudienceDesc || "Inferred from Brand Website"}
Geography/Market: ${promptGeography}
Campaign Focus/Goal: ${campaignFocus}
Brand Website (if any): ${cleanUrl || "None provided"}
${cleanUrl ? `Direct website crawled snippet: "${cleanCrawledText}"` : ""}
Additional Context: ${cleanAdditionalContext || "None provided"}
${briefBlock ? `\n${briefBlock}\nResearch the audience defined above, across every in-scope group.\n` : ""}
TASK:
Search the web for real, reputable statistics regarding:
1. Top websites, apps, and digital platforms visited or preferred by this specific audience segment.
2. Direct traffic patterns, engagement times, or indexed affinities for categories of sites this audience uses (e.g., the category's retailers and brands, specialist publishers and communities, news, lifestyle).
3. Find 5 to 8 real root domains (e.g. the category's leading retailers, specialist publishers, communities and forums) that have high affinity from this audience, along with estimated Affinity Index metrics (where 100% represents average internet user likelihood).

INSTRUCTIONS:
- Search using tools like Similarweb, Semrush, Comscore, Exploding Topics, or trade studies.
- Write a detailed, bulleted, quantitative web affinity report featuring actual domain names, specific Affinity Index scores (e.g., 125%, 160%, 210%), and high-authority source citations.`;

    // 3. CTV & Devices Sub-Call Prompt
    const promptDevices = `Research and compile Connected TV (CTV) viewing, video streaming, and hardware device usage patterns for this target audience.
Target Audience Description: ${cleanAudienceDesc || "Inferred from Brand Website"}
Geography/Market: ${promptGeography}
Campaign Focus/Goal: ${campaignFocus}
Brand Website (if any): ${cleanUrl || "None provided"}
${cleanUrl ? `Direct website crawled snippet: "${cleanCrawledText}"` : ""}
Additional Context: ${cleanAdditionalContext || "None provided"}
${briefBlock ? `\n${briefBlock}\nResearch the audience defined above, across every in-scope group.\n` : ""}
TASK:
Search the web for real, reputable statistics regarding:
1. Connected TV (CTV) vs. other video device viewing habits (Smart TVs, Streaming devices like Roku, FireTV, AppleTV).
2. Streaming platform preferences (e.g., ad-supported Netflix, Hulu, YouTube, Pluto TV, Tubi, Disney+) and share of viewing time.
3. Hardware device share distribution (CTV/Smart TV, Mobile/Smartphones, Desktop/PC, Gaming Consoles, Tablets) for this audience.

INSTRUCTIONS:
- Search for data from high-authority sources like Wurl, eMarketer, Insider Intelligence, Nielsen, IAB, Comscore, or major trade press.
- Write a detailed, bulleted, quantitative device usage report including exact platform splits and CTV activation insights.`;

    // 4. Temporal & Purchase Patterns Sub-Call Prompt. It used to ask for "browser gaming weekday
    // peaks" and name CrazyGames as a source - left over from a gaming brief - so every plan's
    // timing research came back with gaming-session data, and the writers timed pet-food search
    // and display from it. It now asks for the advertiser's category and labels general data.
    const promptTemporalPurchase = `Research and compile when this target audience researches, shops and buys in the advertiser's category, when it watches streaming TV, and its purchase triggers.
Target Audience Description: ${cleanAudienceDesc || "Inferred from Brand Website"}
Geography/Market: ${promptGeography}
Campaign Focus/Goal: ${campaignFocus}
Brand Website (if any): ${cleanUrl || "None provided"}
${cleanUrl ? `Direct website crawled snippet: "${cleanCrawledText}"` : ""}
Additional Context: ${cleanAdditionalContext || "None provided"}
${briefBlock ? `\n${briefBlock}\nResearch the audience defined above, across every in-scope group.\n` : ""}
TASK:
Search the web for real, reputable statistics regarding:
1. Category timing: when this audience researches and buys in the advertiser's product categories - day of week, time of day, seasonality, replenishment or purchase cycles, and online versus in-store timing.
2. Streaming and CTV viewing timing for this audience: weekday versus weekend, and prime-time, daytime and late-night dayparts.
3. Buying habits in the category: where they buy (the brand's own site, retailers, marketplaces, stores), subscription and repeat-purchase behaviour, and brand or retailer preferences.
4. Primary purchase triggers and motivations in the category (e.g. health needs, price and deals, ingredients or quality, recommendations).

INSTRUCTIONS:
- Prefer studies about this category and this audience: category trade associations, retailer and earnings reports, Numerator, NielsenIQ, Circana, Nielsen, Comscore, eMarketer, Statista and category trade press.
- For every figure, state the population and the category or activity it measures.
- Where only general data exists (all e-commerce, all U.S. adults, all TV viewing, another product category), label it "GENERAL - not specific to this category" and do not present it as this audience's behaviour. Leave out data about unrelated activities (such as gaming) unless the brief of record defines the audience by them.
- Write a detailed, bulleted, quantitative report on category timing, viewing timing and buying habits, with specific timings, peak periods and purchase motivations.`;

    const ai = getAiClient();

    // What synthesis sees in place of a failed dossier. It is an instruction, not content: the
    // topic stays empty in the plan and the plan carries an alert saying so.
    const researchUnavailable = (label: string) =>
      `[RESEARCH UNAVAILABLE: the ${label} research did not complete. Provide no figures, chart values or claims for this topic; leave its charts empty.]`;

    // Helper to run research sub-calls in parallel with search grounding enabled
    const runResearchCall = async (prompt: string, label: string): Promise<{ label: string; text: string; sources: any[]; failed?: boolean; reason?: string; usedBackup?: boolean }> => {
      try {
        console.log(`Starting parallel research query for: ${label}...`);
        const startedAt = Date.now();
        const { value: research, winner } = await hedge(
          (attempt, signal, timeoutMs) => generateGroundedText(ai, {
            systemInstruction: `You are an expert audience research analyst. Provide a highly detailed, fact-packed research brief. Always find and cite real stats, percentages, and sources. ${RESEARCH_SOURCE_GUIDANCE}`,
            input: prompt,
            thinkingLevel: attempt === "primary" ? RESEARCH_THINKING_LEVEL : RESEARCH_BACKUP_THINKING_LEVEL,
            timeoutMs,
            signal,
          }),
          { backupAfterMs: RESEARCH_BACKUP_AFTER_MS, totalMs: TIMEOUT_PARALLEL_RESEARCH_MS, backupOnFailure: (err) => !isQuotaError(err) },
          (why) => {
            console.log(`[RESEARCH] ${label}: ${why === "slow" ? `no answer after ${RESEARCH_BACKUP_AFTER_MS / 1000}s` : "first request failed"}; starting a ${RESEARCH_BACKUP_THINKING_LEVEL}-thinking backup.`);
            sendEvent("status", { message: `${label} research is ${why === "slow" ? "running slow" : "having trouble"}; starting a faster backup search alongside it...` });
          },
        );

        const text = research.text || `[Failed to retrieve detailed ${label} research text]`;
        const sources = research.sources;

        console.log(`Completed parallel research query for: ${label} via the ${winner} request on ${research.model} in ${Math.round((Date.now() - startedAt) / 1000)}s. Found ${sources.length} sources.`);
        if (research.model !== GEMINI_FLASH_MODEL) {
          pushAlert(generationAlerts, { section: "research", severity: "flagged", message: `The ${label} research ran on ${research.model} because today's Gemini 3 search-grounding quota is used up. It is usually less thorough; check that topic's figures before presenting.` });
        }
        if (winner === "backup") {
          pushAlert(generationAlerts, { section: "research", severity: "flagged", message: `The ${label} research was slow, so it came from the faster backup search (${RESEARCH_BACKUP_THINKING_LEVEL} thinking), which usually finds fewer sources. Check that topic's figures before presenting.` });
        }
        return { label, text, sources, usedBackup: winner === "backup" };
      } catch (err: any) {
        console.error(`Research sub-call for ${label} failed:`, err);
        return { label, text: researchUnavailable(label), sources: [] as any[], failed: true, reason: err?.message || String(err) };
      }
    };

    // Helper to execute research task and stream live feedback instantly
    const handleResearchStep = async (prompt: string, label: string, statusMsg: string) => {
      sendEvent("status", { message: statusMsg });
      
      const researchPromise = runResearchCall(prompt, label);
      const timedOut = {
        label,
        text: researchUnavailable(label),
        sources: [] as any[],
        failed: true,
        reason: `timed out after ${TIMEOUT_PARALLEL_RESEARCH_MS / 1000}s`,
      };

      const result = await withTimeout(researchPromise, TIMEOUT_PARALLEL_RESEARCH_MS, timedOut);

      sendEvent("research_result", {
        label,
        sources: result.sources,
        failed: Boolean(result.failed),
        blurb: result.failed ? `Research failed (${result.reason}).` : extractFindingBlurb(result.text, label),
      });
      return result;
    };

    const targetDescLabel = cleanAudienceDesc ? `"${cleanAudienceDesc.slice(0, 40)}..."` : (cleanUrl ? `brand users at ${cleanUrl}` : "target audience");
    const targetFocusLabel = campaignFocus ? `for ${campaignFocus}` : "";

    // Execute research queries in parallel to stream progress instantly
    const [demoResult, webResult, deviceResult, temporalResult] = resume ? resume.research : await Promise.all([
      handleResearchStep(promptDemographics, "Demographics", `Querying Census, Pew & GWI data for ${targetDescLabel} demographic cohorts in ${geography}...`),
      handleResearchStep(promptWebAffinity, "Digital Touchpoints", `Scanning Comscore, Similarweb & Semrush for domain traffic affinities ${targetFocusLabel}...`),
      handleResearchStep(promptDevices, "CTV & Devices", `Analyzing eMarketer, Nielsen & Wurl streaming shares across Smart TVs & streaming hardware...`),
      handleResearchStep(promptTemporalPurchase, "Temporal & Purchase", `Tracking daypart peaks, streaming hours & purchasing triggers in ${geography}...`)
    ]);

    const researchResults = [demoResult, webResult, deviceResult, temporalResult];
    const failedDossiers = researchResults.filter((result) => result.failed).map((result) => result.label);
    if (failedDossiers.length === researchResults.length) {
      throw new Error(`All four research dossiers failed (${researchResults.map((r) => `${r.label}: ${r.reason}`).join("; ")}), so there is nothing to ground a profile in.`);
    }
    for (const result of researchResults) {
      if (result.failed) console.warn(`[RESEARCH] ${result.label} dossier failed: ${result.reason}`);
    }

    let deduplicatedSources: Array<{ title: string; uri: string }>;
    if (resume) {
      deduplicatedSources = resume.groundingSources;
    } else {
      // Aggregate and deduplicate the search grounding links collected from all parallel operations
      const allCitations = [
        ...demoResult.sources,
        ...webResult.sources,
        ...deviceResult.sources,
        ...temporalResult.sources
      ];

      const uniqueSourcesMap = new Map<string, { title: string; uri: string }>();
      for (const src of allCitations) {
        if (src && src.uri) {
          const normUri = src.uri.trim();
          // Avoid duplicate URIs to keep the list clean and pristine
          if (!uniqueSourcesMap.has(normUri)) {
            uniqueSourcesMap.set(normUri, src);
          }
        }
      }
      const redirectSources = Array.from(uniqueSourcesMap.values());
      console.log(`Consolidated all parallel search sources. Deduplicated count: ${redirectSources.length}`);

      // Trade the grounding redirects for publisher deep links before anything downstream reads
      // them. Synthesis cites from this pool, so leaving it full of vertexaisearch redirects gave
      // the QA scorer an "opaque sourcing" red flag and the remediation agent an excuse to replace
      // the citation registry with URLs it made up. Bounded and non-fatal: whatever does not
      // resolve keeps its original link.
      sendEvent("status", { message: "Resolving research citations to their original publisher URLs..." });
      const resolveStartedAt = Date.now();
      const resolvedSources = await resolveGroundingUrls(redirectSources, {
        timeoutMs: TIMEOUT_URL_RESOLUTION_MS,
        concurrency: URL_RESOLUTION_CONCURRENCY,
      });
      const resolvedCount = resolvedSources.filter((src, idx) => src.uri !== redirectSources[idx].uri).length;
      console.log(`Resolved ${resolvedCount}/${resolvedSources.length} grounding redirects to publisher URLs in ${Date.now() - resolveStartedAt}ms.`);
      // Social, forum and homework domains are never evidence, so they never reach the pool the
      // registry is curated from. Filtered after resolution: before it, every URL is a redirect.
      const citationPool = filterCitationPool(resolvedSources);
      deduplicatedSources = citationPool.kept;
      if (citationPool.excluded.length > 0) {
        console.log(`[SOURCES] Excluded ${citationPool.excluded.length} non-evidence source(s) from the citation pool: ${citationPool.excluded.map((src) => `${src.uri} (${src.reason})`).join(", ")}`);
      }
    }

    // Build dynamic CTV Publisher guidance based on active enabled publishers, tiers, and settings
    const effectivePublishers = (Array.isArray(ctvPublishers) && ctvPublishers.length > 0)
      ? ctvPublishers
      : (await (await getStorage()).getCurrentPublishers()).publishers;
    
    const targetPublisherCount = Math.max(1, Math.min(30, Math.round(Number(planningSettings?.ctvPublisherTargetCount) || 8)));
    
    // Distribution targets: adjustable percentages (default 35% Tier 1, 45% Tier 2, 20% Tier 3)
    let rawT1 = Number(planningSettings?.ctvTier1TargetPercent);
    let rawT2 = Number(planningSettings?.ctvTier2TargetPercent);
    let rawT3 = Number(planningSettings?.ctvTier3TargetPercent);
    if (!Number.isFinite(rawT1) || rawT1 < 0) rawT1 = 35;
    if (!Number.isFinite(rawT2) || rawT2 < 0) rawT2 = 45;
    if (!Number.isFinite(rawT3) || rawT3 < 0) rawT3 = 20;

    const totalTierWeight = (rawT1 + rawT2 + rawT3) || 100;
    const t1Pct = Math.round((rawT1 / totalTierWeight) * 100);
    const t2Pct = Math.round((rawT2 / totalTierWeight) * 100);
    const t3Pct = Math.max(0, 100 - t1Pct - t2Pct);

    const t1Target = Math.round(targetPublisherCount * (rawT1 / totalTierWeight));
    const t2Target = Math.round(targetPublisherCount * (rawT2 / totalTierWeight));
    const t3Target = Math.max(0, targetPublisherCount - t1Target - t2Target);

    const enabledPublishers = effectivePublishers.filter((p: any) => p && p.enabled !== false && p.name);
    const pubTier1 = enabledPublishers.filter((p: any) => Number(p.tier) === 1);
    const pubTier2 = enabledPublishers.filter((p: any) => Number(p.tier) === 2 || !p.tier);
    const pubTier3 = enabledPublishers.filter((p: any) => Number(p.tier) === 3);

    // Past campaigns the planner chose from the advertiser's library. A campaign that fails to
    // load is reported and left out; the plan is still built from the research.
    let history: GenerationHistory | null = null;
    if (pastCampaignIds.length > 0) {
      try {
        const past = await campaignsById(await getStorage(), pastCampaignIds);
        const validated = validatePlanningSettings(migrateStoredSettings(planningSettings));
        const channels = aiCandidateProducts(validated.valid && validated.settings ? validated.settings : DEFAULT_PLANNING_SETTINGS)
          .map((product: any) => ({ id: product.id, name: product.displayName, aliases: product.aliases || [] }));
        history = buildGenerationHistory(past, { advertiser: cleanAdvertiserName, channels, publisherPool: enabledPublishersForHistory(effectivePublishers) });
        if (history) {
          sendEvent("status", { message: `Reading ${history.used.length} past campaign${history.used.length === 1 ? "" : "s"} from the library: ${history.used.map((c) => `${c.name}${c.own ? "" : " (another advertiser's, patterns only)"}`).join("; ")}.` });
        }
        if (past.length < pastCampaignIds.length) pushAlert(generationAlerts, { section: "pastPerformance", severity: "flagged", message: `${pastCampaignIds.length - past.length} chosen past campaign(s) could not be found and were left out.` });
      } catch (err: any) {
        console.error("[GENERATE] Could not read past campaigns:", err?.message || err);
        pushAlert(generationAlerts, { section: "pastPerformance", severity: "failed", message: `The chosen past campaigns could not be read (${err?.message || err}); the plan was built without them.` });
      }
    }

    // Partner research: the approved facts of the ticked datasets, as a fifth dossier. Read here,
    // not extracted: extraction happened at upload, so this costs no model call.
    let partner: ReturnType<typeof buildPartnerDossier> = null;
    // The competitive landscape is drawn alongside the research and synthesis, so it adds no time to
    // the run unless it is still going at the end; it is then skipped rather than waited on.
    let competitivePromise: Promise<CompetitiveLandscape | null> = Promise.resolve(null);
    let partnerChartsPromise: Promise<PartnerChart[]> = Promise.resolve([]);
    let partnerDatasets: ResearchDataset[] = [];
    if (researchDatasetIds.length > 0) {
      try {
        const storage = await getStorage();
        const [datasets, { providers }] = await Promise.all([
          Promise.all(researchDatasetIds.map((id) => storage.getResearchDataset(id))),
          currentPartnerProviders(),
        ]);
        const found = datasets.filter((d): d is ResearchDataset => Boolean(d && !d.archived));
        const aboutPlan = partnerBrief({ advertiser: cleanAdvertiserName, campaignFocus, audienceDescription: cleanAudienceDesc, additionalContext: cleanAdditionalContext, targetPersonas: cleanTargetPersonas, geography: promptGeography, briefOfRecord });
        partner = buildPartnerDossier(found, {
          advertiserName: cleanAdvertiserName,
          providers,
          brief: aboutPlan,
          pinned: pinnedFigureIds,
        });
        if (partner) {
          sendEvent("status", { message: `Reading ${partner.evidence.factCount} verified figures from partner research: ${[...new Set(partner.evidence.datasets.map((d) => d.providerLabel))].join(", ")}.` });
          const usedIds = new Set(partner.evidence.datasets.map((d) => d.id));
          partnerDatasets = found.filter((d) => usedIds.has(d.id));
          partnerChartsPromise = buildPartnerCharts(partnerDatasets, cleanAdvertiserName, providers, aboutPlan).catch((err) => {
            console.error("[GENERATE] Partner charts failed:", err?.message || err);
            return [];
          });
          competitivePromise = buildCompetitiveLandscape(partnerDatasets, cleanAdvertiserName, providers).catch((err) => {
            console.error("[GENERATE] Competitive landscape failed:", err?.message || err);
            return null;
          });
        }
        // Credited by partner, not by the upload's title, which may name another client.
        if (partner?.leftOut.length) pushAlert(generationAlerts, { section: "partnerData", severity: "flagged", message: `More partner figures were approved than a plan can hold, so the ones closest to the brief were used: ${describeLeftOut(partner.leftOut)}. To see which were left out, open Update Partner Research and prepare the changes; to make room, choose fewer datasets or reject figures this plan does not need.` });
        const droppedPins = partner ? partner.droppedPins : pinnedFigureIds.length;
        if (droppedPins > 0) pushAlert(generationAlerts, { section: "partnerData", severity: "flagged", message: `${droppedPins} pinned figure${droppedPins === 1 ? " was" : "s were"} not used: ${droppedPins === 1 ? "it is" : "they are"} no longer approved, or ${droppedPins === 1 ? "its" : "their"} research is not chosen for this plan.` });
        if (found.length < researchDatasetIds.length) pushAlert(generationAlerts, { section: "partnerData", severity: "flagged", message: `${researchDatasetIds.length - found.length} chosen partner research upload(s) could not be found and were left out.` });
        const unapproved = found.filter((d) => !d.facts.some((f) => f.status === "approved"));
        if (unapproved.length > 0) pushAlert(generationAlerts, { section: "partnerData", severity: "flagged", message: `No approved figures yet in the chosen ${[...new Set(unapproved.map((d) => creditFor(d)))].join(", ")} research, so ${unapproved.length === 1 ? "it was" : `those ${unapproved.length} uploads were`} not used. Approve its figures in the research library and regenerate.` });
      } catch (err: any) {
        console.error("[GENERATE] Could not read partner research:", err?.message || err);
        pushAlert(generationAlerts, { section: "partnerData", severity: "failed", message: `The chosen partner research could not be read (${err?.message || err}); the plan was built without it.` });
      }
    }
    const partnerDossier = partner ? [{ ...partner.dossier, failed: false }] : [];

    const formatPublisherLine = (p: any) => `      - '${p.name}' (Category: '${p.category}'${p.notes ? ` | Targeting Rules / When to Include: "${p.notes}"` : ''})`;

    const ctvPublishersSection = `9. CTV PUBLISHER RECOMMENDATIONS (MANDATORY & TARGETING RULE GROUNDED):
   You MUST select EXACTLY ${targetPublisherCount} highly relevant CTV publishers STRICTLY from this approved pool of currently enabled publishers based on the audience's personas, demographic profile, content affinities, and campaign objectives.

   DISTRIBUTION DIRECTIVE:
   Aim for a balanced tier mix across the ${targetPublisherCount} selections reflecting approximately:
   * ~${t1Pct}% Tier 1 (approximately ${t1Target} publisher${t1Target === 1 ? '' : 's'})
   * ~${t2Pct}% Tier 2 (approximately ${t2Target} publisher${t2Target === 1 ? '' : 's'})
   * ~${t3Pct}% Tier 3 (approximately ${t3Target} publisher${t3Target === 1 ? '' : 's'})

   PRIORITY AUDIENCE-ALIGNMENT RULE:
   While aiming for this tier distribution, your absolute top priority is audience relevance: select publishers whose programming, viewer demographics, content type, and platform environment best match this specific audience and campaign focus.
   You MUST leverage the provided Targeting Rules & Notes to guide your selection (e.g. female-skewed networks for female audiences, news/finance networks for B2B/high-HHI, sports networks for active/sports skews, FAST/OS for broad reach / cable replacement, etc.).

   CRITICAL CONFIDENTIALITY INSTRUCTION:
   Do NOT mention, disclose, or reference tiers (e.g. "Tier 1", "Tier 2", "Tier 3", or "tier level") anywhere in the output, including in 'why' explanations or 'publisherInsights'. The tier system is strictly internal media planning logic and must NEVER be visible or mentioned to the user.

   --- APPROVED TIER 1 PUBLISHERS (Premium Flagship SVOD/AVOD & Live Sports) ---
${pubTier1.map(formatPublisherLine).join('\n') || '      - None currently enabled'}

   --- APPROVED TIER 2 PUBLISHERS (Linear / Cable / Broadcast Networks & Targeted Verticals) ---
${pubTier2.map(formatPublisherLine).join('\n') || '      - None currently enabled'}

   --- APPROVED TIER 3 PUBLISHERS (FAST Platforms, Smart TV OS & Connected Devices) ---
${pubTier3.map(formatPublisherLine).join('\n') || '      - None currently enabled'}

   For each selected publisher, provide:
   * 'publisher': The exact publisher name as listed in the approved pool.
   * 'category': The publisher category ('App' | 'Network' | 'OS').
   * 'why': A highly specific, evidence-grounded justification explaining why this publisher's programming, viewer demographics, or platform environment fits the persona and fulfills its targeting rule. (Remember: NEVER mention tiers here!)
   Also, write a professional, cohesive, and concise paragraph for 'publisherInsights' explaining why this curated CTV publisher mix maximizes addressable reach, view-through rates, and audience affinity for the campaign. Keep it strictly between 50 to 65 words (under 450 characters) so it fits slide presentation layouts without overflowing. (Remember: NEVER mention tiers here!)${history?.publisherBrief ? `\n\n${history.publisherBrief}` : ""}`;

    // Synthesis & Strategy 2 (Authority Filtering)
    const synthesisSystemInstruction = `You are a senior digital media director, veteran audience research partner, and master data synthesizer.
Your task is to integrate separate research dossiers into a single, cohesive, highly authoritative digital advertising audience profile.

Your response must be a single, perfectly structured JSON object adhering exactly to the specified JSON schema.

CRITICAL STRUCTURAL, COHESIVENESS & QUALITY RULES:
1. COHESION & INTEGRATED STORYTELLING: Do not stitch together unrelated facts in silos. Create a single, unified audience story where all metrics and descriptions align.
   - If a persona is described as having specific device preferences, that device must dominate or represent a substantial percentage in 'deviceTypeIndex.chartData'.
   - If Saturday/Sunday evenings are described as viewing or activity peaks, Saturdays and Sundays MUST have a high activity index (e.g. index > 100, such as 108 - 120) in 'temporalPatterns.dayOfWeekChartData' and 'temporalPatterns.hourOfDayChartData'. Contradictions between narrative text and numeric indices are strictly forbidden.
2. STATISTICAL PLAUSIBILITY & REAL-WORLD BOUNDS: Absolutely no statistically impossible claims.
   - Connected TV (CTV) QR code scan rates hover strictly between 0.01% and 0.5% in real campaign environments. Scan conversion or purchase rates are in low single digits (typically under 8%). You are STRICTLY FORBIDDEN from generating double-digit QR code scan rates or absurd purchase rates (such as "83% open to scanning and 92% of scanners likely to complete a purchase").
   - Do not apply the income skew of a niche sub-segment (e.g. premium hardware buyers earning >$100k) to the whole audience. If the dossiers only report a sub-segment's income split, say so in the overview and leave 'incomeChartData' empty rather than presenting it as the audience's split.
   - Media performance rates (CTR, VCR/VTR, conversion rates) may only appear where a dossier reports them. Do not quote typical or benchmark rates from general knowledge.
3. MUTUALLY EXCLUSIVE DEVICE BREAKDOWNS: Correctly map the Connected TV and digital ecosystem as a fragmented but mutually exclusive environment. Explicitly distribute viewing share across Smart TVs, Streaming Devices (Roku/FireTV), Consoles, Smartphones, and Desktops so that there is no double-counting, and ensure percentage splits sum to approximately 100%.
4. Be highly precise with definitions: composition vs index vs reach vs penetration. Clearly distinguish percentage split from activity index (average = 100).
5. Do not call an audience segment "affluent", "young", "tech-savvy", etc. unless the research supportively proves it with metrics.
6. Ensure demographic charts, device charts, web share charts, and day/hour charts are fully populated with exact numbers. Percentage charts MUST sum to approximately 100 (except index charts which represent index scores). For 'browserAndReach.chartData' (Top Domain Affinity Index), all items MUST represent an Affinity Index % where 100% is the national average likelihood, and metricType MUST be strictly set to 'Affinity Index'. Provide realistic index values (e.g. 120%, 150%, 210%, 280% depending on target audience domain affinity).
7. Use current ${currentYear} data. Match geography: ${promptGeography}. If exact geographic data is sparse, adapt it using a realistic 'Modeled Planning Proxy' or 'Directional Estimate', and clearly label the source property as such.
7b. REALISTIC, LABELLED ESTIMATES: Where a chart value comes from a dossier, copy it as reported and name that source. Where the dossiers have no figure and you estimate one, set 'isModeled' to true and make the source say it is an estimate (e.g. 'ScoutAI estimate informed by Nielsen 2025'). Estimates must look like real audience data, not a formula: day-of-week and hour-of-day series are uneven (hour-of-day has an early-morning low, a smaller daytime bump, a prime-time peak and an audience-specific late-night tail - never a straight climb; adjacent days never rise in a straight line), domain affinity indices have uneven gaps and precise values (e.g. 312, 287, 243 - never all multiples of 5 or 10), and shares are precise numbers (e.g. 43, 27, 14) rather than multiples of 5. The server checks for straight runs, even spacing, round numbers and repeated values and sends offending charts back for revision.
7c. NATIONAL-BASELINE CHARTS: For 'demographics.ageChartData', 'demographics.genderChartData', 'demographics.incomeChartData', 'temporalPatterns.dayOfWeekChartData' and 'temporalPatterns.hourOfDayChartData', use figures only if a dossier reports THIS audience's split, and copy them as reported. If it does not, return that chart as an EMPTY array and do not quote numbers for it in the narrative: the server builds it from U.S. Census and BLS national baselines adjusted for this audience. The narrative may still describe the audience's skew qualitatively (e.g. "skews younger than the U.S. adult population").
8. STRICT ANTI-HALLUCINATION & ZERO-FABRICATION RULE (MANDATORY):
   - You are STRICTLY PROHIBITED from fabricating, guessing, or making up consumer desire/sentiment figures, survey percentages, or market statistics (such as "85% of gamers express a desire to see product recommendations on their TV home screens").
   - Every single statistic or percentage mentioned in the recommendations ('recommendations.why' or 'recommendations.action') or core takeaways ('takeaways') MUST be directly grounded and cross-referenced from the provided parallel research dossiers.
   - If a statistic cannot be verified in the dossiers, leave it out. Do not substitute an industry benchmark, a "typical" rate, or a modeled figure, and do not tag an invented number as a baseline to make it acceptable.

8b. ${EVIDENCE_RULES}
   These apply to every field you write: personas, takeaways, recommendations, overviews, chart sources and publisher rationales.
${partner ? `\n8c. ${partnerRulesFor(partner.evidence)}\n` : ""}
${ctvPublishersSection}

10. EXACTLY 4 PERSONAS (MANDATORY & USER SPECIFICATION / ORIGIN RULES):
   You MUST generate EXACTLY 4 distinct consumer personas in the 'personas' array (never 3 or 5).
${cleanTargetPersonas.length > 0 ? `   - USER-SPECIFIED TARGET PERSONAS (HIGHEST PRIORITY OVERRIDE):
     The user explicitly specified ${cleanTargetPersonas.length} target persona archetype(s) in their campaign brief:
${cleanTargetPersonas.map((p, idx) => `     * Persona Slot ${idx + 1}: "${p}" (MANDATORY)`).join('\n')}
     STRICT ENFORCEMENT RULES FOR USER PERSONAS:
     1. You MUST assign these exact ${cleanTargetPersonas.length} user-specified personas to the first ${cleanTargetPersonas.length} slot(s) of the 'personas' array.
     2. Keep the 'name' strictly identical or directly faithful to what the user typed (e.g. "${cleanTargetPersonas[0]}"). DO NOT rename, omit, replace, or dilute them.
     3. Set 'sourceType' to 'User' for each of these user-specified personas.
     4. Build rich, realistic demographics, watch, browse, buy, and narrative profiles around each of these specific archetypes, informed by the research dossiers and the brief of record. Advertiser specifics (products, offers, retailers, fulfilment) come only from its verified advertiser facts.
     ${cleanTargetPersonas.length < 4 ? `5. For the remaining ${4 - cleanTargetPersonas.length} persona slot(s) (Slots ${cleanTargetPersonas.length + 1} through 4): You MUST autonomously generate complementary, high-potential expansion personas that broaden campaign addressable reach. Set 'sourceType' to 'ScoutAI' for these additional generated personas.` : '5. All 4 personas have been user-specified, so set \'sourceType\' to \'User\' for all 4.'}` : `   - STANDARD BRIEF MODE (when NO target personas entered and NO uploaded media plan / RFP):
     * Generate 4 distinct consumer personas representing the core target market. Set 'sourceType' to 'ScoutAI' for all 4.
     * Personas are audience portraits grounded in the research. Where a persona's story touches the advertiser, use only the brief of record's verified advertiser facts; otherwise describe the category ("a probiotic topper"), not a product, offer or service the brief does not list.
   - UPLOADED MEDIA PLAN / RFP MODE (when an uploaded media plan IS provided and no user personas specified):
     * You MUST generate EXACTLY 4 personas in total.
     * Up to 3 personas MUST be derived directly from the listed target audiences in the uploaded media plan RFP (set 'sourceType': 'RFP' for these personas).
     * At least 1 persona MUST be a ScoutAI recommended "expansion persona" targeting a high-potential complementary audience segment not explicitly in the RFP that expands total addressable reach (set 'sourceType': 'ScoutAI' for this expansion persona).
     * If the uploaded media plan lists fewer than 3 audiences (e.g., 2, 1, or 0), generate as many ScoutAI expansion personas ('sourceType': 'ScoutAI') as needed so the total array length is EXACTLY 4.`}
   - PERSONA NAMES: Every 'name' is an archetype label ("Outdoor Active Mom"), never a person's name. Do not invent first or last names for personas, in the name or anywhere else ("Molly Smith - Outdoor Active Mom" is wrong).
   - The Demographics dossier may report the audience's racial/ethnic makeup; it is used only to cast the persona headshots. Do not build personas around race or ethnicity or mention it in persona fields.

11. UPLOADED MEDIA PLAN AUDIENCE ANALYSIS (MANDATORY WHEN MEDIA PLAN CONTAINS AUDIENCES):
    If an uploaded media plan is provided and includes audience target specifications (e.g. listed audience segments in plan placements), you MUST populate 'audienceAnalysis' with a detailed, professional paragraph evaluating how well the listed audiences in the plan align with the advertiser, their brand positioning, product offering, and campaign goals.
    If NO media plan was uploaded OR if the uploaded plan contains no audience target definitions, set 'audienceAnalysis' to empty string ("").

12. EXECUTIVE SUMMARY BLUEPRINT (MANDATORY):
    Write an executive-ready, highly actionable strategic synthesis for 'executiveSummary'. You MUST explicitly emphasize:
    - Why the cross-screen channel strategy effectively reaches this audience where they actually are (e.g. living room Connected TV co-viewing, mobile digital companion screens, and high-affinity contextual domains during peak activity dayparts).
    - How this media mix pursues the campaign's target KPIs and how each will be measured (e.g., brand lift, view-through rates, incremental household reach, or direct conversion goals). Describe the approach; do not promise results.

STRATEGY 2: AUTHORITY FILTERING & CITATION LOGIC:
You are provided with a pool of real URLs discovered during search research. You MUST evaluate, filter, and structure these sources into the 'sources' array of the JSON response following these authority guidelines:
- Evaluate each source URL. Assign the correct 'tier' string based on these strict rules:
  * 'Tier 1: Government/Official': Government agencies (.gov), central banks, Census Bureau, Bureau of Labor Statistics (BLS), Pew Research Center, or major academic/institutional registries.
  * 'Tier 2: Reputable Research/Analytics': Highly authoritative syndicated audience data and research firms. E.g., MRI-Simmons, Statista, GWI, Nielsen, eMarketer (Insider Intelligence), Similarweb, Comscore, Newzoo, Gartner, Forrester, McKinsey, PwC, Semrush.
  * 'Tier 3: Trade Press': Highly respected industry/tech trade journals, news outlets, and press agencies. E.g., TechRadar, Polygon, Business Wire, PRNewswire, TechSpot, Game Developer, Adweek, AdAge, Digiday, PocketGamer, WN Hub, App2Top.
  * 'Tier 4: Blog/Context': Company/brand blogs, Medium articles, generic news sites, or self-published content.
- CURATE, DO NOT CATALOGUE. The pool is large and uneven; the registry is a client-facing evidence list, not a search log. Include 8 to 12 sources, chosen for authority and for how directly they support a claim you actually made.
- Tier 1 and Tier 2 sources should make up the majority. A Tier 3 trade source is acceptable where it is the best available evidence for a specific claim. DO NOT include any source you would classify as 'Tier 4: Blog/Context' - if a claim rests only on Tier 4 evidence, soften or drop the claim rather than citing the blog.
- Exclude outright: SEO-farm and listicle domains, personal and company blogs, social and forum domains (facebook.com, reddit.com, quora.com, medium.com, pinterest.com, stackoverflow.blog and similar), press-release reprints, and any source whose claim you did not use. A source you cannot tie to a specific figure or statement in this profile does not belong in the registry.
- The source must be about THIS advertiser's category, audience, or the media landscape you are citing it for. Search pools routinely carry drift from unrelated verticals; a source about an unrelated industry is not evidence here no matter how reputable it is.
- Where several pooled sources support the same claim, cite the single most authoritative one rather than listing them all.
- Differentiate 'usageType' honestly. 'Primary Source' is for the source a figure came from; use 'Secondary Confirmation' where it corroborates a figure you took elsewhere, and 'Directional Context' where it informed judgement without supplying a number. Not every source is a Primary Source.
- For every included source:
  * Provide the official, clean publisher name (e.g. 'Entertainment Software Association', 'Newzoo', 'Statista').
  * Provide the EXACT, fully-qualified deep-linked URL (e.g. 'https://www.statista.com/statistics/12345/article-slug' or 'https://www.pewresearch.org/social-trends/2026/02/14/some-study/') from the provided POOL OF REAL WEB SOURCE CITATIONS DISCOVERED. You are STRICKLY FORBIDDEN from truncating, simplifying, or shortening URLs to root domains (e.g., do NOT change a deep link to just 'https://www.statista.com/' or 'https://www.pewresearch.org/'). Always preserve the complete, precise deep link so the user can click directly to the underlying content.
  * In 'supportedClaims', write a highly detailed, quantitative sentence explaining exactly what this source validated in this profile (e.g., 'Validated that 3 in 4 women play games and have differing spending patterns').
  * Specify the 'usageType' as one of: 'Primary Source', 'Secondary Confirmation', 'Directional Context'.
- Every entry MUST come from the POOL OF REAL WEB SOURCE CITATIONS DISCOVERED below. Never introduce a URL from memory, and never invent a deep link: an unverifiable citation is worse than a missing one.
`;

    const synthesisUserPrompt = `You are provided with four highly detailed, domain-specific research dossiers for the target audience: "${cleanAudienceDesc}".

ADVERTISER NAME: ${cleanAdvertiserName || "None provided"}
	TARGET CAMPAIGN KPIS (GOALS): ${cleanKpis.length > 0 ? cleanKpis.join("; ") : "None provided"}
	GEOGRAPHY: ${promptGeography}
	CAMPAIGN FOCUS: ${campaignFocus}
	WORKING MEDIA BUDGET: $${Number(workingMediaBudget || 0).toLocaleString()}
	CAMPAIGN FLIGHT DAYS: ${campaignFlightDays || "Unknown"}
	BRAND URL: ${cleanUrl || "None provided"}
ADDITIONAL CONTEXT: ${cleanAdditionalContext || "None provided"}
${cleanTargetPersonas.length > 0 ? `USER SPECIFIED TARGET PERSONAS (MANDATORY TO USE IN ORDER):
${cleanTargetPersonas.map((p, i) => `  Slot ${i + 1}: "${p}"`).join('\n')}
(You MUST preserve these exact persona archetypes in the first ${cleanTargetPersonas.length} persona slots with sourceType 'User')` : ""}
${contextGuidance}
${briefBlock ? `\n${briefBlock}\nThe personas, narrative and publisher picks must all describe this audience. Build the personas around the core segments; also-served groups are on-target but need no persona of their own. No persona may target a group outside the brief of record.\n` : ""}
${failedDossiers.length > 0 ? `RESEARCH THAT FAILED (leave every chart and figure for these topics empty): ${failedDossiers.join(", ")}
` : ""}
--------------------------------------------------
DOSSIER 1: DEMOGRAPHICS
${demoResult.text}

--------------------------------------------------
DOSSIER 2: DIGITAL TOUCHPOINTS & WEBSITES
${webResult.text}

--------------------------------------------------
DOSSIER 3: CTV & DEVICE SPLITS
${deviceResult.text}

--------------------------------------------------
DOSSIER 4: TEMPORAL PATTERNS & PURCHASING HABITS
${temporalResult.text}
${partner ? `
--------------------------------------------------
DOSSIER 5: PARTNER DATA (licensed research, checked by a person; the strongest evidence here)
${partner.dossier.text}
` : ""}
--------------------------------------------------
POOL OF REAL WEB SOURCE CITATIONS DISCOVERED:
${JSON.stringify(deduplicatedSources, null, 2)}
${selectedPlanOptions && selectedPlanOptions.length > 0 ? `
--------------------------------------------------
UPLOADED MEDIA PLAN & LISTED TARGET AUDIENCES:
${summarizeSelectedPlansForPrompt(selectedPlanOptions)}
${extractPlanAudiences(selectedPlanOptions).length > 0 ? `Explicit Target Audiences Listed in Plan: ${extractPlanAudiences(selectedPlanOptions).join(', ')}` : 'No explicit custom audience targets in media plan.'}
` : ''}
${rfpAnalysis ? `
--------------------------------------------------
UPLOADED RFP ANALYSIS & SPECIFIC QUESTIONS / ASKS:
RFP Summary: ${rfpAnalysis.rfpSummary || 'N/A'}
Questions / Asks in RFP:
${rfpAnalysis.rfpAsksAndQuestions?.map((q: string) => `- ${q}`).join('\n') || 'None listed'}

Digital Remedy Capability Matches:
${JSON.stringify(rfpAnalysis.digitalRemedyCapabilityMatches || [], null, 2)}

Operational & Metadata Requirements:
${JSON.stringify(rfpAnalysis.extractedMetadata || {}, null, 2)}
` : ''}
--------------------------------------------------
TASK:
Synthesize these 4 dossiers into a single high-quality media strategy profile in JSON.
Map the discovered real web source citations to the 'sources' field inside the JSON. Apply 'Strategy 2: Authority Filtering' to classify and label them, and curate down to the 8-12 strongest - every entry drawn from the pool above, each tied to a claim you actually made.
Ensure that all chart arrays are fully populated with exact numbers (percentages should be numbers like 45, not strings like "45%").
Return ONLY the formatted JSON matching the schema. No markdown wrapping except a raw JSON string, or standard JSON formatting.`;

    // A retry starts from the plan as it stood when the channel plan failed.
    let originalData: any;
    if (resume) {
      originalData = resume.profile;
    } else {
      sendEvent("status", { message: "Synthesizing research dossiers and mapping audience indices..." });
      console.log("Launching final Synthesis Call to build the comprehensive profile JSON...");
      const synthesisStartedAt = Date.now();
      const synthesisThoughts = thoughtsFor("Synthesis");
      const synthesisPromise = generateStructuredJsonWithFallback(
        ai,
        { systemInstruction: synthesisSystemInstruction, input: synthesisUserPrompt, schema: audienceProfileJsonSchema, onThought: synthesisThoughts.onThought },
        SYNTHESIS_ATTEMPTS,
        (failed, next) => sendEvent("status", { message: `Deep synthesis (${failed} reasoning) ran long; retrying with ${next} reasoning...` }),
      ).catch((err) => {
        // Timeouts get the user-facing message below; anything else is a real failure to surface.
        if (/timed? ?out|timeout|abort/i.test(`${err?.name} ${err?.message || err}`)) return null;
        throw err;
      });

      const synthesisResult = await withTimeout(
        synthesisPromise,
        TIMEOUT_SYNTHESIS_MS + SYNTHESIS_GUARD_GRACE_MS,
        null
      ).finally(synthesisThoughts.done);

      if (!synthesisResult) {
        throw new Error(`Synthesis stage exceeded the safety limit of ${TIMEOUT_SYNTHESIS_MS / 1000}s. Please simplify your input parameters and try again.`);
      }
      console.log(`Synthesis input ${synthesisUserPrompt.length} chars (pool ${JSON.stringify(deduplicatedSources).length}); output ${JSON.stringify(synthesisResult.data).length} chars.`);
      console.log(`Synthesis complete via ${GEMINI_FLASH_MODEL} (${synthesisResult.thinkingLevel} thinking) in ${((Date.now() - synthesisStartedAt) / 1000).toFixed(1)}s.`);

      originalData = synthesisResult.data as any;
      if (briefOfRecord) originalData.briefOfRecord = briefOfRecord;
      // Before anything downstream (narrative, channel reasoning, QA) refers to personas by name.
      stripPersonaNames(originalData.personas);
    }
    // Headshot casting briefs, written beside the rest of the run (see personaPortraits.ts).
    const synthesizedPersonas: any[] = Array.isArray(originalData.personas) ? originalData.personas : [];
    const portraitsPromise: Promise<unknown> = synthesizedPersonas.length === 0
      ? Promise.resolve(null)
      : generateStructuredJsonWithFallback(
          getAiClient(),
          {
            systemInstruction: PORTRAIT_SYSTEM_INSTRUCTION,
            input: buildPortraitInput(synthesizedPersonas, demoResult.text, geography),
            schema: buildPortraitResponseSchema(synthesizedPersonas.length),
          },
          PORTRAIT_ATTEMPTS,
        ).then(({ data }) => data, (err: any) => {
          console.warn(`[PORTRAITS] Casting briefs failed; headshots use the standard prompt (${err?.message || err}).`);
          return null;
        });

    // Publisher picks are settled here, before the channel strategy snapshots them: in the
    // enabled pool, each once, with the admin's category.
    // A retry's picks were settled by the run it continues.
    if (!resume) for (const alert of settlePublisherSelection(originalData, enabledPublishers, targetPublisherCount)) pushAlert(generationAlerts, alert);

    // The RFP section is the upload's own analysis, not rewritten by synthesis (rewriting it added
    // output the model had to generate while synthesis was running out of time).
    if (rfpAnalysis) originalData.additionalRfpRequirements = rfpAnalysis;

    // Populate Audience Analysis paragraph if uploaded media plan contains audience target descriptions
    const planAudiences = selectedPlanOptions ? extractPlanAudiences(selectedPlanOptions) : [];
    if (!resume && selectedPlanOptions && selectedPlanOptions.length > 0 && planAudiences.length > 0) {
      if (!originalData.audienceAnalysis || !originalData.audienceAnalysis.trim()) {
        console.log("Generating Audience Analysis paragraph for uploaded media plan audiences...");
        try {
          const ai = getAiClient();
          const analysisPrompt = `You are a senior digital media planning director.
An uploaded media plan has been provided for advertiser URL: "${cleanUrl || "Advertiser"}".
The media plan explicitly includes these target audiences:
${planAudiences.map(a => `- ${a}`).join('\n')}

Advertiser / Campaign Context:
- Overview: ${originalData.intro}
- Target Demographics: ${originalData.demographics?.overview || ''}
- Target Personas: ${originalData.personas?.map((p: any) => p.name).join(', ')}

TASK: Write a concise, professional 1-paragraph analysis (3-5 sentences) assessing how well the listed audiences in the uploaded media plan align with the advertiser, their brand positioning, and their target consumer.
Return ONLY the plain text paragraph. No markdown headings or quote blocks.`;

          const analysisResp = await generateText(ai, {
            input: analysisPrompt,
            thinkingLevel: "low",
            timeoutMs: TIMEOUT_AUDIENCE_ANALYSIS_MS,
          });
          const analysisParagraph = analysisResp.text.trim();
          if (analysisParagraph) {
            originalData.audienceAnalysis = analysisParagraph;
          }
        } catch (err: any) {
          console.error("Error generating fallback audience analysis:", err);
          pushAlert(generationAlerts, { section: "audienceAnalysis", severity: "failed", message: `The uploaded-plan audience analysis could not be written (${err?.message || err}).` });
        }
      }
    } else if (!resume) {
      // Ensure empty string if no media plan was uploaded or no audiences in plan
      originalData.audienceAnalysis = "";
    }

    // 1. Deterministic media recommendation and allocation for greenfield or uploaded plans
    if (Number(workingMediaBudget) > 0 || (selectedPlanOptions && selectedPlanOptions.length > 0)) {
      sendEvent("status", { message: "Evaluating Digital Remedy product eligibility, portfolio constraints, and deterministic allocations..." });
      try {
        const channelStrategy = await buildChannelStrategy(
          originalData,
          selectedPlanOptions || [],
          normalizeBudgetStrategyMode(budgetStrategyMode),
          cleanAdvertiserName,
          cleanKpis,
          {
            advertiserUrl: cleanUrl,
            campaignFocus,
            additionalContext: cleanAdditionalContext,
            geography,
            geo: geoPlanFacts(geoSnapshot),
            workingMediaBudget: Number(workingMediaBudget) || 0,
            additionalBudget: Number(additionalBudget) || 0,
            campaignFlightDays: Number(campaignFlightDays) || null,
            planningSettings,
            requiredChannelIds: briefMediaTypeIds,
            requiredChannelsOnly: briefMediaTypesOnly,
            research: [
              ...researchResults.map((result) => ({ label: result.label, text: result.failed ? "" : result.text, failed: Boolean(result.failed) })),
              ...partnerDossier,
              ...(history?.dossier ? [{ ...history.dossier, failed: false }] : []),
            ],
            history: history?.channelBrief,
            canTryAgain: (timeoutMs) => RUN_BUDGET_MS - (Date.now() - runStartedAt) > timeoutMs + SCORING_LAST_ATTEMPT_RESERVE_MS,
          },
        );
        originalData.channelStrategy = channelStrategy;
        // A pick the budget cannot fund is kept below its product minimum rather than dropped;
        // say so, or the plan looks executable when it is not.
        for (const message of [...plannerPickAlerts(channelStrategy.mediaPlan, channelStrategy.manualIncludedChannelIds), ...ctvMissingAlerts(channelStrategy.mediaPlan)]) {
          pushAlert(generationAlerts, { section: "channelStrategy", severity: "flagged", message });
        }
        const thin = thinMarketAlert(geoSnapshot, channelStrategy.mediaPlan.normalized30DayBudget, leadMediaType(channelStrategy.mediaPlan));
        if (thin) pushAlert(generationAlerts, { section: "geo", severity: "flagged", message: thin });
        sendEvent("status", { message: "Media portfolio and allocation constraints validated successfully." });
      } catch (channelErr: any) {
        // The run stops here. Without a channel plan the narrative recommends spend nothing backs
        // and QA spends minutes re-reporting the gap (2026-10-28: a Syracuse plan shipped at 59/100
        // for it). The research and synthesis go back to the browser so a retry starts here.
        const detail = channelErr?.message || String(channelErr);
        console.error("Error generating media recommendation plan:", channelErr);
        sendEvent("status", { message: `• [FAILED] The channel plan could not be built: ${detail}` });
        const checkpoint = buildRunCheckpoint({
          profile: originalData,
          research: researchResults,
          groundingSources: deduplicatedSources,
          briefOfRecord,
          crawl: crawl ? { url: crawl.url, ok: crawl.ok, chars: crawl.text.length } : resume?.crawl,
          alerts: generationAlerts,
          log: generationLog,
        });
        logGeneration(false, "channel_failed");
        sendEvent("channel_failed", {
          error: "The channel plan could not be built, so the run stopped before writing and auditing the plan. The research is kept: retry the channel plan to finish it.",
          details: detail,
          checkpoint,
        });
        return;
      }
    }

    // Charts: a failed dossier's charts are cleared first, then any chart that looks generated
    // (a straight climb through the day, evenly spaced indices, all round numbers) gets one
    // targeted revision, then every point the research does not state is labelled as an
    // estimate. All of it runs on the values as synthesis wrote them, before rescaling.
    for (const alert of clearSectionsForFailedDossiers(originalData, failedDossiers)) pushAlert(generationAlerts, alert);
    // Partner text counts as research: a chart value copied from it is reported data, not an estimate.
    const researchText = [...researchResults.filter((result) => !result.failed).map((result) => result.text), ...(partner ? [partner.dossier.text] : [])].join("\n");
    // Label what the research did not state first, so the baseline step can tell a chart that
    // reports this audience's figures (kept) from one that is estimated anyway (rebuilt).
    labelEstimatedPoints(originalData, researchText);

    // Age, gender, income, day and hour charts without research figures are built from U.S.
    // Census / BLS national baselines: the model supplies only how this audience differs from
    // the nation and code applies it, so the estimate keeps a real shape.
    const builtFromBaseline = new Set<string>();
    const baselineIds = chartsNeedingBaselineEstimates(originalData, failedDossiers);
    if (baselineIds.length > 0) {
      sendEvent("status", { message: `Estimating ${baselineIds.length} chart${baselineIds.length === 1 ? "" : "s"} from U.S. Census and BLS national baselines...` });
      const dossierExcerpt = (label: string) => {
        const dossier = researchResults.find((result) => result.label === label);
        return dossier && !dossier.failed ? dossier.text.slice(0, 4000) : "(not available)";
      };
      try {
        const skews: any = await generateStructuredJson(ai, {
          systemInstruction: "You estimate how a target audience differs from the U.S. national population. For each bracket or time period you give an index: 100 = same as the national baseline, 150 = 1.5x as likely, 60 = 0.6x. Base every skew on the research and on well-established facts about this kind of audience; where there is no reason to differ, use 100 and say so. Do not flatten differences that the research supports, and do not invent sharp skews it does not. Use the exact labels given.",
          input: `AUDIENCE: ${audienceLine}\nGEOGRAPHY: ${promptGeography}\nCAMPAIGN FOCUS: ${campaignFocus}\n\nNATIONAL BASELINES TO ADJUST:\n${describeBaselines(baselineIds)}\n\nFor day-of-week and hour-of-day, skew each period for this audience's own routine (work schedule, life stage, when they stream or browse) - the baseline is national TV viewing.\n\nRESEARCH - DEMOGRAPHICS:\n${dossierExcerpt("Demographics")}\n\nRESEARCH - TEMPORAL & PURCHASE:\n${dossierExcerpt("Temporal & Purchase")}\n\nReturn one index per label for each chart listed.`,
          schema: audienceSkewSchema(baselineIds),
          // Low: at medium this call hit its 45s budget in a live run; it is a small, structured
          // judgement per bracket, and the revision calls at low returned in 2-4s.
          thinkingLevel: "low",
          timeoutMs: TIMEOUT_BASELINE_SKEWS_MS,
        }).catch((err: any) => {
          console.warn(`[BASELINE] Skew call failed; using unadjusted national baselines (${err?.message || err}).`);
          pushAlert(generationAlerts, { section: "demographics", severity: "flagged", message: `Audience adjustments for the Census/BLS baseline charts could not be computed (${err?.message || err}); those charts show the unadjusted U.S. national baseline.` });
          return null;
        });
        for (const id of baselineIds) {
          const chart = PROFILE_CHARTS.find((spec) => spec.id === id)!;
          const baseline = NATIONAL_BASELINES[id];
          let points = skews ? applyAudienceSkews(baseline, skews[id], `ScoutAI estimate: ${baseline.source}, adjusted for this audience`) : null;
          if (!points) {
            // A published national distribution, labelled as such, is still real data - better
            // than an invented split or an empty chart.
            const labels = baseline.kind === "share" ? baseline.brackets.map((b) => b.label) : baseline.periods.map((p) => p.label);
            points = applyAudienceSkews(baseline, labels.map((label) => ({ label, index: 100 })), `U.S. national baseline, not adjusted for this audience: ${baseline.source}`);
            if (skews) console.warn(`[BASELINE] ${chart.label}: skews did not cover every bracket; showing the unadjusted national baseline.`);
          }
          if (!points) continue;
          if (!originalData[chart.section] || typeof originalData[chart.section] !== "object") originalData[chart.section] = {};
          originalData[chart.section][chart.key] = points;
          builtFromBaseline.add(id);
        }
        console.log(`[BASELINE] Built ${builtFromBaseline.size}/${baselineIds.length} charts from national baselines: ${[...builtFromBaseline].join(", ")}.`);
      } catch (err: any) {
        console.warn(`[BASELINE] Skew call failed; keeping synthesized estimates (${err?.message || err}).`);
        pushAlert(generationAlerts, { section: "demographics", severity: "flagged", message: `Estimated demographic and timing charts could not be built from U.S. Census/BLS baselines (${err?.message || err}); the model's own estimates are shown instead.` });
      }
    }

    // Charts built from a baseline keep its real shape (TV viewing does climb all day to an
    // 8-9 PM peak), so they are not sent back for "looking" too steady.
    const unrealistic = findUnrealisticCharts(originalData).filter(({ chart }) => !builtFromBaseline.has(chart.id));
    if (unrealistic.length > 0) {
      sendEvent("status", { message: `Refining ${unrealistic.length} chart${unrealistic.length === 1 ? "" : "s"} whose estimates looked unrealistic...` });
      await Promise.all(unrealistic.map(async ({ chart, problems }) => {
        const current = originalData[chart.section][chart.key];
        const dossier = researchResults.find((result) => result.label === chart.dossier);
        const itemSchema = (audienceProfileJsonSchema as any).properties?.[chart.section]?.properties?.[chart.key];
        const labelKey = Object.keys(current[0] || {}).find((key) => !["value", "index", "isModeled", "source", "metricType"].includes(key));
        try {
          const revision: any = await generateStructuredJson(ai, {
            systemInstruction: "You revise one chart in a media-planning audience profile so its estimated values look like real audience data. Keep the same items in the same order. Points marked isModeled true are estimates: change them as the required fixes say. Keep a point marked isModeled false only if the research below states that exact figure; otherwise treat it as an estimate. Mark every estimated point isModeled true with a source that says it is an estimate.",
            input: `AUDIENCE: ${audienceLine}\nGEOGRAPHY: ${promptGeography}\n\nCHART: ${chart.label}\nCURRENT VALUES:\n${JSON.stringify(current, null, 2)}\n\nWHY IT LOOKS GENERATED: ${problems.join("; ")}.\n\nREQUIRED FIXES:\n${realismFixes(problems).map((fix) => `- ${fix}`).join("\n")}\n\nWHAT REALISTIC DATA LOOKS LIKE: ${CHART_SHAPE_GUIDANCE[chart.id] || ""}\n\nRESEARCH FOR THIS TOPIC (excerpt, for context):\n${(dossier && !dossier.failed ? dossier.text : "").slice(0, 3000)}\n\nReturn the revised chart as 'chartData'.`,
            schema: { type: "object", properties: { chartData: itemSchema }, required: ["chartData"] },
            thinkingLevel: "low",
            timeoutMs: TIMEOUT_CHART_REVISION_MS,
          });
          const revised = revision?.chartData;
          const sameItems = Array.isArray(revised) && revised.length === current.length
            && (!labelKey || current.every((item: any, i: number) => revised[i]?.[labelKey] === item[labelKey]));
          if (!sameItems) throw new Error("revision did not return the same chart items");
          originalData[chart.section][chart.key] = revised;
          const remaining = chartRealismProblems(chart, revised);
          console.log(`[CHART REALISM] ${chart.label}: revised${remaining.length ? `; still ${remaining.join("; ")}` : ""}.`);
          if (remaining.length > 0) {
            pushAlert(generationAlerts, { section: chart.section, severity: "flagged", message: `${chart.label}: the estimates may look unrealistic (${remaining.join("; ")}).` });
          }
        } catch (err: any) {
          console.warn(`[CHART REALISM] ${chart.label}: revision failed, keeping the original (${err?.message || err}).`);
          pushAlert(generationAlerts, { section: chart.section, severity: "flagged", message: `${chart.label}: the estimates may look unrealistic (${problems.join("; ")}), and the automatic revision did not complete.` });
        }
      }));
    }
    labelEstimatedPoints(originalData, researchText);

    // Run the research-integrity rules before scoring, so QA grades the profile we will ship
    // rather than values that are about to be removed. They run again after remediation.
    const integrityCorrections: string[] = [];
    const enforceResearchIntegrity = (profile: any) => {
      for (const alert of clearSectionsForFailedDossiers(profile, failedDossiers)) pushAlert(generationAlerts, alert);
      const sanity = applyProgrammaticSanityChecks(profile, req.body);
      for (const alert of sanity.alerts) pushAlert(generationAlerts, alert);
      integrityCorrections.push(...sanity.corrections);
    };
    enforceResearchIntegrity(originalData);
    // ---- Everything below reads the settled plan: charts, publishers and the channel plan. ----
    const auditInputs: AuditInputs = {
      briefBlock,
      campaignLine: campaignLineFrom({
        advertiser: cleanAdvertiserName || cleanUrl,
        kpis: cleanKpis,
        campaignFocus: campaignFocus || "",
        // The computed footprint and the planner's notes, so the auditor checks claims against
        // where the plan actually runs rather than a bare "DMA (Boston)".
        geography: promptGeography.replace(/\n/g, "; "),
        workingMediaBudget: Number(workingMediaBudget) || 0,
        flightDays: Number(campaignFlightDays) || null,
        targetPersonas: cleanTargetPersonas,
        uploadedPlan: Boolean(selectedPlanOptions?.length),
        rfp: Boolean(rfpAnalysis),
      }),
      // The client's own past campaign data is a source the plan may quote; without it here the
      // number check would flag every figure taken from it as unsupported.
      research: [
        ...researchResults.map((result) => ({ label: result.label, text: result.failed ? "" : result.text, failed: Boolean(result.failed) })),
        ...partnerDossier,
        ...(history?.dossier ? [{ ...history.dossier, failed: false }] : []),
      ],
      planInputs: { workingMediaBudget: Number(originalData.channelStrategy?.mediaPlan?.workingMediaBudget ?? workingMediaBudget) || 0, flightDays: Number(campaignFlightDays) || null },
      // The live array, so alerts raised by the narrative step reach the auditor.
      alerts: generationAlerts,
    };
    const remainingMs = () => RUN_BUDGET_MS - (Date.now() - runStartedAt);

    // Beside the narrative, which does not read it: both are written from the settled plan.
    const personaSummaries = remainingMs() > TIMEOUT_AUDIT_MS
      ? writePersonaSummaries(originalData, auditInputs, quickMode ? PERSONA_SUMMARY_ATTEMPTS.slice(1) : PERSONA_SUMMARY_ATTEMPTS)
        .catch((err: any) => console.warn(`[PERSONA SUMMARIES] Failed; keeping what synthesis wrote (${err?.message || err}).`))
      : Promise.resolve();

    // Publisher Insights' headline and pillars are written by the narrative pass below, not by
    // synthesis: synthesis is the one stage a run cannot survive losing, so it carries as little
    // as it can. A plan whose narrative pass is skipped shows the publisherInsights paragraph.
    delete originalData.publisherHighlights;

    // The narrative is written last, by one writer, with the settled plan in front of it. Skipped
    // (keeping synthesis's draft) only when the run is short of time, so the audit always runs.
    const narrativeAttempts = quickMode ? QUICK_NARRATIVE_ATTEMPTS : NARRATIVE_ATTEMPTS;
    const narrativeReserveMs = quickMode
      ? narrativeAttempts.reduce((sum, attempt) => sum + attempt.timeoutMs, 0)
      : TIMEOUT_NARRATIVE_MS + TIMEOUT_AUDIT_MS;
    if (remainingMs() > narrativeReserveMs) {
      sendEvent("status", { message: "Writing the final plan narrative against the settled charts, channel plan and research..." });
      const narrativeStartedAt = Date.now();
      const narrativeThoughts = thoughtsFor("Narrative writer");
      try {
        const { data, thinkingLevel } = await generateStructuredJsonWithFallback(
          ai,
          {
            systemInstruction: NARRATIVE_SYSTEM_INSTRUCTION,
            input: buildNarrativeInput({
              briefBlock,
              campaign: auditInputs.campaignLine,
              personas: describePersonas(originalData),
              charts: describeCharts(originalData),
              channelPlan: describeChannelPlan(originalData),
              publishers: publishersLine(originalData),
              ledger: ledgerFor(originalData, auditInputs),
              research: `${partner ? `${partnerRulesFor(partner.evidence)}\n\n` : ""}${researchForPrompt(auditInputs.research)}`,
              draft: currentNarrative(originalData),
              planNote: planNarrativeNote(originalData),
            }),
            schema: narrativeSchema,
            onThought: narrativeThoughts.onThought,
          },
          narrativeAttempts,
          (failed, next) => sendEvent("status", { message: `Narrative writing (${failed} reasoning) ran long; retrying with ${next} reasoning...` }),
        );
        const replaced = applyNarrative(originalData, data);
        console.log(`[NARRATIVE] Rewrote ${replaced.length} field(s) at ${thinkingLevel} thinking in ${((Date.now() - narrativeStartedAt) / 1000).toFixed(1)}s.`);
        if (replaced.length === 0) throw new Error("the model returned no usable narrative");
        originalData.narrativeChannelKey = narrativeChannelKey(originalData);
      } catch (err: any) {
        console.warn(`[NARRATIVE] Failed; keeping the synthesis draft (${err?.message || err}).`);
        pushAlert(generationAlerts, { section: "narrative", severity: "flagged", message: `The final narrative pass did not complete (${err?.message || err}), so the narrative is synthesis's draft, written before the charts and channel plan were settled. Check it against them before presenting.` });
      } finally {
        narrativeThoughts.done();
      }
    } else {
      pushAlert(generationAlerts, { section: "narrative", severity: "flagged", message: "The run was short of time, so the final narrative pass was skipped and the narrative is synthesis's draft. Check it against the charts and channel plan before presenting." });
    }
    await personaSummaries; // before the audit, so it reads the text that ships

    // ---- QA: audit (GPT-6 Sol), targeted fixes (Gemini), verify (GPT-6 Sol). ----
    // The scorer is a different model with a different training cutoff, so it has no idea what
    // "now" is. Left unanchored it read current-year figures as future-dated fabrications.
    const auditToday = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
    const stageTimeout = (budget: number) => Math.max(15000, Math.min(budget, remainingMs() - 10000));
    const modelOptions = (effort: OpenAiEffort, budget: number) => ({ model: AUDIT_MODEL, effort, timeoutMs: stageTimeout(budget), today: auditToday, currentYear });

    let audit: NormalizedAudit | null = null;
    let qaBypassed = false;
    if (quickMode) {
      sendEvent("status", { message: "Quick mode: skipping the QA audit. Run QA Audit on the saved plan before sharing it with a client." });
    } else if (remainingMs() > 60000) {
      sendEvent("status", { message: "Auditing the plan evidence, brief fit, cohesion, strategy and client readiness..." });
      const auditThoughts = thoughtsFor("QA auditor");
      try {
        audit = await runAudit(getOpenaiClient(), originalData, auditInputs, { ...modelOptions(AUDIT_EFFORT, TIMEOUT_AUDIT_MS), onThought: auditThoughts.onThought });
      } catch (err: any) {
        console.error("QA audit failed:", err?.message || err);
      } finally {
        auditThoughts.done();
      }
    }
    if (quickMode) {
      qaBypassed = true;
    } else if (!audit) {
      qaBypassed = true;
      console.warn("[QA BYPASS] The QA audit did not run. This profile was NOT independently scored.");
      pushAlert(generationAlerts, { section: "qa", severity: "failed", message: "QA scoring did not run (timed out or failed), so this profile has not been independently scored." });
      sendEvent("status", { message: "QA audit unavailable - delivering the profile unverified. Please review before presenting." });
    }

    let verify: NormalizedVerify | null = null;
    let autoFixesList: Array<{ issue: string; resolution: string }> = [];
    if (audit) {
      const fixable = audit.findings.filter((f) => PROSE_OWNERS.has(f.owner));
      sendEvent("status", { message: "Audit complete" });

      let applied: AppliedPatch[] = [];
      if (fixable.length > 0 && remainingMs() > TIMEOUT_FIX_MS + 30000) {
        sendEvent("status", { message: "Applying adjustments" });
        const fixThoughts = thoughtsFor("Fixer");
        try {
          const fix = await proposeFixes(ai, audit.findings, originalData, auditInputs, stageTimeout(TIMEOUT_FIX_MS), fixThoughts.onThought);
          const result = applyPatches(originalData, fix.patches, audit.findings);
          applied = result.applied;
          autoFixesList = describeAppliedFixes(audit.findings, applied, fix.notes);
          console.log(`[REMEDIATION] Applied ${applied.length} patch(es) across ${autoFixesList.length} finding(s); rejected ${result.rejected.length}.`);
          for (const r of result.rejected) console.log(`[REMEDIATION] Rejected ${r.findingId} ${r.path}: ${r.reason}.`);
        } catch (err: any) {
          console.error("Targeted fixes failed:", err?.message || err);
          pushAlert(generationAlerts, { section: "remediation", severity: "flagged", message: `QA fixes were not applied (${err?.message || err}). The plan is shown as written; review the QA findings before presenting.` });
        } finally {
          fixThoughts.done();
        }
      } else if (fixable.length > 0) {
        pushAlert(generationAlerts, { section: "remediation", severity: "flagged", message: "The run was short of time, so QA fixes were not applied. Review the QA findings before presenting." });
      }

      // Re-scored only when something changed: otherwise the audit's score already describes
      // the plan that ships.
      if (applied.length > 0 && remainingMs() > 45000) {
        sendEvent("status", { message: "Verifying adjustments..." });
        const verifyThoughts = thoughtsFor("QA verifier");
        try {
          verify = await runVerify(getOpenaiClient(), originalData, auditInputs, audit, applied, { ...modelOptions(VERIFY_EFFORT, TIMEOUT_VERIFY_MS), onThought: verifyThoughts.onThought });
        } catch (err: any) {
          console.error("QA verify failed:", err?.message || err);
          pushAlert(generationAlerts, { section: "qa", severity: "flagged", message: `Fixes were applied but not re-verified (${err?.message || err}); the score shown is from before the fixes.` });
        } finally {
          verifyThoughts.done();
        }
      }
    }
    const finalProfile = originalData;

    for (const corr of integrityCorrections) {
      autoFixesList.push({
        issue: "Programmatic metric verification mismatch",
        resolution: corr
      });
    }

    const findings = audit ? mergeFindings(audit, verify) : [];
    const openFlags = openFindingsAsFlags(findings);
    const finalAuditResult = buildAuditResult({ audit, verify, findings, autoFixes: autoFixesList, qaBypassed, quickMode, auditModel: quickMode ? "" : `${AUDIT_MODEL} (${AUDIT_EFFORT})` });

    // Embed the audit results into the final profile
    finalProfile.auditResult = finalAuditResult;

    // Digital Remedy's own historical campaign data heads the registry. It has no public URL, so
    // it carries no link; the UI renders an unlinked entry in the same style as the rest.
    if (!Array.isArray(finalProfile.sources)) finalProfile.sources = [];
    if (!finalProfile.sources.some((src: any) => src?.name === DIGITAL_REMEDY_SOURCE.name)) {
      finalProfile.sources.unshift({ ...DIGITAL_REMEDY_SOURCE });
    }
    // The data partners head the registry: what the client should see first is that the plan
    // rests on named, licensed data. Synthesis may have listed a partner from the web pool too.
    // The research snapshot attachPartnerResearch writes is replaced below with the full one.
    // The landscape may take a few more seconds; charts are an extra and are never waited for.
    const within = <T,>(ms: number, work: Promise<T>, otherwise: T) => Promise.race([work, new Promise<T>((resolve) => setTimeout(() => resolve(otherwise), ms))]);
    const [competitive, partnerCharts] = partner
      ? await Promise.all([within(5000, competitivePromise, null), within<PartnerChart[]>(0, partnerChartsPromise, [])])
      : [null, []];
    if (partner) partner.evidence = withChartFigures(partner.evidence, partnerCharts, partnerDatasets, cleanAdvertiserName, (await currentPartnerProviders()).providers);
    attachPartnerResearch(finalProfile, partner, { competitive, snapshotMaxChars: RESEARCH_SNAPSHOT_MAX_CHARS });

    if (Array.isArray(finalProfile.personas)) {
      const attached = applyPortraits(finalProfile.personas, await portraitsPromise);
      console.log(`[PORTRAITS] ${attached}/${finalProfile.personas.length} headshot casting briefs attached.`);
    }

    // Personas are shown as generated - never padded to four, never relabelled by position.
    const isMediaPlanUploaded = Boolean(selectedPlanOptions && selectedPlanOptions.length > 0);
    for (const alert of checkPersonas(finalProfile, { mediaPlanUploaded: isMediaPlanUploaded })) pushAlert(generationAlerts, alert);
    delete finalProfile.expansionReachPercent;
    // Synthesis's executiveSummary draft has done its job (an audience signal for the channel
    // engine). It was written before the charts and channel plan were settled and nothing
    // rewrites it; the executive brief replaces it after delivery. Kept, it leaked stale claims
    // into the Markdown export and the segment prompt, and showed as an "older summary".
    delete finalProfile.executiveSummary;
    for (const alert of reportChartsNotFound(finalProfile, generationAlerts)) pushAlert(generationAlerts, alert);
    // Last, on the prose as delivered: the audit's fixes can reword a line into a geography claim.
    for (const alert of geoClaimAlerts(finalProfile, geoPlanFacts(geoSnapshot))) pushAlert(generationAlerts, alert);
    // A pin is asked for, never forced in, so the planner is told which ones the writer left out.
    for (const figure of figureUse(finalProfile)?.missedPins ?? []) pushAlert(generationAlerts, { section: "partnerData", severity: "flagged", message: missedPinNotice(figure) });
    finalProfile.generationAlerts = generationAlerts;
    // The footprint as it was sized, frozen with the plan: the Geo Footprint section and reach read
    // this, so a later change to the household data cannot move a saved plan's numbers.
    if (geoSnapshot) finalProfile.geoTargeting = geoSnapshot;
    else delete finalProfile.geoTargeting;

    // The research the plan was built from, kept with the plan so a later audit can check its
    // figures against the dossiers rather than the auditor's memory. Each dossier is capped so
    // the plan stays well inside Firestore's 1MB document limit.
    finalProfile.researchSnapshot = {
      capturedAt: new Date().toISOString(),
      dossiers: [
        ...researchResults.map((result) => ({ label: result.label, failed: Boolean(result.failed), text: result.failed ? "" : result.text.slice(0, RESEARCH_SNAPSHOT_MAX_CHARS) })),
        // Kept so a later audit traces partner figures too. Already scrubbed of other clients' names.
        ...(partner ? [{ label: partner.dossier.label, failed: false, text: partner.dossier.text.slice(0, RESEARCH_SNAPSHOT_MAX_CHARS) }] : []),
        // Kept with the plan so a later manual QA audit traces the same figures.
        ...(history?.dossier ? [{ label: history.dossier.label, failed: false, text: history.dossier.text.slice(0, RESEARCH_SNAPSHOT_MAX_CHARS) }] : []),
      ],
      ...(crawl ? { crawl: { url: crawl.url, ok: crawl.ok, chars: crawl.text.length } } : resume?.crawl ? { crawl: resume.crawl } : {}),
    };

    // Persona headshots are deliberately NOT generated here. Four sequential image calls
    // (45s timeout plus one retry each) could add up to 360s to a request the browser is
    // already blocked on, which on its own overruns Cloud Run's default 300s deadline.
    // The client requests each portrait from /api/generate-persona-avatar in parallel once
    // the profile has rendered, so image latency no longer gates the result.
    sendEvent("status", { message: "Profile complete. Studio persona portraits will render as they finish generating..." });

    // The QA audit and remediation have completed.
    // Scores and individual finding details remain available in the Plan Audit modal.

    for (const alert of generationAlerts) {
      sendEvent("status", { message: `• [${alert.severity === "failed" ? "FAILED" : alert.severity === "not_found" ? "NOT FOUND" : "CHECK"}] ${alert.message}` });
    }

    finalProfile.generationLog = generationLog;
    if (history) finalProfile.pastCampaignsUsed = history.used;

    // Every finished run is saved before it is sent, so a browser tab that crashes, reloads or
    // closes cannot lose a run that took minutes. The browser opens this record and auto-saves
    // edits onto it. A failed save is reported but never blocks delivering the plan.
    let savedPlanId: string | null = null;
    try {
      const storage = await getStorage();
      const advertiserLabel = cleanAdvertiserName || cleanUrl || "Audience";
      const baseTitle = typeof draft?.title === "string" && draft.title.trim() ? draft.title.trim() : `${advertiserLabel} Plan`;
      const planInput = planPayloadFromBody({
        // No "(draft)" suffix: plans auto-save as they are edited, so every plan is as saved as
        // any other, and the history keeps this run as the plan's "original" version.
        title: baseTitle.slice(0, 200),
        advertiserName: cleanAdvertiserName || undefined,
        settingsRevision: draft?.settingsRevision,
        payload: {
          kpis: cleanKpis,
          audienceDescription: audienceDescription || "",
          url: url || "",
          geography,
          geographyConfig: draft?.geographyConfig,
          campaignFocus,
          briefMediaTypes: briefMediaTypeIds,
          briefMediaTypesOnly,
          additionalContext: additionalContext || "",
          targetPersonas: cleanTargetPersonas,
          // Used to find research that fits; not yet read by the planning engine.
          verticals: Array.isArray(draft?.verticals) ? draft.verticals.filter((id: unknown) => typeof id === "string").slice(0, MAX_BRIEF_VERTICALS) : [],
          verticalsSource: draft?.verticalsSource,
          briefTags: normalizeTags(draft?.briefTags),
          budget: draft?.budget,
          campaignLength: draft?.campaignLength,
          planningSettings,
          profile: finalProfile,
          groundingSources: deduplicatedSources,
          autoSavedDraft: true,
        },
      });
      let record: StoredPlan | null = null;
      if (replacePlan) {
        // Replaced only if nobody changed the plan during the run: a run takes minutes, and an edit
        // made meanwhile must not vanish under it. The plan as it was stays in its History.
        try {
          const existing = await storage.getPlan(replacePlan.id);
          if (!existing || existing.archived) throw new Error("it was deleted");
          if (existing.revision !== replacePlan.revision) throw new Error("it was edited while this run was working");
          await checkpointBeforeWrite(storage, existing.id, "regenerate", actorName(req), { existing });
          // The planner's title for the plan stays; everything else is the new run's.
          record = await storage.updatePlan(existing.id, { ...planInput, title: existing.title, actor: actorName(req) }, existing.revision);
          console.log(`[DRAFT] Replaced plan ${record.id} ("${record.title}") with the finished run.`);
        } catch (err: any) {
          console.error(`[DRAFT] Could not replace plan ${replacePlan.id}:`, err?.message || err);
          sendEvent("status", { message: `• [CHECK] The open plan was not replaced (${err instanceof RevisionConflictError ? "it was edited while this run was working" : err?.message || err}), so this run was saved as a new plan. The earlier plan is unchanged.` });
        }
      }
      if (!record) {
        record = await storage.createPlan({ ...planInput, actor: actorName(req) });
        await recordOriginal(storage, record, actorName(req));
        console.log(`[DRAFT] Saved the finished run as plan ${record.id} ("${record.title}").`);
      }
      savedPlanId = record.id;
      // The campaigns the plan was built from stay linked to it, so ScoutAI reads them and their
      // learnings can go to the client. Linking is best effort: the plan is already saved.
      for (const used of history?.used ?? []) {
        try {
          const storage = await getStorage();
          const campaign = await storage.getPerformanceCampaign(used.id);
          if (!campaign || campaign.archived || campaign.linkedPlanIds.includes(record.id)) continue;
          const { files, review, linkedPlanIds, ...details } = campaign;
          await storage.updatePerformanceCampaign(campaign.id, { ...details, files, linkedPlanIds: [...linkedPlanIds, record.id], actor: actorName(req) }, campaign.revision);
        } catch (err: any) {
          console.error(`[DRAFT] Could not link past campaign ${used.id}:`, err?.message || err);
        }
      }
    } catch (err: any) {
      console.error("[DRAFT] Could not auto-save the finished run:", err?.message || err);
      sendEvent("status", { message: `• [CHECK] The plan could not be auto-saved (${err?.message || err}). Save it manually before leaving the page.` });
    }

    // Return structured profile and citations
    logGeneration(true, undefined, { planId: savedPlanId || undefined, ...planBudgetFields(finalProfile) });
    sendEvent("complete", {
      savedPlanId,
      profile: finalProfile,
      groundingSources: deduplicatedSources
    });

  } catch (error: any) {
    console.error("Gemini API Error:", error);
    logGeneration(false);
    sendEvent("error", {
      error: "An error occurred during audience profile generation.",
      details: error.message || error
    });
  } finally {
    clearInterval(keepAlive);
    clearInterval(watchdog);
    res.end();
  }
});

// Global error handler
app.use((err: any, req: any, res: any, next: any) => {
  console.error("[GLOBAL ERROR HANDLER]:", err);
  res.status(err.status || err.statusCode || 500).json({
    error: "Internal Server Error",
    details: err.message || String(err)
  });
});

// Static assets serving (logos, icons, etc.)
app.use("/assets", express.static(path.join(process.cwd(), "assets")));

// Setup development or production build pipeline
async function init() {
  // Booting the Vite dev server in a deployed container is a real hazard: it is far heavier
  // than static serving, and the memory it eats makes an OOM-kill mid-request much more
  // likely - which severs the SSE stream with no error at all. Both npm scripts now set
  // NODE_ENV explicitly; if it is somehow unset we fall back to production whenever a built
  // bundle is present, so `node dist/server.cjs` can never accidentally start Vite.
  const distPath = path.join(process.cwd(), "dist");
  const hasBuiltBundle = fs.existsSync(path.join(distPath, "index.html"));
  const isProduction = process.env.NODE_ENV
    ? process.env.NODE_ENV === "production"
    : hasBuiltBundle;

  if (!process.env.NODE_ENV) {
    console.warn(`[STARTUP] NODE_ENV is not set; inferring ${isProduction ? "production" : "development"} from ${hasBuiltBundle ? "the built bundle in dist/" : "the absence of a built bundle"}.`);
  }

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
    console.log("Vite dev server middleware mounted.");
  } else {
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
    console.log("Static production assets serving from dist.");
  }

  // Warm the shared store during boot so a credential or IAM problem appears in the
  // deploy logs immediately, instead of surfacing as a failed save for the first user.
  try {
    const storage = await getStorage();
    console.log(`[STARTUP] Shared storage ready via the '${storage.name}' driver.`);
    if (storage.name === "local-file" && isProduction) {
      console.error(
        "[STARTUP] WARNING: running in production on the local-file driver. Saved plans will " +
          "NOT be shared between users and will be lost on the next redeploy. Check that Firestore " +
          "is enabled and that the runtime service account has roles/datastore.user.",
      );
    }
  } catch (err) {
    console.error("[STARTUP] Shared storage failed to initialize:", err);
  }

  if (!isAdminPasswordConfigured() && adminEmails().length === 0) {
    console.warn(
      "[STARTUP] Neither ADMIN_PASSWORD nor ADMIN_EMAILS is set, so every signed-in user can change " +
        "global planning settings. Set one to restrict settings edits to administrators.",
    );
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Audience Profile Builder server running on port ${PORT}`);
  });
}

init();
