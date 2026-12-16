# Handoff: Partner Research and Help

Written 2026-12-15 for the next session. Read this first, then
[PARTNER_RESEARCH_GUIDE.md](PARTNER_RESEARCH_GUIDE.md) for how it works. Delete this file once the
open items below are closed.

## Where things stand

Everything is on `main`. Whether it has been **published** from AI Studio is not known: ask, or check
the live app for **Help** in the menu.

| Commit | What |
| --- | --- |
| `9554544` | Partner figures chosen by relevance to the brief; what is left out is reported |
| `453a06f` | Partner Research v2, all six phases of the spec |
| `091439d` | Help in the menu, with the Partner Research guide |

The six phases: share link contents (0), labels and suggestions (1), cited figures and pins (2),
charts (3), faster review (4), freshness and coverage (5).

At `091439d`, `npm test` passed all 1,136 tests and the build worked. `tsc` reports one older error,
in `src/assistant/operations.test.ts`, which this work did not cause.

## Not tested yet

The OpenAI key on the development machine was rejected when these were written. It was replaced on
2026-12-15 and works, so the first two can now be run there.

- [ ] A real file upload, and "Read again".
- [ ] A full generation with the QA audit on (Quick mode off) and partner research ticked.
- [ ] Saving labels, reviews, verticals and charts to production Firestore.
- [ ] The partner logos in the Help guide. The local library has no logos uploaded.

Also open:

- [ ] Spec 4.9: no record that a brief's vertical was checked through generate, reload, regenerate
      and clone.
- [ ] Spec section 3: no side-by-side check that the share page looks the same as before phase 0.
- [ ] Downloading a chart slide. Only the preview was checked.

## What was checked in the running app

- A real research update and Quick mode generations using Gemini. One, for a made-up college brief,
  produced two correct charts.
- A chart sent with a false value was corrected from the library when saved.
- Retitling, moving and hiding charts, the figures table, and auto-save.
- The share response with one chart hidden, then the whole section hidden. The share page on a phone.
- The Help guide at desktop and phone width.

## To do after publishing

1. Check `/api/health` reports `"storageDriver":"firestore"`.
2. **Label the library the same day** ("Suggest labels"). Until then nothing made for another
   advertiser is suggested.
3. Work through "Not tested yet" above.

## Waiting on the user

- **Should competitor panel figures count as cited?** They do now. Asked once, not answered.
- **The MediaRadar dataset's "What it measures" line** mentions inconsistencies between worksheets,
  and clients can read it. Someone should reword it in the library.
- **Age limits** in `STALE_AFTER_MONTHS` are our starting guesses. Nobody on the team has confirmed
  them.
- **Someone from Sales should read the Help guide** before it is announced.

## Things learned that are easy to trip on

- **The fiber test plan gets no charts, and that is correct.** The model offered one that mixed "not
  considering switching" with "not planning to switch". Don't loosen the rules to make it pass.
- **A population can restate the answer**, such as "Residents citing cost as their primary concern".
  Comparing populations word for word rejects good charts, so `partnerCharts.ts` separates the group
  from the answer.
- **Statista writes "15,798.3 million U.S. dollars".** `parseFigure` returns null for it;
  `figureValue` in `partnerCharts.ts` reads it.
- **MediaRadar periods can be a reviewer's note** ("Not stated (...)"). `clientPeriod` hides it.

## Testing locally

- Use Node 22. The shell is zsh, so quote globs.
- Start the app with the `ai-plan-agent-localtest` entry in `.claude/launch.json` (port 3002). That
  file is not in git and holds test logins. Never commit or repeat them.
- **Copy `data/store` before testing and put it back after.** Generations and edits change it.
- Generating uses real Gemini quota. Click Generate once, and don't edit source files while it runs,
  because the page reloads.
- The team's saved plans show only after "Clear filters", since the list opens on "My plans".

## Left out of git on purpose

`.claude/`, `assets/example-research-data/` (licensed files), `assets/slides/`, and
`documentation/openai-gpt_6_api_documentation.txt`.

## Ideas not started

- More Help guides. Each is one component and one line in `src/components/help/HelpDrawer.tsx`.
- Section 11 of the spec lists what was deliberately left out, including letting the vertical change
  the media mix.
