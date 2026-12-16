# Partner Highlights and Proof: Spec

**Status: decisions settled 2026-12-15. All three phases are built.** For how partner research works today,
see [PARTNER_RESEARCH_GUIDE.md](PARTNER_RESEARCH_GUIDE.md).

Partner research is in a plan to justify its decisions. Today the Data Partners section mostly shows
statistics about the data. This spec covers two changes:

- **Highlights:** the few findings that matter most, drawn in the way that suits each one. They appear
  in the plan and at the top of each dataset in the library.
- **Proof next to each decision:** the partner figure that backs up what a part of the plan says, shown
  beside it, wherever one truly applies.

Both must work with **any** research the team uploads, not only the partners we have now.

- [1. Goals](#1-goals)
- [2. Decisions](#2-decisions)
- [3. Working with any data](#3-working-with-any-data)
- [4. Phase 1: highlights in the library](#4-phase-1-highlights-in-the-library)
- [5. Phase 2: highlights in the plan](#5-phase-2-highlights-in-the-plan)
- [6. Phase 3: proof next to each decision](#6-phase-3-proof-next-to-each-decision)
- [7. Data, routes and code](#7-data-routes-and-code)
- [8. Rules every phase keeps](#8-rules-every-phase-keeps)
- [9. Testing](#9-testing)
- [10. Not included](#10-not-included)

---

## 1. Goals

| Problem today | Goal |
| --- | --- |
| The section leads with how many figures, datasets and partners there are. | It leads with what the data says. |
| Nothing in it connects the data to the plan. | Each highlight says what it means for this plan. |
| A dataset gets a visual only when three or more figures compare fairly. Otherwise there is none. | Every highlight has a visual, even when it rests on one figure. |
| Adding research to a finished plan does not touch the reasons given for each media type. | Each funded media type can show the partner figure behind it. |
| A dataset in the library opens on labels and settings, then up to 120 figures. | It opens on the three to five things worth knowing. |

**How we will know it worked:**
- Most plans with partner research keep their highlights visible to the client.
- Planners keep most highlights and proof as written, rather than hiding or removing them.
- At least one funded media type has proof in most plans where the research covers media habits or
  competitor spend.

## 2. Decisions

### Settled before review

| Decision | Answer |
| --- | --- |
| Do clients see counts of figures, datasets and partners? | No. Planners still see which figures are cited and which are not. |
| Are the evidence check and the audience comparison charts part of this? | No. See [section 10](#10-not-included). |
| May this change the budget? | No. Budget moves stay as they are: proposals a planner ticks. |

### Settled in review (2026-12-15)

| # | Question | Decision |
| --- | --- | --- |
| D1 | Do highlights replace the "What the data shows" charts? | No. The charts stay as their own section, on new and existing plans. |
| D2 | Where can proof appear? | Any part of the plan whose point a figure backs up. It is never forced where it does not fit. |
| D3 | Are highlights and proof visible to clients by default? | Yes. Each has an eye to turn it off before sharing. |
| D4 | Does the section move? | No. It stays above the Executive Summary. |

## 3. Working with any data

This is the main constraint, so it decides the design. Four rules follow from it.

### 3.1 Nothing depends on the partner

No rule or prompt for highlights or proof may mention a partner by name. Everything is decided from
what each approved figure already carries: its sentence, measure, population, geography and period. A
file from a partner we have never seen works the same way.

### 3.2 Every finding has a visual that cannot fail

Each highlight has one lead figure. Code tries the richest visual first and steps down when the
figures do not support it:

| Visual | Used when | Example |
| --- | --- | --- |
| **Comparison bars** | Three or more figures pass today's fair-comparison checks (`partnerCharts.ts`) | Cost, speed and reliability as reasons to choose a provider |
| **Against average** | The finding has an index | "1.25x average", beside the share when the two are paired |
| **Share of 100** | The lead figure is one percentage of people | "45%" with a bar filled to 45% |
| **Big number** | Anything else with a figure | "$4,986,715" or "4.2 out of 5", as the partner wrote it |

So a failed comparison becomes a simpler visual, not an empty space. The big number needs no
calculation, which is why it works for scores, ranks, ranges, dates and measures we have not met.

Competitor spend keeps its own panel. A spend highlight uses the big number.

### 3.3 Words carry no new numbers

The AI writes a headline and a meaning. Neither may state the figure's value: code prints that beside
them. A number may appear in the words only if it describes the group or question and is in the
figure's own sentence, such as "under 35" or "next 12 months".

This keeps the words true when a planner edits the budget or a reviewer corrects a figure.

### 3.4 Showing less is a normal result

A dataset with nothing useful gives no highlights. There is no minimum, and the AI is told that an
empty list is a good answer.

### 3.5 What each kind of data gives

These figures are from the research in our local library and example files.

| Kind of data | Example finding | Visual | Likely proof |
| --- | --- | --- | --- |
| Survey shares and indexes (GWI, Resonate) | 45% of Detroit residents list cost as a top factor in choosing an internet provider | Share of 100, or comparison bars with other answers | Persona, market |
| Media habits (GWI) | 86.8% of manufacturing purchasers watch on-demand TV or streaming on a TV set (125.1 index) | Against average | CTV |
| Competitor spend (MediaRadar) | Competitors put $4,986,715 into AVOD, their largest media type | Big number | CTV |
| Household data (Census) | 95% of households in Troy, MI (48085) own a smartphone | Share of 100, or comparison bars by market | Market |
| Market statistics (Statista) | Nevada's commercial gaming revenue was $15.8B in 2025 | Comparison bars by state | Market, if the plan targets it |
| Anything else | The figure as the partner wrote it | Big number | Only if it clearly fits |

### 3.6 Strong, not just large

A big index can describe very few people. In our Resonate data, Fargo residents planning exterior
renovations index at 305, but they are only 7% of residents. Code marks every figure before the AI
chooses:

- **Share and index together.** When the same finding is reported both ways, code pairs them and shows
  both. In our Resonate dataset all 46 index figures matched a share this way. A pair must match on
  population, geography, period and wording. If two shares fit equally well, neither is paired.
- **Small group:** the paired share is under 10%. It cannot lead a highlight.
- **Near average:** the index is between 90 and 110. It cannot be presented as a difference.
- **Size unknown:** an index with no share. It may lead. Planners see a note that the group's size was
  not reported; clients do not.

The limits 10%, 90 and 110 are starting guesses, kept together as constants.

## 4. Phase 1: highlights in the library

**What the user sees.** "Key highlights" is the first thing in an open dataset, above the labels. Each
highlight has a headline, its visual and the partner's sentence. Clicking one selects its figure in
the list below and opens the source file beside it, as clicking a figure does now.

- **Up to 5 per dataset**, the most useful to a media plan in general. They are not written for any one
  brief.
- **Made after the figures are read**, as a separate step. If it fails, the upload is still saved and
  a **Find highlights** button appears. The same button covers research already in the library.
- **Unreviewed figures are allowed, and marked.** Highlights help a reviewer see what to check first.
  Until its figures are approved, a highlight shows "Not reviewed yet".
- **Rejecting a figure removes it.** If it was the lead, the highlight goes. If it was one bar of a
  comparison, the comparison is checked again and may step down to a simpler visual.
- **People can** reword a headline, reorder, remove, or star any figure to make it a highlight.
  Anyone signed in can, as with reviewing. Changes save with the review.
- **"Read again" and "Find highlights" keep people's work.** Highlights someone starred or reworded
  stay. Only untouched ones are replaced.

Library highlights are internal, like dataset titles. Their words are never copied into a plan.

**Done when:**
- [x] Each dataset in our local library gets sensible highlights, or none, with no code specific to it.
- [x] An upload whose highlight step fails still saves, and the button recovers it.
- [x] Rejecting, correcting and starring figures changes the highlights as described.

## 5. Phase 2: highlights in the plan

### 5.1 What the client sees

**"What the research says"** takes the place of the Data Partners panel's contents:

```
WHAT THE RESEARCH SAYS                                        [GWI logo]

Manufacturing purchasers watch on the big screen
86.8%  ██████████████████████████░░░░   1.25x average
Manufacturing purchasers with an interest in boating, United States
WHAT IT MEANS FOR THE PLAN
Supports leading with CTV, where this audience already watches.     -> CTV

[ highlight 2 ]   [ highlight 3 ]

Sources: GWI, Q3 2025 - Q2 2026, United States. Checked by our team against the partner's data.
```

- **3 to 5 highlights at most**, strongest first. Fewer is fine.
- **The arrow** links to the part of the plan it supports, when there is one.
- **The charts and the competitor panel stay below it**, as they are today.
- **Counts are gone.** What each dataset measured moves into the sources line, opened on click.
- **The opening claim changes.** "The audience, market and competitive figures in this plan are taken
  from GWI" is not true when a plan also uses web research. The sources line says only what is true.

### 5.2 How they are chosen

1. The step runs **after the plan is delivered**, the way the executive brief does now. It reads the
   finished text, after QA has corrected it. See [Timing](#timing).
2. The AI receives the brief, the finished plan, its charts, and the approved figures with the marks from 3.6.
   Figures that are library highlights or pinned are marked too. That is a hint, not a requirement.
3. It returns, for each highlight: a kind, the figures it rests on (lead first), a headline, a meaning,
   and the decision it supports, if any.
4. Code checks each one and drops what fails:
   - every figure is approved and was given to the plan;
   - the words follow 3.3, and go through `scrubForAdvertiser`;
   - the words do not reverse the figure: no dropped "not", and nothing called higher than average
     when its index is below 100;
   - the decision it names is in the plan;
   - no two highlights rest mostly on the same figures;
   - a comparison mostly repeating a visible chart is not drawn again. The highlight keeps its lead
     figure and links to the chart.
5. A failed headline falls back to the partner's own sentence. A failed meaning is left out. Only a
   highlight with no valid figure is dropped.

**Meanings are worded as support, never as cause.** "Supports leading with CTV" is true. "We chose CTV
because of GWI" may not be.

### 5.3 What planners can do

- **Turn off what the client sees**, with the same eye used across the plan: one on the section and one
  on each highlight.
- Reword the headline or meaning, reorder, or remove. Values cannot be edited.
- Use **Find highlights** to run the step again. Reworded and hidden ones are kept.
- See a warning when their own wording has a number that is not in the figures. It does not block them.
- Still open the lists of cited and uncited figures, and pin one. Only planners see these.

### 5.4 Finished and older plans

- **Update research** prepares highlights and proof with the other changes, and the planner picks which
  to keep. They start ticked on a plan that has none, and unticked when they would replace some.
  They are written for the text the planner is about to accept, so the step runs once that is ready.
- **Saving rebuilds them from the library**, so the browser never sets a value.
- **A plan with none** shows its partner logos, sources and existing charts, without the counts.
  Planners also see a **Find highlights** button, or Update research on plans that kept no figures. Nothing is migrated.
- **A correction in the library** reaches a saved plan only when someone updates its research, as now.

### 5.5 Slides and Markdown

The first Data Partners slide shows the top three highlights in place of the counts. A comparison
keeps its own slide, as charts do now. Values are drawn by code, never by an image model. Markdown
exports the same content as text and tables.

**Done when:**
- [x] Every value shown equals an approved figure, on the plan, share link, slides and Markdown.
- [x] A plan with only one usable figure shows one complete highlight.
- [x] A hidden highlight, and any figure only it used, is absent from the share response.
- [x] Existing plans open without errors and keep their charts.
- [x] Generation takes no longer than it does today, in normal and Quick mode. (The step starts after
  the plan is delivered and saved. Run for real in Quick mode only.)
- [x] A failed step leaves a complete plan and a button to try again.
- [x] No highlight draws the same comparison as a visible chart.

## 6. Phase 3: proof next to each decision

### 6.1 What the client sees

A short block beside the decision:

```
CTV / OTT                                                      35%
Supported by MediaRadar: Competitors put more into AVOD than any other media type.
$4,986,715 · Seven-market portfolio
```

Any part of the plan that makes a point can have proof:

| Part of the plan | Example of what proof backs up |
| --- | --- |
| Introduction, audience analysis | Who the audience is |
| Personas | What a persona watches, values or buys |
| Audience segments | Why a segment is worth targeting |
| Demographics, devices, timing, top domains | The point the overview makes |
| Markets | Why a market matters |
| Media types | Why a medium is funded |
| CTV publishers | Why a publisher was chosen |
| Takeaways and recommendations | The claim, or the action it argues for |

Left out: sources, campaign recap and performance learnings, which rest on the client's own data, and
the executive brief, which already cites partner figures.

Media types show their proof on the row itself, without opening the details. A persona shows it inside
the open card, under the summary: on closed cards, the personas without proof looked unfinished.

- **One per item**, such as one persona or one takeaway, with a second behind "More".
- **Not where the text already says it.** If a paragraph cites the figure, proof would repeat it.
- **The same figure backs at most two items**, so one strong number is not stamped across the plan.
- **A decision without proof shows nothing to anyone.** We do not flag gaps in this version.
- **It sits beside the existing reason and never rewrites it.** A planner's own edits are safe.

### 6.2 How it is chosen

Proof comes from the same AI call as the highlights, so the two agree. The AI is given every item that
may have proof, numbered, and returns the item, up to two figures and one sentence. It is told to
leave an item empty rather than force one, and to name the best objection to each figure before judging
whether it fits. The checks in 5.2 apply, plus:

- **It must back up what the item says.** A figure that argues against it is left off, not reworded.
- **It must be about the same thing**, judged by the kind of item:
  - media type: using that medium, or competitor spend on it;
  - publisher: the figure names that publisher;
  - persona or segment: the figure's group matches;
  - market: the figure was measured there;
  - written text: the figure bears on the specific claim, not only its topic.
- **A general fact about the audience is not proof for a media type.** "45% care about cost" does not
  support CTV. It could back a recommendation to lead with price.

Code checks publisher names, markets, repeats and the two-item limit. Whether a figure truly backs up
the point is the AI's judgment, because the wording differs in every dataset. That is the weakest check
here, so it gets the most attention in testing ([section 9](#9-testing)). When unsure, the answer is no
proof.

### 6.3 When the plan changes

Proof is stored with the partner evidence, not inside the item it backs up, so recalculating the budget does
not erase it.

| Change | Result |
| --- | --- |
| Budget or percentages change | Proof stays. Its words never state the plan's numbers. |
| The item is removed or hidden | Its proof is not shown, and is not sent on a share link. |
| It is added back or shown again | Its proof returns. |
| The text a proof backs up is rewritten | The proof is hidden from the client. Planners see "The text changed" and choose to keep or remove it. |
| ScoutAI renames a persona | Its proof follows the new name. |
| A persona's age, gender, income or description changes | The proof is hidden from the client. Planners see "This persona changed" and choose to keep or remove it. Undoing the change brings it back. |
| Something new is added | It has no proof until **Find highlights** is run again. |

Planners can reword or remove each proof, and each has its own eye. One more eye, on the "What the
research says" section, turns off all proof at once.

**Done when:**
- [x] On a plan with media habits or competitor spend data, at least one media type has proof that a
      planner agrees with.
- [ ] A person reads every proof made from the datasets in section 9, and none is off topic. *Read for
      Resonate, MediaRadar and GWI on 2026-12-16. Statista and Census not yet, and no planner has read them.*
- [x] A plan whose research does not back up its points has no proof.
- [x] Hidden proof, and any figure only it used, is absent from the share response.
- [x] Each change in the table above behaves as described.

## 7. Data, routes and code

### Stored on the dataset

```ts
highlights?: Array<{
  id: string;
  factIds: string[];      // the lead figure first
  headline: string;       // empty: the partner's sentence is shown
  compare?: { kind: "index" | "markets" | "shares"; labels: string[] }; // labels in factIds order
  source: "ai" | "person"; // a person's are never replaced
}>;
```

The visual is not stored. It is worked out from the figures each time, so a corrected figure is redrawn.
The field must be in `buildResearchDatasetRecord` and `applyDatasetEdit`, or it is lost on the next save.

### Stored on the plan, in `partnerEvidence`

```ts
highlights?: Array<PartnerHighlight>;
proof?: Array<PartnerProof>;
```

- A **highlight** holds its id, kind, headline, meaning, credit, scope, period, figure values and their
  fact ids, an optional `supports`, and `hidden`. Comparison bars reuse `PartnerChart`.
- A **proof** holds its id, its target, one sentence, up to two figures, credit, and `hidden`.
- A **target** is `{ section, item?, text? }`. `section` is the plan's existing section key. `item` is a
  channel id, `publisherKey(name)`, a segment's or market's id, or a persona's name in lower case. `text` is a short
  fingerprint of the written text it backs up, which is how a rewrite is noticed. Takeaways have no id,
  so they are found by that fingerprint.

Values are copied onto the plan, so a saved plan does not change when the library does. Together they
should add about 20 KB at most.

### Routes

| Route | Change |
| --- | --- |
| `POST /api/research/datasets` | Finds highlights after reading |
| `POST /api/research/datasets/:id/highlights` | **New.** Finds highlights for a stored dataset. Uses the revision check |
| `PUT /api/research/datasets/:id` | Saves edited highlights |
| `POST /api/plans/:id/partner-highlights` | **New.** Returns checked highlights and proof for a saved plan. Saves nothing; the browser adds them and auto-save writes them, as with publisher reasons |
| `POST /api/plans/:id/partner-research/preview` | Also returns highlights and proof |
| `POST /api/plans/:id/partner-research/apply` | Rebuilds and saves the ones kept |

### Code

| File | What |
| --- | --- |
| `src/research/partnerHighlights.ts` | **New.** Pairing, marks, choosing the visual, prompts, checks. Pure, used by server and browser |
| `src/research/partnerProof.ts` | **New.** The items that may have proof, proof checks, which proof to show |
| `partnerCharts.ts` | Shares its comparison checks. No rules loosened |
| `citedFigures.ts` | Counts figures used by visible highlights and proof as cited |
| `partnerShare.ts` | Drops hidden highlights, and proof that is hidden, out of date, or whose item is not shown |
| `partnerReinforcement.ts` | `attachPartnerResearch` carries the new fields |
| `partnerSections.ts` | Adds a key to hide all proof. Existing keys keep working |
| `partnerSlides.ts`, `markdownExporter.ts` | The new content |
| `src/assistant/profileOps.ts` | A renamed persona keeps its proof, and undo renames it back |
| `server.ts` | The AI calls and routes |
| `src/components/` | `HighlightCard`, shared by the library and the plan; `ProofLine`, shared by every place it appears |

### Timing

The step is its own request, sent once the plan is delivered and saved and its segments have arrived (proof
can back up a segment), like the executive brief. So it
adds nothing to the generation time limit, works the same in Quick mode, and reads the final text. The
cost is one more AI call per plan.

The plan opens first, and highlights appear shortly after. If the tab is closed before then, the plan
is complete without them and **Find highlights** adds them.

The QA audit finishes before highlights exist, so it does not read them. The checks in this spec are
what protect them.

## 8. Rules every phase keeps

1. Only approved figures reach a plan, and code supplies every value.
2. Another client is never named. Every new client-facing field goes through `scrubForAdvertiser`.
3. Marks, notes and hidden items are internal, and are dropped in `partnerShare.ts`.
4. Every plan write uses the revision check, and is checkpointed first.
5. Nothing here can fail a generation or an upload.
6. No new npm packages.
7. Renamed buttons and changed steps are updated in the Help guide in the same phase.
8. New actions are added to the usage log per [ANALYTICS.md](ANALYTICS.md).

## 9. Testing

**Unit tests use the shape of the data, not the partner.** One small set of figures for each:

- shares and indexes that pair, and ones that are ambiguous;
- an index with no share;
- competitor spend;
- one measure across markets;
- household data by ZIP code;
- a single figure;
- figures that are not one plain number: "4.2 out of 5", "25-34%", "#3", "-12%";
- an unknown partner, with every figure marked "other".

Each must end in a valid highlight or none, never an error or an empty visual.

**Then real files**, read by a person. For every highlight and proof, ask: is it true, does it matter,
and does it support what it is attached to?

| Data | Where from |
| --- | --- |
| Resonate, MediaRadar, Statista | Already in the local library |
| GWI, Census | `assets/example-research-data/`. These need a real upload |

The local OpenAI key works as of 2026-12-15, including reading an uploaded file, so every dataset above
can be tested on the development machine.

**Build order:** 1, 2, 3. The library comes first because it proves the approach on every kind of data
before any client sees it. Phases 2 and 3 share an AI call, so phase 2 builds the call and phase 3 adds
proof to it.

## 10. Not included

- **An evidence check** listing which decisions are supported, unsupported or contradicted.
- **Comparing several audiences in one chart.** A dataset about three groups still works: each finding
  names its group.
- **Choosing the visual by hand.** Planners can remove a highlight, not change its kind.
- **Rewriting the reason for each media type.** Proof sits beside it.
- **Highlights in the executive brief.** It can cite partner figures already.
- **Feeding highlights back into the media mix.**
