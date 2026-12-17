# Partner Research Matching, Callouts and Conflicts: Spec

**Status, 2026-12-17: all four phases are built.** For how partner research works today, see
[PARTNER_RESEARCH_GUIDE.md](PARTNER_RESEARCH_GUIDE.md). For highlights and proof, which this builds on,
see [PARTNER_HIGHLIGHTS_SPEC.md](PARTNER_HIGHLIGHTS_SPEC.md).

Partner research should help shape the plan, and the plan should show where it did. This spec covers
four changes:

1. **Matching:** AI decides which parts of the plan each approved figure can help, before anything is written.
2. **Callouts:** every section the research helped says so, in one consistent form.
3. **Conflicts:** when the research disagrees with the plan, the planner decides what to do.
4. **Markets:** when the research covers specific markets and the plan is national, we ask before generating.

- [1. Why](#1-why)
- [2. Decisions](#2-decisions)
- [3. Matching](#3-matching)
- [4. Callouts](#4-callouts)
- [5. Conflicts](#5-conflicts)
- [6. The markets question](#6-the-markets-question)
- [7. Settings](#7-settings)
- [8. Data and code](#8-data-and-code)
- [9. Rules every phase keeps](#9-rules-every-phase-keeps)
- [10. Build order](#10-build-order)
- [11. Testing](#11-testing)
- [12. Not included](#12-not-included)

---

## 1. Why

We reviewed a production test, "Gateway Fiber Plan 3" (2026-12-16): a fiber internet provider, a
national plan, with Resonate and MediaRadar research.

| What we saw | Cause |
| --- | --- |
| The writers got figures on college choice and career training. Home renovation plans were left out. | `rankFacts` matches words. None of the dataset's eight topics shares a word with the brief, so figures went in by file order. |
| Device share never mentions the research. | Proof must directly prove a point. Anything that only adds context is dropped. |
| Demographics and timing estimates ignore partner data. | The step that estimates those charts is sent only the web research. |
| Research on seven markets had no effect on a national plan. | Nothing compares the research's markets with the plan's. |
| A figure that disagrees with the plan disappears. | The proof instructions say to leave it out, and nobody is told. |

We cannot predict what research will be about. We do know the plan's sections, and each one answers a
fixed question. So the design asks, for any figure, **which of these questions does it help answer?** It
needs no template for each kind of research.

**How we will know it worked:**
- Figures with no bearing on the advertiser stop reaching the writers.
- Planners keep most callouts rather than hiding them.
- Planners can see why a figure was not used.

## 2. Decisions

Settled with the user on 2026-12-16:

| # | Question | Decision |
| --- | --- | --- |
| D1 | Do clients see callouts by default, including Context? | Yes. Context looks lighter than the other two. |
| D2 | When does the planner see conflicts? | After the plan is built. The default is used until then. |
| D3 | What is the starting default for conflicting numbers? | Use the partner's figure. Admins and editors can change it in Settings. |
| D4 | Does an unreviewed conflict block sharing? | No. It only warns. |
| D5 | Do clients ever see that there was a conflict? | **Never**, reviewed or not. |
| D6 | When do we ask about markets? | Before generating. |

## 3. Matching

### 3.1 What it does

Before the plan is written, one AI call reads **every** approved figure in the chosen research, along with
the Brief of Record. For each useful figure it returns:

- **Where:** up to three plan sections it helps, from the list below.
- **How:** `value` (it measures something a chart shows), `support` (it backs a choice) or `context`.
- **Why:** a few words, for planners only.

It lists only the useful ones. An empty list is a good answer.

| Section | The question it answers |
| --- | --- |
| Introduction, audience analysis | Who are they, and what do they want? |
| Personas | What does this group need, value, watch or buy? |
| Segments | Why target this group? |
| Demographics | How old are they, what do they earn, who is in the home? |
| Device share | Which screens do they use, and where do advertisers reach them? |
| Timing | When are they active, or likely to buy? |
| Top domains, CTV publishers | What do they visit and watch? |
| Geography | Which markets matter, and why? |
| Media types | Why fund this channel? |
| Takeaways, recommendations | What should the client know or do? |

### 3.2 Where it runs

- **Beside the four web research calls**, so it should add little or no time. They start at the same
  moment, once the Brief of Record is ready.
- **If it is not done when they are**, we wait up to 15 seconds more, then use today's word matching. The
  planner gets a notice. Matching can never fail a run.
- **Grouped to stay small.** The same measure across markets, and a share with its index, are sent as one
  row. The Gateway research's 173 figures become 97 rows.
- **At low thinking.** Medium took 60 seconds or more on that research and chose much the same figures. Low takes
  about 15 to 25.

### 3.3 What uses it

| Step | Today | With matching |
| --- | --- | --- |
| Choosing figures (`buildPartnerDossier`) | Word matching | Pins, then matched figures. Unmatched ones are left out, even when there is room |
| Synthesis and narrative | One long list | The same list, each line ending with the sections it helps (`helps: Timing (value)`) |
| Age, income, day and hour estimates | Web research only | Also gets the figures matched to those sections |
| Channel scoring | The first figures that fit | The ones matched to media types first |
| Charts | Every approved figure | Matched and pinned figures |
| Highlights and proof | Every approved figure | Every figure in the plan, with the match as a hint |

Figures pinned by a planner always go in, matched or not. If nothing matches and nothing is pinned, the plan
is built without partner data and the planner is told.

### 3.4 One choice, used everywhere

The match is saved on the plan, so later steps use the same figures without asking again.

- **Update research** matches once when preparing changes. Applying them reuses that result, because
  both must pick the same figures.
- **The preview on the brief** still uses word matching, since no Brief of Record exists yet. Its label
  changes to "Likely figures. The final choice is made when the plan runs."

### 3.5 What planners see

The existing list of uncited figures gains a short reason, such as "About choosing a college, which does
not relate to this brief".

**Done when:**
- [x] On the Gateway test, no college or career-training figure reaches the writers.
- [ ] Research unrelated to the brief gives no matches, no callouts and a complete plan. *(Matching checked with a
  pet food brief: no matches. A full run with unrelated research has not been done.)*
- [ ] When matching fails or is slow, the run finishes with word matching and a notice. *(Built. Not seen in a
  real run.)*
- [x] Preview and apply pick the same figures.
- [x] Generation takes no more than 15 seconds longer than now. *(It finished well before the web research.)*

## 4. Callouts

### 4.1 Three levels

| Level | Means | Who decides |
| --- | --- | --- |
| **Based on** | A number or statement in this section comes from the partner. | Code, by finding the figure in the section |
| **Supported by** | The figure directly backs what the section says. This is today's proof. | AI, then today's checks |
| **Context** | The figure is about the same subject but does not prove the point. | AI, then the checks in 4.2 |

Example for device share:

```
CONTEXT · MediaRadar
Ad-supported video on demand is competitors' largest media type.
32.4% of competitor ad spend · Seven markets
```

### 4.2 Rules for Context

The proof call now sorts each figure into `direct`, `context`, `against` or `none`. Context must pass all of
these:

- The sentence says only what the figure found. It makes no claim about the section.
- The place or group measured is named whenever it differs from the plan's.
- It does not disagree with the section. If it does, it is a conflict (section 5).
- It helps the reader understand this section. Sharing a word is not enough.

**Limits:** one Context per place, none where a stronger callout exists, and at most four in a plan. These
are starting guesses, kept as constants.

### 4.3 How they look and behave

- All three use one component, extending `ProofLine`, in the same spot in each section.
- **A section with nothing relevant shows nothing.** Weak callouts make the strong ones less believable.
- Supported by and Context each have an eye to hide them, and can be reworded. The existing switch that
  turns off all proof covers both.
- **Based on cannot be hidden while the number is shown**, because it is the credit for that number. The
  badge on each chart stays, reworded to "Based on", because it says which chart the partner is behind.
- Share links, slides and Markdown follow the same rules.
- If a section's text is rewritten, Supported by and Context are held back from clients until a planner
  keeps them, as proof is now.

### 4.4 Fixes made with phase 1

- **Empty brackets in chart labels.** `placeLabel` in `partnerCharts.ts` turns "Detroit (DMA)" into
  "Detroit ()".
- **Weak wording for a leading figure.** A share under 40% must be worded "some", so the largest media
  type reads "Some... spend goes to video on demand". When the figures show it is the largest, the
  sentence may say so. The model lists the rest of the breakdown, and code checks that each one is smaller.
- **Display is not retargeting.** General display spend should be Context for Display Retargeting, not proof.

**Done when:**
- [x] Every section that uses a partner figure has a callout.
- [ ] A person reads every callout from the test datasets, and none overstates its figure. *(Claude read those
  from the Gateway runs. A planner has not.)*
- [x] Hidden callouts, and figures only they used, are absent from the share response.

## 5. Conflicts

**Built differently from this section:**

- **One number conflict per chart**, not per bracket. A chart has to add up to 100, so its brackets can't be
  decided separately.
- **A story figure stays hidden from clients after "Keep it as is"** too, not only until it is reviewed. The plan
  would otherwise show a figure that argues against its own text.
- **The partner's sentence decides the brackets**, not the model. Matching runs before the charts exist, so it
  named "<$25k" and "$25k-$50k" for a chart that has "<$50k".
- **A partner's figure may replace a published one, when a planner chooses it** (decided 2026-12-17). Most age and
  income charts use published figures, so the choice was rarely available. They keep the published figure to start
  with, whatever the setting. Values that move to fit become our estimates and lose their published source.
- **Text left alone that still gives an old figure is shown to the planner** in the window's second step.
- **Updating research on a finished plan never changes a chart by itself.** The Settings default is
  preselected in the window instead.

### 5.1 Two kinds

**Numbers disagree.** The partner figure and a chart value measure the same thing, for the same people, in
the same place, and differ by a meaningful amount.

**The research challenges the story.** A figure argues against something the plan says. For example, a
Gateway write-up says 67% of Fargo residents do not plan to switch providers, while the plan's first persona
is a "Broadband Switcher".

### 5.2 What is not a conflict

If any of these differ, the figure is Context, not a conflict:

- **People:** all residents of a place are not the plan's audience.
- **Place:** one market is not the nation.
- **Measure:** what competitors spend on mobile is not how much people use mobile.

Example: the write-up says 47% of Detroit households earn under $50k. The plan shows 18% of its audience
does. One is every household in Detroit, and the other is a national fiber audience.

This matters most. If the window fills with false conflicts, people will stop reading it.

**A meaningful gap** is 5 points for a share and 20 for an index. Both are starting guesses, kept as
constants.

### 5.3 How they are found

| Kind | How | When |
| --- | --- | --- |
| Numbers | Matching names the chart and bracket a `value` figure measures (and code checks them against the partner's sentence). Code checks the place and compares the values. | After the charts are settled, before the narrative is written |
| Story | The call that finds highlights and callouts also returns figures that argue against a place. | After the plan is delivered |

Number conflicts come first so the narrative is written from the final charts. Neither needs a new AI call.

### 5.4 The choices

**Numbers.** The default comes from Settings:

1. **Use the partner's figure** (starting default). The chart shows it and the text matches.
2. **Keep our figure, show theirs as Context.**
3. **Keep our figure, leave theirs out of this section.**

**Story.** There is no setting, because each one needs judgment. Until someone chooses, the plan's text stays
as it is:

1. **Adjust the message.** AI rewrites that text to account for the finding, and the planner sees it
   before it is saved. For example: "Most residents are not looking to switch, so awareness comes first."
2. **Keep it as is.** The note stays visible to planners only.

### 5.5 Putting a partner value into a chart

Charts that show shares must still add up to 100. So:

- When the partner reports every bracket, the whole chart is theirs.
- When it reports some, the other brackets are scaled to fit.
- A value from a published source is scaled only when a planner chooses it, and is then labelled as our estimate.

The earlier values are kept on the plan, so a planner can switch back.

### 5.6 The review window

It opens once, when the highlights and callouts are ready, about a minute after the plan appears. If that
step fails, it opens with the number conflicts alone. It does not open when there are none.

```
REVIEW 2 CONFLICTS
Your research disagrees with this plan in two places.

1. Household income · under $50k
   GWI: 31%       Our estimate: 18%
   (o) Use GWI's figure   ( ) Keep ours, show GWI's as context   ( ) Keep ours, leave it out

2. Persona · Broadband Switcher
   Resonate: 67% of Fargo residents do not plan to switch providers.
   ( ) Adjust the message   ( ) Keep it as is

[ Apply ]   [ Later ]
```

(The figures in the first item are made up.)

- **Later** leaves an "Unreviewed conflicts" badge on the plan, which opens the window again.
- Choices can be changed afterwards from the same place.
- **Apply** updates the charts, rewrites the affected text in one call, and saves one version. It can be
  undone from History.

### 5.7 Keeping conflicts from clients

This is D5, so it is strict:

- The share link carries no conflict record, badge, reason or earlier value.
- **While a conflict is unreviewed, the partner figure is not shown beside that section**, unless the default
  was to use it. Then it appears as an ordinary Based on figure.
- **After option 2, the Context callout gives the figure and who it describes.** It never says the two
  differ, and the likely reason is shown only to planners.
- A figure in a story conflict cannot appear as a highlight or callout until it is reviewed.
- Creating or copying a share link with unreviewed conflicts shows a warning with a **Review** button. The
  planner can continue.

**Done when:**
- [x] The Detroit income example is not reported as a conflict.
- [x] Each choice changes the chart and text as described, and can be reversed. *(On a real plan with made-up research.)*
- [x] No share response contains any trace of a conflict, before review or after any choice.
- [x] A plan with no conflicts never opens the window. *(By code. The window has been seen opening by itself after
  Update research, not yet after a run started from the page.)*

## 6. The markets question

When someone clicks Generate with a national plan and research on specific markets:

> **Your research covers 7 markets, but this plan is set to National.**
> ☐ Boston ☐ Detroit ☐ Milwaukee ☐ Fargo ☐ Minot ☐ Springfield ☐ Albany
> **[Target selected markets]** **[Keep National]**

- **Nothing is ticked.** Research can cover places the client does not serve. In the test, Albany is in
  the research, but New York is not among the states on Gateway's website.
- **There is no automatic choice**, because markets change reach and budget.
- **Keep National** still uses the research, with each figure labeled by its market.
- **It is also asked when the plan's markets and the research's do not overlap.** The message
  becomes "Your research covers none of this plan's markets", and the buttons become **Add selected
  markets** and **Keep my markets**.
- **Only for this advertiser's own research**, or research made for nobody in particular. Another client's
  markets should not steer this plan.
- **Markets are matched to the plan's own list**, so "Boston, MA" and "Boston - Manchester (DMA)" are one
  choice. ZIP codes and names we cannot match are not offered.
  `parseGeoList` cannot do this as it is: it splits "Albany, NY" into two names, finds "Albany" and
  "Springfield" ambiguous, and does not recognize "Detroit (DMA)". `researchMarkets.ts` has to remove "(DMA)"
  and use the state to choose. Checked against the Gateway names on 2026-12-16.
- **Asked once.** The answer is kept with the plan, so a retry or regeneration does not ask again unless the
  research or markets change.
- It uses no AI and adds no wait.
- **Added while building:** a brief holds either states or DMAs, so when the research names the other kind,
  choosing replaces the plan's markets and the window says so. One dataset with more than 25 markets is a breakdown
  of the country and is not asked about.

**Done when:**
- [x] The Gateway test offers seven markets, with none listed twice.
- [x] Choosing some sets the plan's geography exactly as picking them by hand would.
- [x] Retrying a failed channel plan does not ask again. *(By code. No channel plan has failed since to see it.)*

## 7. Settings

In Settings -> Data Partners. Admins and editors can change them, and they apply to the whole team:

| Setting | Options | Starts as |
| --- | --- | --- |
| When partner figures and our estimates disagree | Use the partner's figure / Keep ours, show theirs as context / Keep ours, leave theirs out | Use the partner's figure |
| When research covers markets the plan does not | Ask me / Don't ask | Ask me |

Any planner can choose differently on their own plan. Both are optional fields on `PlanningSettings`, so
older settings revisions read the starting value, and changing one never alters a saved plan.

## 8. Data and code

### Stored on the plan, in `partnerEvidence`

```ts
matches?: Array<{
  factIds: string[];
  uses: Array<{ section: string; how: "value" | "support" | "context"; }>;
  chart?: { id: string; labels: string[] };
  why: string;                   // team only
}>;
unmatched?: Array<{ datasetId: string; credit: string; count: number; example: string; why: string }>; // team only
conflicts?: Array<{              // team only, the whole list
  id: string;
  kind: "number" | "story";
  factIds: string[];
  target: ProofTarget;           // found the same way proof is
  chart?: { id: string; figures: ...; before: { points, source? }; fixed?: boolean; published?: boolean };
  texts?: Array<{ path, before, after }>; // what a choice rewrote, to put back
  note: string;
  choice: "partner" | "context" | "leave_out" | "adjust" | "keep" | null;
  reviewedBy?: string;           // from the session, never the request
  reviewedAt?: string;
}>;
```

`PartnerProof` has `level?: "context"`. Absent means supported, so saved plans keep working.
**Based on** is worked out from the plan each time and never stored, like cited figures.

### Code

| File | What |
| --- | --- |
| `src/research/partnerMatch.ts` | **Built.** Sections and their questions, applying a match, checking one from the browser |
| `src/research/partnerMatchAsk.ts` | **Built.** Grouping, the prompt, reading the answer |
| `src/research/partnerConflicts.ts` | **New.** Comparing values, the choices, updating a chart |
| `src/research/researchMarkets.ts` | **New.** Markets a brief's research covers, and when to ask |
| `partnerData.ts` | `buildPartnerDossier` takes the match. `rankFacts` stays as the fallback |
| `partnerProof.ts` | Levels, Context rules, figures that argue against a place |
| `partnerCharts.ts` | The label fix |
| `citedFigures.ts` | Context counts as cited. Based on reuses `figureUse` |
| `partnerShare.ts` | Drops matches and conflicts. Holds back unreviewed figures |
| `planning/settings.ts` | The two settings |
| `server.ts` | The matching call, the conflict step, the routes |
| `src/components/` | `ProofLine` gains levels. New `ConflictReviewModal` and `ResearchMarketsModal` |

### Routes

| Route | Change |
| --- | --- |
| `POST /api/plans/:id/partner-highlights` | Also returns Context and story conflicts |
| `POST /api/plans/:id/partner-research/preview` and `/apply` | Match once, and carry the result |
| `POST /api/plans/:id/partner-conflicts/preview` | **New.** The chart and text a set of choices would give. Saves nothing |
| `POST /api/plans/:id/partner-conflicts/apply` | **New.** Saves them after a checkpoint, with the revision check |

## 9. Rules every phase keeps

1. Code supplies every value. The model only points at figures.
2. No rule or prompt may name a data partner.
3. Only approved figures are used, and another client is never named.
4. Matches, conflicts and reasons are internal, and are dropped in `partnerShare.ts`.
5. A callout never claims the research *caused* a decision.
6. Nothing here can fail a generation.
7. Every plan write uses the revision check, and is checkpointed first.
8. No new npm packages.
9. The Help guide and the usage log are updated in the same phase.

## 10. Build order

| Phase | What | Why in this order |
| --- | --- | --- |
| 1 (built) | Matching, and the three fixes in 4.4 | Everything else is only as good as the figures chosen |
| 2 (built) | Callouts | Shows the benefit of phase 1 to clients |
| 3 | Conflicts and their setting | Needs matching to find them, and Context for option 2 |
| 4 | The markets question and its setting | Independent, so it can move earlier if wanted |

Each phase can be published on its own.

## 11. Testing

**Unit tests** use small made-up datasets, including an unknown partner, and cover: grouping, the fallback,
what is and is not a conflict, scaling a chart to 100, each choice and its reversal, the share response in
every state, and matching market names.

**Real runs**, read by a person:

| Research | Expect |
| --- | --- |
| Gateway, the same two datasets | No college or career figures. Device share and CTV have callouts |
| Gateway with the Word write-up added | Persona and message callouts. The Fargo switching figure is a story conflict |
| Gateway, targeting the Fargo market only | Fargo figures lead. The place now matches, so check that people and measure still prevent false conflicts |
| GWI media habits | Device share, timing or publisher callouts |
| Research about another industry | No matches, no callouts, a complete plan |

For every callout, ask: is it true, does it help here, and is the level right?

## 12. Not included

- **A callout on every section.** Some will have nothing true to show.
- **Pausing a run to ask about a conflict.** Someone who stepped away would return to half a plan.
- **Choosing markets automatically.**
- **Changing the budget from a match.** Budget moves stay as proposals the planner ticks.
- **Flagging decisions that have no research behind them.** Set aside earlier, and still is.
- **Adding matches to existing plans.** They get them when someone clicks Update research.
