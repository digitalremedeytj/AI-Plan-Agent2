# Partner Research: Technical Guide

How licensed partner research (GWI, Resonate, MediaRadar, Statista, Census) gets from a file into a
client's plan, and the rules that keep it trustworthy. This describes the feature as it works now.

- For **why** it works this way and the decisions behind it: [PARTNER_RESEARCH_V2_SPEC.md](PARTNER_RESEARCH_V2_SPEC.md).
- For **how to use it**: the in-app guide, menu -> Help -> Partner Research.

## The flow

```
files -> read into facts (OpenAI) -> a person approves -> labels -> chosen for a plan
                                                                        |
                          buildPartnerDossier: the figures that fit, pins first
                                                                        |
         text that cites them | Data Partners panel | charts | competitive landscape
                                                                        |
                     withoutInternalResearch: what a share link may carry
```

## Rules to keep

1. **The model never supplies a number.** It picks facts and writes words. Code reads every charted
   or tabled value from an approved figure.
2. **Only approved figures reach a plan.** Pending and rejected ones never do.
3. **Another client is never named.** `scrubForAdvertiser` removes the name a dataset was prepared
   for from every figure, credit, market and period. The plan's own advertiser is kept.
4. **Labels, freshness, pins, reviewer notes and uncited figures are internal.** Any new internal
   field on a plan's profile must be dropped in `src/research/partnerShare.ts`.
5. **Research is suggested, never ticked for the planner**, except the advertiser's own.
6. **Budget moves are proposals.** They start unticked and must cite approved figures.
7. **Original files are licensed.** They are read only through the authenticated route.
8. **Rejecting a figure or removing a dataset does not change saved plans.** It only stops new use.

## Where the code is

| Module (`src/research/`) | Does |
| --- | --- |
| `partnerData.ts` | Types, upload reading rules, review edits, the Partner Data dossier, credits, name removal, pins |
| `datasetLabels.ts` | Who research is for, verticals, tags, suggestions, library filters |
| `factReview.ts` | "Look closely" warnings, finding a figure in its file, merging a second reading |
| `factRelevance.ts` | Ranks figures by the brief, shares the room between datasets |
| `libraryHealth.ts` | When data ends, age limits, the Coverage table, the brief's "no research" message |
| `citedFigures.ts` | Which partner figures the plan on screen cites, and where |
| `partnerCharts.ts` | "What the data shows": the checks that make a chart a fair comparison |
| `partnerHighlights.ts` | The library's key highlights: which figures, which visual, and the checks on the words |
| `partnerReinforcement.ts` | Adding research to a finished plan: text, budget moves, competitive landscape |
| `partnerShare.ts` | What a share link may carry |
| `partnerSections.ts` | The keys of the sections a planner can hide |
| `planHighlights.ts` | What the research says on a plan: the choice, the meaning, what it supports, and the checks |
| `partnerProof.ts` | Proof beside a part of the plan: which parts may have it, the checks, and where it still belongs |
| `partnerSlides.ts` | Which slides a plan has, and their file names |

Screens are in `src/components/`:

- **Library:** `ResearchLibraryModal`, `KeyHighlights` and its `HighlightCard`, `SuggestLabelsPanel`, `DatasetLabelFields`, `CoveragePanel`,
  `FigureSourcePanel`, `FreshnessBadge`.
- **Choosing research:** `PartnerResearchPicker`, `FigurePreview`, `useBriefLabels`.
- **On the plan:** `AddPartnerResearchModal`, `DataPartnersPanel` and its `PlanHighlights`, `ProofLine`, `PartnerChartsPanel`,
  `CompetitiveLandscapePanel`, and the slides in `DataPartnersSlides`. A persona's proof is on its slide in
  `PersonaSlides`. Both open in the shared `SlideExportModal`.
- **Settings:** `VerticalsSettings`.

Routes and the generation step are in `server.ts`. Opening a source file for review is in
`src/server/researchSource.ts`.

## How each step works

### Upload and review

- Up to 5 files of 20 MB each are read together in one OpenAI call (`runResearchExtraction`), which
  returns at most 120 facts. Duplicate files are skipped.
- Every fact starts as pending. `figureWarnings` marks the doubtful ones with plain rules, not AI:
  the number is not in the spreadsheet, two figures disagree, the measure does not fit the number,
  it came from a write-up, or it has no period or geography.
- "Approve all clear figures" skips the marked ones.
- "Read again" adds missed figures. It never changes a decision or brings back a rejected figure.

### Key highlights

- After the figures are read, Gemini picks up to 5 worth knowing and writes a headline for each
  (`findHighlights` in `server.ts`). If that fails the upload is still saved, and **Find highlights**
  tries again.
- Only the choice, the words and any chart labels are stored. `viewHighlight` works out the visual from
  the figures each time, so correcting or rejecting a figure changes the highlight at once. It steps
  down: a comparison, then an index against average, then a percentage, then the figure as written.
- A headline that states a value, drops a "not", or claims a ranking or comparison its figures do not
  show is replaced by the partner's own sentence (`headlineProblem`). When a person writes one, they
  get a warning instead.
- A share and an index of the same finding are shown together (`pairFigures`). When two match equally
  well, neither is used.
- An index about under 10% of the group cannot lead, and 90 to 110 is not shown as a difference. Both
  limits are starting guesses at the top of the file.
- No rule or prompt may name a partner, so research from a new one works the same way.
- They are internal: never copy their words to a plan.

### What the research says (on a plan)

- The browser asks for highlights once the new plan has been saved (`requestPlanHighlights` in
  `App.tsx`), so they add nothing to the run. **Find highlights** sends the same request, and Update
  research prepares them with its other changes.
- Gemini gets the finished plan and the approved figures given to it, and returns figure and plan
  references with a headline and a meaning. `normalizePlanHighlights` checks them and code fills in
  every value. Fewer than three, or none, is a normal result.
- Unlike the library's, these store their values, so correcting a figure reaches a saved plan only
  when its research is updated. `rebuildHighlights` ignores any value the browser sends.
- Whether a meaning still holds is checked when the plan is shown (`supportProblem`). If the media
  type or persona it supports is gone, clients see the finding without the meaning.
- It takes about a minute at medium thinking. If that times out, a low-thinking try answers in seconds
  (`PLAN_HIGHLIGHT_ATTEMPTS`); it is more likely to overstate, which is why it is not first.
- `mergePlanHighlights` keeps the ones a planner reworded or hid when new ones are found.
- `clientHighlights` is the only list a client should be shown: the share link, slides, Markdown and
  cited figures all use it.

### Proof beside each decision

- The same AI call returns proof (`PROOF_INSTRUCTION`, `normalizeProof`). `proofPlaces` lists every part
  of the plan that may have one, and is the only place to add another kind. Most checks are by kind:
  a publisher's figure must name it, and a market's must have been measured there.
- Values are copied onto `partnerEvidence.proof`. Where each one belongs is worked out every time the
  plan is read (`placeProof`), from the item's id and a fingerprint of what it says. So an item that is
  removed takes its proof with it and brings it back, and reworded text holds its proof back from
  clients until a planner keeps it.
- `placeProof(profile, "client")` is the only list a client should be shown. `PARTNER_PROOF_SECTION` in
  `hiddenSections` turns all of it off.
- Anything that renames a persona must call `renamePersonaInEvidence`, as ScoutAI's edits do.
- A share under 40% has to be worded as "some", and a figure for several markets is never "the target
  markets". When the AI gets that wrong, the partner's own sentence is shown.
- Whether a figure truly backs up a point is the AI's judgment. Read real results after changing the prompt.

### Labels and suggestions

- Each dataset has an audience (`advertiser`, `vertical` or `any`), up to 5 verticals and up to 8
  tags. Nothing is suggested until a person confirms the labels.
- A suggestion needs the subject or market to fit. A shared vertical alone only lists the research
  under "More in ...".
- When a dataset has subject tags, they decide the match and its free-text topic is ignored.
- The brief's own vertical (up to 2) and subject tags are saved on the plan payload as `verticals`,
  `verticalsSource` and `briefTags`. The share route removes all three.

### Choosing the figures

`buildPartnerDossier` has a fixed amount of room. Pins go in first (up to 5), then figures ranked by
how close they are to the brief. What did not fit is reported to the planner. The same function
runs for the preview, a new plan and an update, so the preview is close to the result.

### What the plan keeps

`profile.partnerEvidence` is client-safe by construction. It holds providers, datasets, `figures`
(everything the plan was given), `pinned`, `competitive`, `charts` and `allocationChanges`.

**Cited figures are worked out from the plan on screen and never stored.** `figureUse` matches
numbers in the visible text to the plan's figures, so the list follows edits and hidden sections. Rows
in the competitive landscape, points on visible charts, visible highlights and visible proof count as cited. Only
planners see the list.

### Charts

1. `chartsInput` lists the usable figures. Competitor spend is left out, since it has its own panel.
2. The model groups them and writes a title and labels.
3. `normalizeCharts` keeps only fair comparisons: the same dataset, measure, unit, period and group,
   plus the same place and question (or, for a market chart, the same wording in each place).
4. A label must match its own figure and keep any "not". A title that fails becomes the chart
   type's name.
5. Fewer than 3 points means no chart. At most 3 charts are kept. **No charts is a normal result.**

Charts sent back from the browser are rebuilt from the library by `verifyCharts`, so a changed value
is ignored. `refreshCharts` keeps the planner's titles, order and hiding when research is updated.

In generation, charts are built beside the other work and **never waited for**. The competitive
landscape gets up to 5 more seconds at the end.

### Share links

`withoutHiddenClientSections` in `server.ts` calls `withoutInternalResearch` after everything else
is removed. It drops the research text, internal notices and pins, sends only the cited figures, and
leaves out hidden charts, highlights, proof and sections. With the Data Partners panel hidden, only the credits that
other charts need are kept.

## API

All routes need a session. Writes use a revision check and answer 409 when someone else saved first.

| Route | Does |
| --- | --- |
| `GET`, `PUT /api/research/providers` | Partner logos and descriptions. `PUT` is for admins and editors |
| `GET`, `PUT /api/research/verticals` | The vertical list. `PUT` is for admins and editors |
| `GET /api/research/plan-verticals` | Recent plans per vertical, for Coverage |
| `POST /api/research/suggest-labels` | Proposes labels for unlabeled research. Saves nothing |
| `POST /api/research/suggest-brief-labels` | Proposes a brief's vertical and tags |
| `GET`, `POST /api/research/datasets` | Lists the library; uploads and reads files |
| `GET`, `PUT /api/research/datasets/:id` | One dataset with its facts; saves a review |
| `POST /api/research/datasets/:id/reread` | Reads the stored files again |
| `POST /api/research/datasets/:id/highlights` | Finds key highlights again, keeping the ones people chose or reworded |
| `POST /api/research/datasets/:id/archive` | Removes it from the library (soft delete) |
| `GET /api/research/datasets/:id/checks` | Figures whose number is not in their spreadsheet |
| `GET /api/research/datasets/:id/files/:fileId` | The original file |
| `GET /api/research/datasets/:id/files/:fileId/view` | The part of a file around a figure |
| `POST /api/research/preview-selection` | Which figures would be used, for the chosen research and pins |
| `POST /api/plans/:id/partner-highlights` | Finds what the research says about a plan, and the proof beside its decisions. Saves nothing |
| `POST /api/plans/:id/partner-research/preview` | Prepares changes to a finished plan. Saves nothing |
| `POST /api/plans/:id/partner-research/apply` | Saves what the planner kept, after a checkpoint |

## Storage

| Where | What |
| --- | --- |
| `research_datasets/{id}` | One record per upload, with its facts. Limited to 800 KB |
| `partner_providers/current` | Partner logos and descriptions |
| `partner_providers/verticals` | The vertical list |
| Storage bucket, `research/` prefix | The original files |

In development these are under `data/store/research/` and `data/store/research-files/`.

**Adding a field to a dataset:** `buildResearchDatasetRecord` and `applyDatasetEdit` list every field
by name. One missing from either is dropped on the next save.

## Changing something

- **Renaming a button or changing a step** means updating the guide in `src/components/help/`.
- **Adding a section to the plan** needs a key in `partnerSections.ts`, hiding on the plan, share
  link, slides and Markdown (`src/utils/markdownExporter.ts`), and a place in `figureUse` if it
  shows figures.
- **Age limits** are `STALE_AFTER_MONTHS` in `libraryHealth.ts`.
- **Tests** sit beside each module. Run one with `npx tsx --test src/research/partnerCharts.test.ts`.
