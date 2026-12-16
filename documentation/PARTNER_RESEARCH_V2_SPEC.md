# Partner Research v2: Spec

**Status: approved and built 2026-12-15.** This is the record of what was decided and why. For how it
works now, see [PARTNER_RESEARCH_GUIDE.md](PARTNER_RESEARCH_GUIDE.md). Boxes still unticked below have
no recorded check; they are listed in [HANDOFF_PARTNER_RESEARCH.md](HANDOFF_PARTNER_RESEARCH.md).

One rule was settled while building phase 1: when a dataset has subject tags, they decide its topic
match and the free-text topic is ignored ("Commercial gaming" was matching video game brands).

Partner research turns licensed files (GWI, Resonate, MediaRadar, Statista, Census) into figures a
person approves, and plans cite those figures with the partner's name on them. This spec covers
making the right research easy to find, making plans use it visibly, and making it less work to
review.

- [1. Goals](#1-goals)
- [2. Decisions](#2-decisions)
- [3. Phase 0: what share links send](#3-phase-0-what-share-links-send)
- [4. Phase 1: labels, filters and suggestions](#4-phase-1-labels-filters-and-suggestions)
- [5. Phase 2: show what the plan cites, and pin figures](#5-phase-2-show-what-the-plan-cites-and-pin-figures)
- [6. Phase 3: client-ready visuals](#6-phase-3-client-ready-visuals)
- [7. Phase 4: faster review](#7-phase-4-faster-review)
- [8. Phase 5: freshness and gaps](#8-phase-5-freshness-and-gaps)
- [9. Rules every phase keeps](#9-rules-every-phase-keeps)
- [10. Build order](#10-build-order)
- [11. Not included](#11-not-included)

---

## 1. Goals

| Problem today | Goal |
| --- | --- |
| Suggestions match loose words or a shared market. A Sephora brief was offered fiber ad spend; a Razer brief was offered casino revenue as "Same category: Commercial gaming". | Every suggestion has a reason a planner agrees with. No good match means no suggestion. |
| Nothing says whether a dataset suits one advertiser or many. | Each dataset says who it is for. |
| The only way to narrow the library is one search box. | Filter by vertical, tag, partner, market and who it is for. |
| "Verified data points used in this plan" counts the figures given to the model, not the ones cited. | Count and list the figures the plan actually cites. |
| Partner data appears mostly as sentences. | It also appears as charts a client remembers. |
| Reviewing up to 120 figures means opening the file separately, so "Approve all" is tempting. | The source is beside the figure, and the risky figures come first. |

**How we will know it worked.** These come from the usage log and saved plans:
- Share of suggestions that planners tick.
- Share of new plans that use partner research.
- Partner figures cited per plan.
- Time from upload to first approval.

## 2. Decisions

### Settled

| Decision | Answer |
| --- | --- |
| Is same-vertical research pre-ticked? | No. It is only suggested. |
| Where does gambling go? | Under Media & Entertainment, not its own vertical. |
| May one client's research inform another's plan? | Yes, internally. The first client is never named. |
| May partner data change the budget? | Only as a proposal the planner ticks. |

### Settled in review (2026-12-15)

| # | Question | Decision |
| --- | --- | --- |
| D1 | Is the advertiser's **own** approved research pre-ticked? | Yes. "Suggested only" applies to everyone else's. |
| D2 | Can a planner use "This advertiser only" research on another advertiser's plan? | Yes, but it is hidden by default. They must untick **"Hide research made for one advertiser only"** to see it. |
| D3 | How many verticals? | Up to 5 on a dataset, up to 2 on a brief. |
| D4 | Who can edit? | Labels: anyone signed in. The vertical list: admins and editors. |
| D5 | Do clients see verticals or tags? | No. They are internal, and a tag could name a client. |
| D6 | Does the brief's vertical affect the media mix? | Not yet. See [section 11](#11-not-included). |
| D7 | Do tags count toward suggestions? | Yes, and the AI suggests tags for every dataset and for the brief. |

---

## 3. Phase 0: what share links send

Found while writing this spec. It is small, and later phases add more data to the plan, so it
should go first.

`GET /api/share/plan` returns nearly the whole saved profile. The page does not display all of it,
but anyone with the link can read it in the browser's developer tools. That includes:

- **`researchSnapshot`**: the research text, including every licensed partner figure given to the
  model, whether or not the plan cites it.
- **`generationAlerts`**: internal notices. The "No approved figures yet in ..." notice quotes the
  dataset's **internal title, which can name another client**.
- **`partnerEvidence`**, even when the planner has hidden the Data Partners or competitive section.

**Change:** `withoutHiddenClientSections` in `server.ts` also removes:
- `researchSnapshot` and `generationAlerts`, always.
- `partnerEvidence.competitive` when the competitive section is hidden.
- Most of `partnerEvidence` when Data Partners is hidden. Keep the provider and dataset credits that
  chart badges need, since those charts are still shown.

Also change the "No approved figures" notice to name the partner, not the title.

**Done when**
- [x] A share response for a plan with partner research contains no research text, internal notices
      or dataset titles.
- [x] Hidden partner sections are absent from the response, not just the page.
- [ ] The share page looks the same as before, including chart badges.

---

## 4. Phase 1: labels, filters and suggestions

### 4.1 Who a dataset is for

| Label | Stored as | Meaning | Suggested to |
| --- | --- | --- | --- |
| **This advertiser only** | `advertiser` | Built around one advertiser | Nobody else |
| **Same vertical** | `vertical` | Useful to others in its verticals | Briefs sharing a vertical |
| **Any advertiser** | `any` | Broadly useful, such as Census data | Any brief it fits on market or topic |

**Defaults on upload**
- With a "Prepared for" name: **This advertiser only**. The uploader widens it deliberately.
- Without one: the AI proposes **Same vertical** or **Any advertiser**.

"This advertiser only" needs a "Prepared for" name; the form asks for one if it is missing.

### 4.2 Verticals

The starting list, with the note the AI gets for the ones that overlap:

| Vertical | Note for the AI |
| --- | --- |
| Automotive | |
| Media & Entertainment | Includes streaming, sports, video games, casinos and gambling |
| Healthcare & Medical | Care, pharma and medical devices. Gyms and supplements are Fitness & Wellness |
| eCommerce | Sells mainly online |
| Professional Services | Legal, accounting, consulting, staffing |
| Home Services & Trades | HVAC, plumbing, roofing, remodeling |
| Technology & Software | Not internet or phone providers, which are Telecommunications |
| Education | |
| Retail | Sells mainly through stores. Use with eCommerce when it is both |
| CPG | The brand that makes the product, not the store that sells it |
| Finance / Banking | Includes insurance |
| Real Estate | |
| Non-Profit & Charities | |
| Travel & Tourism | |
| Manufacturing & Industrial | |
| Fitness & Wellness | |
| Political | Campaigns, causes and ballot measures |
| Government | Public agencies and programs |
| Telecommunications | Internet, fiber, wireless and cable providers |
| QSR | Quick-service and fast-casual restaurants |
| Other | Nothing else fits |

- **"Other" never matches "Other".** Two unrelated leftovers are not a match.
- **Each vertical has a fixed id** (`media-entertainment`), so renaming one does not break labels.
- **Verticals are retired, not deleted.** A retired one stays on old datasets but cannot be chosen.
- Admins and editors manage the list in **Settings -> Data Partners**.

### 4.3 Tags and topic

- **Tags** are free text with autocomplete from tags already in use. Up to 8 per dataset, saved in
  lower case so "Media Habits" and "media habits" are one tag.
- **Starter tags:** competitive spend, media habits, demographics, purchase behavior, life stage,
  values & motivations, market size, internet & devices, gambling.
- **The AI suggests tags** for every upload, and for existing datasets through "Suggest labels".
  It prefers tags already in use, so the list does not fill with near-duplicates.
- **Two kinds of tag.** A tag naming a *subject* ("gambling", "home internet") can earn a
  suggestion. A tag naming a *kind of data* ("competitive spend", "media habits") cannot on its
  own, because every brief wants those. It is for filtering and for the coverage view. The starter
  tags other than "gambling" are kinds of data.
- **Topic** is today's `category` field, relabeled. It stays free text ("Home internet / fiber")
  and gives the specific subject within a vertical.

### 4.4 The brief's vertical

A new **Vertical** field in the brief, up to 2, filled in this order:

1. The planner's own choice. Nothing overwrites it.
2. The verticals on this advertiser's most recent plan.
3. The AI's suggestion from the advertiser name, website address and audience description. This is
   one short, low-cost call once those are filled in. It shows as "Suggested" until confirmed or
   changed.

The same call picks **subject tags** for the brief from the tags already in the library. That is how
a "casino" brief matches research tagged "gambling" without sharing a word. They show as removable
chips under the vertical.

If the AI call fails or is slow, the field stays empty and generation is never held up.

The vertical is saved with the plan. It has to be added everywhere a brief field travels: the
browser's plan payload, the finished-run save in `/api/generate-profile`, reopening a plan and
cloning one. Missing any of these loses it silently.

### 4.5 Suggestion rules

These replace `suggestDatasets` in `src/research/partnerReinforcement.ts`. A dataset must have
approved figures, belong to another advertiser (or none) and not be archived.

| The dataset is | Suggested when | Otherwise |
| --- | --- | --- |
| This advertiser only | Never | In the library, with its label |
| Same vertical | It shares a vertical **and** a subject tag, topic word or market with the brief | Same vertical only: listed under a collapsed "More in Telecommunications" |
| Any advertiser | It shares a subject tag, topic word or market with the brief | In the library |
| Not labeled yet | Never | In the library, marked "Needs labels" |

- **Why a vertical alone is not enough:** Media & Entertainment now covers both streaming and
  casinos, so a streaming brief would otherwise be offered casino revenue.
- **A shared market never suggests "Same vertical" data on its own.** It does for "Any advertiser"
  data, where the market is often the point: Boston Census data suits any Boston plan.
- **Order:** subject tags first, then topic words, then market matches, then newest. At most 3.
- **Each suggestion says why:** "Telecommunications · covers Boston · also about internet providers".

**Expected results, which become tests** (assuming the datasets are labeled as in 4.7):

| Brief | Today | After |
| --- | --- | --- |
| Sephora (Retail), Boston and Detroit | Both fiber datasets | Nothing |
| Razer (Technology), gaming laptops | Casino revenue | Nothing |
| Peloton (Fitness & Wellness) | Both fiber datasets | Nothing |
| A regional fiber provider (Telecommunications), Boston | Both fiber datasets | Both, **if** they are widened to "Same vertical" |
| A casino (Media & Entertainment) | Casino revenue | Casino revenue |
| A streaming service (Media & Entertainment) | Nothing | Casino revenue only under "More in Media & Entertainment" |

### 4.6 Screens

**Library**
- Filters above the list: who it is for, vertical, tag, partner, market, and status (to review,
  needs labels, could not be read). Filters combine, and each option shows its count.
- A "Good for this advertiser" switch when the library is opened from a brief.
- Each row shows who it is for and its verticals. Tags appear when it is open.
- Label fields sit at the top of the review page, with AI suggestions marked until saved.

**Brief** (the same picker is used by "Add Partner Research")

```
Partner research                              [1 in use]  Library
 [x] Resonate  Home internet audience · 119 approved figures

 Suggested for this brief
 [ ] MediaRadar  Fiber competitor ad spend · for Gateway Fiber
     Telecommunications · covers Boston

 > More in Telecommunications (2)
 > Other research in the library (7)      [vertical v] [tag v] [search]
   [x] Hide research made for one advertiser only (3)
```

Research made for one other advertiser is hidden here until the planner unticks "Hide research made
for one advertiser only", which shows how many are hidden. Anything already ticked stays visible.
The library itself always lists everything, so it can be labeled and reviewed.

### 4.7 Labeling what is already there

Existing datasets have no labels, so they stop being suggested until someone adds them.

- **Datasets with a "Prepared for" name** are read as "This advertiser only". The rest show "Needs
  labels".
- **A "Suggest labels" button** in the library labels them all in one AI call, reading only titles,
  topics and descriptions. A person confirms each before it is saved.

Expected labels for the local library. Production may hold more:

| Dataset | Who it is for | Vertical | Tags |
| --- | --- | --- | --- |
| Home internet audience insights (Resonate) | Reviewer decides: this advertiser or same vertical | Telecommunications | life stage, internet & devices |
| Fiber competitor ad spend (MediaRadar) | Reviewer decides, as above | Telecommunications | competitive spend |
| Commercial gaming revenue by state (Statista) | Same vertical | Media & Entertainment | gambling, market size |

### 4.8 Data and API

```ts
// On ResearchDatasetSummary and ResearchDataset. Optional: older records lack them.
audience?: "advertiser" | "vertical" | "any";
verticals?: string[];   // ids, up to 5
tags?: string[];        // lower case, up to 8
labelsConfirmedBy?: string;
labelsConfirmedAt?: string;

// On the plan payload, beside campaignFocus
verticals?: string[];   // ids, up to 2
verticalsSource?: "planner" | "advertiser" | "suggested";
briefTags?: string[];   // subject tags

// New record, stored and versioned the way partner_providers is
interface VerticalList { revision: number; verticals: Array<{ id: string; name: string; hint: string; retired?: boolean }> }
```

| Route | Who | Does |
| --- | --- | --- |
| `GET /api/research/verticals` | Anyone signed in | The list |
| `PUT /api/research/verticals` | Admins, editors | Saves it, with the revision check |
| `POST /api/research/suggest-labels` | Anyone signed in | Proposes labels; saves nothing |
| `POST /api/research/suggest-brief-labels` | Anyone signed in | Proposes a brief's vertical and subject tags |
| `POST`, `PUT /api/research/datasets` | As today | Also accept the label fields |

**Watch for:** `buildResearchDatasetRecord` and `applyDatasetEdit` list every field by name. A
field not added to both is dropped on the next save. The upload reader (`extractionInstructions`,
`normalizeExtraction`) also needs to return the proposed labels.

### 4.9 Done when
- [x] Every row of the 4.5 table passes as a test.
- [x] A label survives an edit, an archive and a conflicting save.
- [x] Renaming a vertical updates it everywhere; retiring one breaks nothing.
- [ ] The brief's vertical survives generate, reload, regenerate and clone.
- [x] Verticals and tags never appear in a share response or export.

---

## 5. Phase 2: show what the plan cites, and pin figures

### 5.1 Cited figures

**What planners see:** a "Partner figures in this plan" list. Each figure shows its partner and
where it appears ("Key takeaways", "Household income chart"), with a link to that place. A second
group lists figures the plan was given but does not cite.

**What clients see:** "14 partner figures cited across this plan", replacing "verified data points",
plus the cited figures in an expandable list.

**How it works**
- Save the figures the plan was given with the plan, with other clients' names already removed:
  `partnerEvidence.figures`.
- A pure function finds where they appear. It reuses the number check in `src/qa/claimLedger.ts`,
  which already matches a figure by value, unit and surrounding words, and adds the charts.
- **It runs when the plan is shown, not once at generation**, so the count stays right after edits.
- A number alone is not proof: "37%" could come from anywhere. A match needs the partner named
  nearby or enough shared wording. When unsure, it is not counted.
- The executive brief is checked too, since clients read it first.
- **On share links, only cited figures are sent.** Uncited ones are licensed data the client was
  not shown.

Older plans have no saved figures, so they keep today's wording until their research is updated.

### 5.2 Pinned figures

A planner can pin **up to 5** approved figures that the plan should use.

- **Where:** a "Preview figures" step in the picker shows what is expected to be used and what will
  be left out. Pin from either list.
- **Pinned figures are always given to the model**, ahead of the relevance ranking, and the writer
  is told to use each one where it fits.
- **The model can still miss one.** The plan is checked afterwards, and a missed pin raises a notice:
  "Pinned but not used: 74% of Boston households are under contract". It is never forced in.
- **The preview is an estimate.** Generation also ranks on the audience definition, which is written
  after the run starts. Pins are guaranteed to be included; the rest may shift slightly.
- Pins are saved on the plan, so regenerating keeps them. A pin whose figure is later rejected is
  dropped with a notice.

The preview uses no AI: `POST /api/research/preview-selection` runs the existing selection code.

**As built**
- The competitive landscape panel counts as citing the figures its rows were read from.
- Text or charts in a section hidden from the client, a hidden persona, or channel text a planner
  replaced do not count, so the planner's number and the client's are the same.
- An index is recognized in its other forms: 190, "1.9x as likely", "90% more likely".
- The saved source list no longer states a number of data points, because the count changes with edits.

### 5.3 Done when
- [x] Editing a cited figure out of the text lowers the count without a save or reload.
- [x] A figure that matches only by coincidence is not counted (tests with common numbers).
- [x] No more than 5 pins are accepted, and every pin is in the research given to the model.
- [x] A share response contains only cited figures.
- [x] A figure from another client's research names nobody in either list.

---

## 6. Phase 3: client-ready visuals

### 6.1 The charts

| Chart | Shows | Needs |
| --- | --- | --- |
| **Your audience vs. average** | Index bars around a 100 line: "1.9x as likely to be moving soon" | 3 or more index figures for the same group and baseline |
| **Market by market** | One measure across the plan's markets | The same measure in 3 or more markets |
| **What matters to them** | Ranked shares: cost 53%, speed 41% | 3 or more shares answering the same question |

The competitive landscape panel stays as it is.

### 6.2 How they are made

The same method as the competitive landscape: **the model chooses, code supplies every number.**

1. The model picks figures that belong together and writes a title and short labels.
2. Code reads each value from the approved figure. It rejects a chart that mixes measures,
   populations, periods or datasets, or whose label does not match its figure.
3. A chart with fewer than 3 valid points is dropped. Having no charts is a normal result.

- **At most 3 per plan**, in a "What the data shows" section with the partner's logo and credit.
- An index is always labeled against the average, never shown as a percentage of people.
- **Planners can** hide, reorder, retitle or remove a chart. They cannot edit its values.
- Built during generation alongside other work. If not finished in time, the chart step is skipped,
  as the competitive landscape is today.
- Also offered in "Add Partner Research", as a preview the planner ticks.
- Exported through the existing Data Partners slides, drawn by code so figures are never redrawn by
  an image model.

**Details settled while building:**

- Two answers to one question must share most of their wording, and a market chart's figures must
  read the same but for the place and the number. "Not considering switching" and "not planning to
  switch" are different questions, so they are not charted together.
- A label or title that drops a "not" is refused, as is a number in the title that the figures do
  not share. A title that fails becomes the chart type's own name.
- Competitor spend is left to the landscape panel. Totals and national figures are left out of
  market charts, as is any figure that names another client.
- Charts sent back from the preview are rebuilt from the library, so the browser never sets a value.
- Updating research keeps the planner's titles, order and hiding, but the values follow the library:
  a figure rejected since leaves the chart, and a chart left with fewer than 3 is removed.
- Charted figures count as cited. A hidden chart's figures do not, and are not sent to the client.

### 6.3 Done when
- [x] Every charted value equals an approved figure. Tests cover mixed measures, periods and groups.
- [x] Rejecting a figure in the library does not change a saved plan, but it cannot enter a new one.
- [x] Charts work on the plan, share link, slides and Markdown export, and hiding works on all four.
- [x] Generation time does not increase when the chart step is slow or fails.

---

## 7. Phase 4: faster review

### 7.1 The source beside the figure
Selecting a figure opens its source next to it:
- **PDF:** opens at the page the figure came from.
- **Image:** shown directly.
- **Excel and CSV:** the named sheet as a table, with matching cells highlighted. The `xlsx` package
  is already installed.
- **Word (.docx) and text:** shown as text with the matching lines highlighted. Old `.doc` files open
  as a download, with the location shown.

The location is text the AI wrote ("p. 3"), so it can be wrong or missing. Then the file opens at
the start.

### 7.2 Risky figures first

Simple checks mark a figure **"Look closely"**, with the reason:

| Check | Why |
| --- | --- |
| Read from a write-up | Someone's reading of the data, not the data |
| No period or no geography, on the figure or the whole upload | A client will ask. Setting it once for the upload settles every figure |
| Share over 100%, or the measure does not fit the figure | Likely an index read as a share |
| Two figures describe the same thing with different values | One is wrong, or the source disagrees with itself |
| The statement did not contain its figure, so it was added | The sentence may be about something else |
| For spreadsheets: the number is not in the file | Possibly misread |

- Marked figures sort to the top.
- **"Approve all" becomes "Approve all clear figures"** and skips marked ones.
- Keyboard: `A` approve, `R` reject, `E` edit, arrows to move.

### 7.3 Read again
A "Read again" button for uploads that failed or missed figures.
- It re-reads the stored original, so nothing is uploaded twice.
- **Reviewed figures are never changed.** New ones are added as "to review", and repeats are skipped.
- It takes minutes, so it uses the same long-request handling as an upload and the same revision
  check. If someone edits the dataset meanwhile, the new figures are added to their version.
- The limit stays 120 figures per dataset.

### 7.4 Done when
- [x] Each check has a test that triggers it and one that does not.
- [x] "Approve all" cannot approve a marked figure.
- [x] Reading again after a partial review keeps every decision.
- [x] Source files are still only readable while signed in.

---

## 8. Phase 5: freshness and gaps

### 8.1 Freshness
The "Period" field is free text ("Sep 2025 - Jul 2026", "ACS 2020-2024"). Code reads its end date,
and a reviewer can correct it (`periodEnd`).

| Partner | Marked "May be out of date" after |
| --- | --- |
| MediaRadar | 12 months |
| GWI, Resonate | 18 months |
| Statista | 24 months |
| U.S. Census Bureau | 36 months |
| Other | 24 months |

These are starting points to adjust, not partner rules. Age never blocks use: it shows a badge,
ranks newer data first, and tells the planner. No readable date shows "Date unknown".

### 8.2 Coverage
A **Coverage** view in the library: verticals down the side, types of data across the top.

| | Competitive spend | Audience | Market size |
| --- | --- | --- | --- |
| Telecommunications · 6 plans | Current | Current | None |
| QSR · 9 plans | **None** | **None** | None |
| Healthcare & Medical · 4 plans | Out of date | None | None |

- Columns come from tags, so it needs Phase 1 in place and datasets labeled.
- Rows are sorted by plans generated in the last 90 days, so the most useful gap is on top.
- The brief also says when nothing fits: "No research for QSR yet. Upload some".

- Research made for one advertiser shows as "One advertiser only": it does not fill the gap for anyone
  else. Research for any advertiser has its own row. Unconfirmed or unreviewed uploads are not counted.
- Plans with no vertical (all plans made before Phase 1) are counted separately.

### 8.3 Done when
- [x] Period formats in the current library are read correctly, or shown as "Date unknown".
- [x] Plan counts match the saved plans for each vertical.
- [x] Old data can still be used.

---

## 9. Rules every phase keeps

1. **Only approved figures reach a plan**, and code supplies every number a chart or panel shows.
2. **Another client is never named** in a plan, share link, export or notice a client can read. New
   client-facing fields go through `scrubForAdvertiser`. Today that skips the credit, markets and
   geography; Phase 2 closes that gap, since it puts those fields in more places.
3. **The server decides.** Labels, pins and charts are re-checked on save.
4. **Saves use the revision check**, and plans are checkpointed first, so every change can be undone.
5. **Nothing new can fail a generation.** Each AI step has a time limit and is skipped if it fails.
6. **No new npm packages.**
7. **Plans stay under Firestore's 1 MB limit.** Saved figures add roughly 25 KB.
8. **Old plans and datasets keep working** with no migration. Missing fields have a defined meaning.
9. New actions are added to the usage log per `documentation/ANALYTICS.md`.

## 10. Build order

| Phase | What | Depends on | Size |
| --- | --- | --- | --- |
| 0 | Share link contents | Nothing | Small |
| 1 | Labels, filters, suggestions | Nothing | Large |
| 2 | Cited figures, pins | 0 | Large |
| 3 | Visuals | 0; better after 2 | Large |
| 4 | Faster review | Nothing | Medium |
| 5 | Freshness, coverage | 1 | Medium |

**Order: 0, 1, 4, 5, 2, 3.** Everything ships together, so the order follows the code: finish the
library (labels, review, freshness) first, then the plan. Cited figures come before visuals because
charts reuse the figures saved with the plan.

**After deploying, label the library the same day.** Until then nothing from another
advertiser is suggested.

## 11. Not included

- **The vertical changing the media mix.** The planning engine has vertical rules, but it has only
  ever received "unknown". Turning them on could change recommendations in every plan, so it needs
  its own comparison of plans before and after.
- **A bigger limit on partner figures per plan.** It means longer prompts and slower runs. Pins and
  relevance ranking come first.
- **Live connections to partner platforms.** Files only.
- **Blocking use by license terms.** If a contract forbids cross-client use, that needs a hard block
  and a list of which datasets it covers.
- **Merging or renaming tags in bulk.** Add it if tags get messy.
