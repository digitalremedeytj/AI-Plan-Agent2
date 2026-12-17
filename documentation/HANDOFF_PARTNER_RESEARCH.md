# Handoff: Partner Research, Personas and Help

Updated 2026-12-17 for the next session. Read this first, then
[PARTNER_RESEARCH_GUIDE.md](PARTNER_RESEARCH_GUIDE.md) for how it works. The reasons are in
[PARTNER_MATCHING_SPEC.md](PARTNER_MATCHING_SPEC.md) (matching, callouts, conflicts, markets) and
[PARTNER_HIGHLIGHTS_SPEC.md](PARTNER_HIGHLIGHTS_SPEC.md) (highlights and proof). Delete this file once
the open items below are closed.

## Where things stand

All the code is on `main` and nothing is half-built. All four phases of the matching spec are done.

**Suggested next step: one full Gateway Fiber generation from the page**, choosing two or three markets
when asked. It covers the two biggest gaps at once (see "Not tested yet"). It uses real AI quota, so ask
the user first.

**Production was on `9301d32` when last checked, on 2026-12-17**, so it did not have `6d6146c`. The user
pulls and clicks Publish in AI Studio themselves. To tell from the live app: Settings > Data Partners has
"When research covers markets the plan does not" only from `6d6146c` on.

| Commit | What |
| --- | --- |
| `453a06f` | Partner Research v2: labels, review, freshness, cited figures, charts |
| `091439d` | Help in the menu, with the Partner Research guide |
| `63471fb` | Key highlights in the library, "What the research says" on a plan, proof, Help |
| `33eacef` | Two-part persona summary, proof moved inside the open card, "Update summaries" |
| `9301d32` | Persona slides drawn from the plan instead of an image model |
| `6d6146c` | Matching, callouts, conflicts and the markets question |

What `6d6146c` added, and where to start reading:

| Part | What it does | Start in |
| --- | --- | --- |
| Matching | One call decides which plan sections each approved figure helps. Unmatched figures stay out unless pinned | `partnerMatch.ts`, `partnerMatchAsk.ts` |
| Callouts | "Based on", "Supported by" or "Context from" wherever research helped | `citedFigures.ts` (`planCallouts`), `ProofLine.tsx` |
| Conflicts | Where research disagrees with the plan, a planner chooses after the plan is built | `partnerConflicts.ts`, `partnerConflictFind.ts`, `ConflictReviewModal.tsx` |
| Markets | Asks before generating when research covers markets the plan does not | `researchMarkets.ts`, `ResearchMarketsModal.tsx`, `handleGenerate` in `App.tsx` |

At `6d6146c`, `npm test` passed all 1,289 tests and the build worked. `tsc` reports one older error,
in `src/assistant/operations.test.ts`, which this work did not cause.

The working branch is `partner-highlights`, pushed straight to `main` (`git push origin HEAD:main`) when
the user asks. The local `main` branch is behind, so compare with `origin/main`.

## Not tested yet

In the live app, after publishing:

- [ ] Saving labels, reviews, highlights, proof and charts to production Firestore. Open a plan with
      partner research, click **Find highlights**, reload, then open its share link.
- [ ] The partner logos in the Help guide. The local library has none uploaded.

New in `6d6146c`, on the development machine:

- [ ] **A full plan generated after choosing markets.** The window, all its answers and the request it sends
      were checked with generation blocked.
- [ ] **The conflict window opening by itself** after a plan generated from the page. It was seen opening
      after **Update research**.
- [ ] Replacing a **published** age or income chart with a partner's figures, on screen. A script checked the
      numbers both ways. The AI rewrite of the text was not run.
- [ ] A retried channel plan not asking about markets again. True by the code, never seen.
- [ ] The markets setting in Settings > Data Partners, and the Help text on conflicts and markets, on screen.
- [ ] Word matching taking over when the matching call is slow or fails, in a real run.
- [ ] A full run with research that has nothing to do with the brief. It should produce few or no callouts.
- [ ] Persona slides showing a "Context from" line.

Older, also on the development machine:

- [ ] **Persona slides: Copy image**, and opening a downloaded PDF. The PDF was created without
      errors, but nobody has looked inside one.
- [ ] Persona slides with **real** partner proof. The checks used a made-up sample, because no local
      plan has real proof on a persona.
- [ ] Proof made from **Statista and Census** data. Resonate, MediaRadar and GWI were read in full.
- [ ] Undoing a QA audit fix from History. It got the same correction as content refreshes and
      summary updates, which were checked.
- [ ] "Read again" on an uploaded dataset.
- [ ] Downloading the "What the data shows" chart slide. The overview, competitor and markets slides
      were downloaded and looked right.
- [ ] Generating a channel or segment slide since personas were taken out of the AI slide studio. The
      channel view was opened, and nothing was generated.
- [ ] v2 spec 4.9: a brief's vertical through generate, reload, regenerate and clone.

## To do after publishing

1. Check `/api/health` reports `"storageDriver":"firestore"`.
2. **Label the library the same day** ("Suggest labels"). Until then nothing made for another
   advertiser is suggested.
3. Datasets uploaded before this have no highlights until someone clicks **Find highlights** on them.
4. Work through "Not tested yet" above.

## Waiting on people

- **A planner should read some real proof** before it goes to clients. Only Claude has.
- **The two rules added to the markets question**, reported to the user but not confirmed: choosing replaces the
  plan's states when the research names DMAs (or the reverse), and one dataset covering more than 25 markets is
  not asked about.
- **Someone from Sales should read the Help guide** before it is announced.
- **The MediaRadar dataset's "What it measures" line** mentions inconsistencies between worksheets,
  and clients can read it under Sources. Someone should reword it in the library.
- **Should competitor panel figures count as cited?** They do now. Asked, not answered.
- **Age limits** in `STALE_AFTER_MONTHS` are our starting guesses. Nobody has confirmed them.

## Decisions already made

Don't reopen these unless the user does.

- No rule or prompt may name a data partner. The feature must work with any kind of data.
- "What the data shows" stays its own section. Highlights do not replace it.
- Proof can sit on any part of the plan, and is never forced. No proof is a normal result.
- Highlights and proof are visible to clients by default, each with an eye to hide it. Hiding the
  Data Partners section does **not** hide proof, which has its own switch.
- Callouts are visible to clients by default, under the same switches.
- **Clients must never be able to tell there was a conflict.** Sharing with conflicts still open only warns the
  planner. It does not block.
- Conflicts are shown after the plan is built. Where numbers differ, the choice starts on the partner's figure,
  and Settings can change that. Published figures stay until a planner chooses otherwise.
- The markets question comes before generating, with nothing ticked.
- Persona proof shows only inside the open card, below the summary.
- Existing plans keep their old persona paragraph until someone clicks **Update summaries**.
- Persona slides are drawn by code, 16:9 only, with no styles or notes box. The all-personas slide
  leaves out Watch, Browse, Buy and partner research on purpose. Channel and segment slides still use
  the image model.

## Things learned that are easy to trip on

Partner data:

- **The fiber test plan gets no charts, and that is correct.** The model offered one that mixed "not
  considering switching" with "not planning to switch". Don't loosen the rules to make it pass.
- **A population can restate the answer**, such as "Residents citing cost as their primary concern".
  Comparing populations word for word rejects good charts, so `partnerCharts.ts` separates the group
  from the answer.
- **Statista writes "15,798.3 million U.S. dollars".** `parseFigure` returns null for it;
  `figureValue` in `partnerCharts.ts` reads it.
- **MediaRadar periods can be a reviewer's note** ("Not stated (...)"). `clientPeriod` hides it.
- **Older plans have no Find highlights button** until **Update research** records their figures. The
  Gateway Fiber plan is one.

Conflicts and markets:

- **The text and the chart must change together.** A rewrite can be dropped for using a number nobody approved,
  which leaves the old figure in the text. `textsToCheck` shows the planner what is left over.
- **The markets question runs the plan from an effect**, not straight from the click. `handleGenerate` reads
  React state, so the chosen markets have to be in state first.
- **Anything new saved on a plan can reach a share link.** Drop profile fields in `partnerShare.ts`, and
  top-level ones in `withoutHiddenClientSections` in `server.ts`, as `researchMarketsKept` is.

Personas:

- **Updating summaries hides a persona's proof from clients** until a planner clicks **Keep**, because
  the text under the proof changed.
- **Segments name personas by position.** Take the index before filtering out hidden personas, as
  `slidePersonas` and `markdownExporter.ts` do, or segments land on the wrong person.

Slides:

- **html2canvas is not the browser.** It ignores `object-fit`, so photos are CSS backgrounds, and
  icons need a `color` set. Always look at a downloaded PNG, not just the preview.
- **`trueBaseline` in `html2canvasPolyfill.ts`** fixes text that lands low in captures. It is off for
  the CTV and recap slides, which were laid out around the shift.
- **A background browser tab makes downloads slow.** Bring the tab to the front before deciding that
  one is stuck.

## Testing locally

- Use Node 22. The shell is zsh, so quote globs.
- Start the app with the `ai-plan-agent-localtest` entry in `.claude/launch.json` (port 3002). The
  server on port 3000 is the user's: leave it running, and stop only what you started.
- `.claude/launch.json` and `.env.local` hold logins and keys. Never commit or repeat them. The local
  OpenAI key works.
- **Copy `data/store` before testing. Compare before putting it back**, since port 3000 writes to the
  same folder. Just opening an older plan can save it.
- Generating uses real Gemini and OpenAI quota. Click Generate once, and don't edit source files while
  it runs, because the page reloads.
- **To test the brief without spending quota**, replace `window.fetch` in the page so `/api/generate-profile`
  returns an error, and read the request it was given. The markets question was checked this way.
- A laptop that sleeps kills a generation. Run `caffeinate` beside it.
- "Gateway Fiber" as the advertiser, with National geography, brings up the markets question with seven markets.
- The team's saved plans show only after "Clear filters", since the list opens on "My plans".
- Good test plans: **Jinx Plan** (`0d4acd82`: segments, headshots, a hidden persona and photo, share
  link on) and **Gateway Fiber Plan** (`a5976473`: Resonate and MediaRadar research, no segments).

## Left out of git on purpose

`.claude/`, `assets/example-research-data/` (licensed files), `assets/slides/`, and
`documentation/openai-gpt_6_api_documentation.txt`.

## Ideas not started

- **Editable PowerPoint export** for persona slides. Proposed as a later step, once the team has used
  the new slides.
- **Channel and segment slides drawn by code** too, since the image model redraws their text as well.
  Not discussed with the user yet.
- **An evidence check for planners**, and **charts comparing several audiences**. The user set both
  aside for now.
- More Help guides. Each is one component and one line in `src/components/help/HelpDrawer.tsx`.
- `handleDownloadPDF` and `pdfGenerating` in `src/App.tsx` are never used and could be removed.
- Section 11 of the v2 spec lists what was deliberately left out, including letting the vertical
  change the media mix.
