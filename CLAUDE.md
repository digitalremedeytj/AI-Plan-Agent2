# CLAUDE.md

Guidance for Claude Code when working in this repository.

## What this is

**AI Plan Agent** (a.k.a. Audience Profile Builder) — a full-stack tool that generates
research-backed audience profiles and CTV-first media plans. React 19 + Vite frontend,
Express backend, Google Gemini with Search Grounding plus OpenAI for validation scoring.

Deployed as a **Google AI Studio applet running on Cloud Run**, which constrains a lot of
what follows.

Generation order: crawl -> Brief of Record -> four research dossiers -> synthesis (personas,
charts, publishers, sources) -> channel plan (engine) -> chart estimates -> narrative written
last -> QA audit on OpenAI `gpt-6-sol` (high) -> targeted Gemini text patches -> verify
(`gpt-6-sol`, medium). Every finished run is saved as a plan before it is sent, and edits to an open plan auto-save
(with version-history checkpoints; see Storage).
After delivery the client requests segment recommendations, then the executive brief
(`/api/executive-brief`), which is written from the plan as the planner sees it and can be
regenerated at any time.
The whole run must fit Cloud Run's 900s request timeout; late stages check `RUN_BUDGET_MS`.

## Commands

```bash
npm run dev      # Express + Vite middleware on :3000 (NODE_ENV=development)
npm run build    # vite build + esbuild bundle of the server -> dist/
npm start        # production: node dist/server.cjs
npm run lint     # tsc --noEmit
npm test         # node:test suite via tsx
```

There is no watch mode for tests. Run a single file directly:

```bash
npx tsx --test src/storage/localFileAdapter.test.ts
```

### Local setup

**Use Node 22** (`nvm use` — there is an `.nvmrc`). Node 18 does not satisfy this repo's
own dependencies: `@vitejs/plugin-react` requires `^20.19.0 || >=22.12.0`. Production
runs nodejs22, so Node 22 also keeps local and deployed behaviour aligned.

**Use npm**, not bun or pnpm, despite `bun.lock` being tracked alongside
`package-lock.json`. Installing with another package manager is what produces the
failures below.

If the tree is broken, reinstall — **stop any running dev server first**, since this
deletes the tree it is using:

```bash
nvm use
rm -rf node_modules && npm install
```

Three different-looking failures all trace back to an install done on the wrong Node
version or package manager, and all three are fixed by that reinstall:

| Symptom | Cause |
| --- | --- |
| `SyntaxError: Invalid or unexpected token` from `esbuild/bin/esbuild` | a pnpm-style `.bin` shim execs `node` against what is actually a native Mach-O binary |
| `Cannot find native binding` from `@tailwindcss/oxide` | npm's optional-dependency bug skipped the platform package (older npm only) |
| `ERR_INVALID_URL_SCHEME` from tsx loading `vite.config.ts` | tsx 4.22.4 resolving tsconfig `paths` on Node 18 |

## Architecture

```
server.ts               ~3000 lines. All API routes, Gemini/OpenAI orchestration,
                        prompt construction, and static/Vite serving.
src/App.tsx             ~5800 lines. Nearly the entire UI.
src/planning/           Deterministic planning engine + knowledge base
                        (settings, product registry, CTV publishers).
src/storage/            Shared server-side persistence. See below.
src/server/session.ts   Signed-cookie auth, requireAuth / requireAdmin middleware.
src/server/googleIdToken.ts  Verifies "Sign in with Google" ID tokens.
src/people/             The people directory: Google emails and the old names merged into them.
src/server/geminiInteractions.ts  Every Gemini text call goes through here (3.8, Interactions API).
src/qa/                 Plan QA. Deterministic chart guardrails (chartSanity, chartRealism,
                        baselineEstimates; read their header comments before editing), the
                        number check (claimLedger), CTV publisher checks, and the audit:
                        planAudit (rubric, findings, owners), planRemediation (patches the
                        server may apply), auditRunner (audit/fix/verify, shared by
                        generation and the manual "Run QA Audit" on a saved plan).
src/research/           Crawl, Brief of Record (the audience every step is built for),
                        citation-pool filter, segment recommendations, planNarrative
                        (the narrative, written last against the settled plan), personaSummary (the two parts at the end of a
                        persona card: what drives them, and how the plan reaches them, which is checked
                        against the plan each time it is shown), personaSlides (what each persona slide
                        shows; drawn by code in components/PersonaSlides, never by an image model), and
                        executiveBrief (the post-delivery executive summary: plan snapshot,
                        fingerprint for the out-of-date badge, fact guards, hand edits),
                        partnerData (licensed partner research: GWI, Resonate, MediaRadar,
                        Statista, Census. Files are read into fact cards at upload, a person
                        approves them, and only approved facts reach a plan, as a fifth "Partner
                        Data" dossier credited to the partner; another client's deliverable never
                        names that client in the plan), datasetLabels (who a dataset is for, its
                        verticals and tags, and the rules for suggesting and filtering research;
                        labels are internal, and nothing is suggested until a person has confirmed
                        them), factReview (which figures need a closer look, finding a figure in its
                        source file, joining a second reading to a review),
                        partnerMatch / partnerMatchAsk (which plan sections each approved figure
                        helps, asked beside the web research; unmatched figures never reach the
                        writers unless pinned, and word matching is the fallback),
                        partnerConflicts / partnerConflictFind (where a partner figure disagrees with a chart
                        or argues against the text; the planner chooses, and clients must never be able to
                        tell there was a conflict),
                        researchMarkets (the question asked before generating when research covers markets
                        the plan does not),
                        partnerHighlights (a dataset's key highlights in the library: the model picks and
                        words, code draws from the figures each time; must never name a partner), planHighlights ("What
                        the research says" on a plan, asked for after delivery; anything shown to a client
                        goes through clientHighlights), partnerProof (the partner figure beside a part of the plan;
                        anything that renames a persona must call renamePersonaInEvidence),
                        libraryHealth (how old research is, and the Coverage view), citedFigures (which partner
                        figures the plan cites and where, and planCallouts, the one source for the
                        "Based on / Supported by / Context from" notes; computed from the plan on
                        screen, never stored, and it also decides which figures a share link carries), partnerShare (what a share link may carry of a plan's research: a
                        new internal profile field must be dropped there), partnerReinforcement
                        (partner research on
                        a finished plan: narrative rewrite, budget moves that must cite approved
                        figures, and the competitive landscape whose values code reads from facts),
                        partnerCharts ("What the data shows": the model picks which figures belong
                        together, code supplies every value and drops any chart that is not a fair
                        comparison; no charts is a normal result),
                        publisherRationale (the 'why' for a CTV publisher a planner adds;
                        the browser merges it in and auto-save writes it), and rfpPackage (an RFP uploaded with its attachments: file roles, the
                        brief text built from the reading, missing attachments, conflicts).
src/api/                Typed browser client for the shared store + one-time
                        localStorage migration.
src/analytics.ts        Google Analytics 4. Never sends a real URL (share tokens) or a name.
src/usage/              Server-side usage log: the Settings -> Usage summary, the leadership
                        dashboard's numbers, and the history backfill. See
                        documentation/ANALYTICS.md before adding or renaming an event.
src/dashboard/          The leadership dashboard page (/dashboard), its own entry in main.tsx,
                        open to admins or a view-only #key= link.
src/scoutReview/        The ScoutAI review page (/scout-review), admin-only: everyone's ScoutAI
                        questions and answers, the admin's own rating, and Ask (questions about
                        the log; counts come from scoutAsk.ts, never from the model).
src/components/         Extracted UI (SettingsDrawer, charts, tabs).
src/components/help/    The in-app Help drawer. One guide per tab, listed in HelpDrawer.tsx. Guides quote
                        button names, so renaming a button or changing how a feature works means
                        updating its guide too.
documentation/          Technical guides. SHARED_PLANS_AND_SETTINGS.md is the
                        storage/auth reference. PARTNER_RESEARCH_GUIDE.md is the one for partner
                        research: read its "Rules to keep" before changing that code.
                        HANDOFF_PARTNER_RESEARCH.md lists what is still untested or undecided.
```

`server.ts` and `App.tsx` are large by design of the original codebase. Prefer extending
them in place over speculative refactors, but new subsystems belong in their own module.

## Storage — read this before persisting anything

**Never write application state to the container filesystem.** Cloud Run runs this
service with `minScale 0` / `maxScale 100`: a file written by one instance is invisible
to the next and gone after a redeploy. This was a real bug — settings were stored in
`data/*.json` and silently reverted to defaults on every deploy.

All durable state goes through `StorageAdapter` (`src/storage/types.ts`):

- **`LocalFileAdapter`** — development, writes `data/store/`, no credentials needed.
- **`FirestoreAdapter`** — production, Firestore REST over ADC.
- `createStorage()` auto-selects. `STORAGE_DRIVER=firestore` forces a loud failure
  instead of degrading to a disk that will not persist.

Rules that follow from this:

- **`localStorage` is a display cache only.** It must never be authoritative for plans or
  settings. The one legitimate exception is the media-plan parse cache
  (`media_plan_parsed_cache_*`), which is a performance optimization and safe to lose.
- **Settings are versioned.** Every save writes an immutable
  `settings_revisions/{n}`; each plan pins the revision it was generated against, so a
  later settings change cannot move the numbers under a saved plan. Preserve this.
- **Plan writes are compare-and-swap.** Clients send `If-Match: <revision>`; a stale
  write gets 409. Never add a write path that skips the revision check.
- **Plans auto-save, so every write path checkpoints first.** Call
  `checkpointBeforeWrite` (`src/storage/planHistory.ts`) before any new `updatePlan`, and
  `recordOriginal` after any new `createPlan`, or that write cannot be undone from History.
- **Deletes are soft** (`archived: true`). Nothing destroys a plan record. (Old version-history
  checkpoints are pruned; that is the one exception, and it never touches the plan itself.)
- **Partner research lives outside the plan** (`research_datasets`, originals in the bucket via
  `src/storage/researchFileStore.ts`). Unlike images, original files are read only through an
  authenticated route: they are licensed, and some were prepared for another client. A plan keeps
  only `partnerEvidence`, which is client-safe by construction.
- **Images live outside the plan** (`src/storage/imageStore.ts`): a Cloud Storage bucket
  when plans are in Firestore, `data/store/images/` otherwise. The plan keeps
  `/api/images/<id>`; images are immutable. Reads need no session (an `<img>` cannot send
  the header token): the random id is the access check, so never list images or put an id
  anywhere a plan's reader could not already see it. Older plans still hold data URLs, and
  both forms must keep working.
- Plan payloads are stored as one JSON string field, which sidesteps Firestore's
  no-nested-arrays rule and keeps drivers independent of the app schema. Keep payloads
  under Firestore's 1MB document limit.

## Auth

Two ways in, both producing the same HMAC-signed, HTTP-only session cookie
(`src/server/session.ts`). The session's name is what gets recorded on writes — never trust
an actor from a request body.

- **Sign in with Google** (`POST /api/auth/google`): the browser sends Google's ID token and
  the server verifies it (`src/server/googleIdToken.ts`, `node:crypto`, no npm package),
  requiring a verified account in `ALLOWED_EMAIL_DOMAINS` (default `digitalremedy.com`). The
  OAuth client is Internal to the Workspace; the domain check still runs server-side.
- **Team password** (`TEST_USER`/`TEST_PASSWORD` + a typed display name): the fallback while
  Google sign-in is new. `PASSWORD_LOGIN_ENABLED=false` turns it off.
- **People directory** (`src/people/people.ts`, Settings -> People): a person is their Google
  email; old typed names are aliases. Records are never rewritten — anything that groups or
  filters by person resolves names through the directory when it reads them
  (`withCanonicalActors` / `withCanonicalAuthors` in `server.ts`). Do the same for any new
  per-person view, or a merged person splits again.
- All `/api/*` routes require a session except `/api/health` and `/api/auth/*`.
  This matters: the Cloud Run service is public (`invoker-iam-disabled: true`), so an
  unguarded route is open to the internet.
- **Roles** (Settings -> People): `admin` (settings and people), `editor` (settings), `user`.
  `requireAdmin` admits admins and editors; `requirePeopleAdmin` admits admins only.
  `ADMIN_EMAILS` are always admins whatever the directory says, so nobody can lock the last
  admin out. A Google session's name and role are refreshed from the directory on every
  request (`setSessionRefresher`), so a role change applies within 30s, not at session end.
  **Remove access** (`accessRemovedAt`) works the same way: the refresher returns no session,
  so a removed person is signed out on their next request and refused at sign-in. A
  team-password session can only be matched by its typed name; retiring the team password
  closes that gap.
- **View as** (account menu, admins only): `viewAs` on the session narrows an admin to editor
  or user, enforced by `getSession` (`applyViewAs`), so the server refuses what that role
  cannot do. `getActualSession` ignores it, which is how "Return to Admin" works from any
  view. The cookie always stores the real role; never write the narrowed session back.
  A team-password sign-in is an admin only with `ADMIN_PASSWORD`. If neither `ADMIN_EMAILS`
  nor `ADMIN_PASSWORD` is set, every signed-in user can write — deliberate, so deploying
  cannot brick settings.

## Deployment

`git push origin main` → pull in AI Studio's GitHub panel → **Publish** to Cloud Run.

- AI Studio reporting **"in sync"** only means it matches GitHub. Unpushed local work
  will not deploy, and publishing then ships the old code.
- Verify every deploy: `curl -s <url>/api/health` must report
  `"storageDriver":"firestore"`. `local-file` in production means plans are not shared
  and will be lost.
- **Avoid adding npm dependencies.** The AI Studio buildpack resolves them at deploy
  time, and a failure there is slow to diagnose. The Firestore layer deliberately uses
  `fetch` + `node:crypto` rather than `@google-cloud/firestore` for exactly this reason.
  Prefer the same approach for new integrations.

Environment variables are set in the AI Studio **Secrets** panel; see `.env.example` for
the full list and what each does.

## Testing

`node:test` + `node:assert/strict`, executed through `tsx`. No Jest, no Vitest, no jsdom
— component tests exercise pure logic, and browser APIs are hand-stubbed where needed
(see `src/api/migrateLocalPlans.test.ts` for the `Storage` stand-in pattern).

Test names state the behaviour being protected, not the function being called:

```ts
test("a stale revision is rejected instead of clobbering the other writer", ...)
```

## Gotchas

- **Node 22 everywhere.** `.nvmrc` pins it and production runs nodejs22. Node 18
  appears to work until the dev server or a build fails confusingly - see Local setup.
- **Two dev servers in this folder collide** on Vite's HMR port 24678. Harmless, but the
  WebSocket errors in the console are a red herring.
- **Never run the Vite dev server in production.** `init()` in `server.ts` guards this;
  it is far heavier than static serving and an OOM kill severs SSE mid-request.
- **`data/` is gitignored** local development state. `data/planning-settings.json` and
  `data/ctv-publishers.json` are orphaned leftovers from the pre-Firestore design and are
  read by nothing.
- **Custom publisher logos are data URLs**, not files under `/assets/pub-logos/` — a disk
  write would vanish on redeploy. Bundled default logos are still real files in git.

## Conventions

- Comments explain **why**, not what, and match the density of surrounding code. The
  existing codebase comments non-obvious decisions and constraints; follow that.
- Match the style of the file you are editing rather than importing outside idioms.
- Prefer server-authoritative behaviour. When in doubt about where state should live, it
  is the server — that is the theme of this codebase's hardest-won bugs.
