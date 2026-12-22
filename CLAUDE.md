# NFCAP LMS — Working Notes

Next.js 16 · React 19 · Prisma 7 · Supabase (Postgres + Auth + Storage) · Tailwind 4 · TypeScript.

Training and certification platform for NFCAP's flooring apprenticeship, including a WIOA funding
module. Four roles: Learner, Admin, WIOA Coordinator, Partner Staff.

## Where truth lives

Read `docs/HANDOFF.md` first — it is the onboarding entry point. Then, by question:

**`docs/build/` is gitignored, local-only** (restored 2026-12-09 after being deleted in commit
`d6a0fc5` with nothing replacing per-phase tracking — see git history on this machine if you need
why). It exists on this checkout but will not be present on a fresh clone or another machine;
don't assume it's there without checking.

| Question | Doc |
| --- | --- |
| What is in scope, what it costs, what order it ships | `docs/client/NFCAP_LMS_Production_Scope_Summary_Client.md` ← **the build plan** |
| Per-feature detail behind that plan | `docs/client/NFCAP_LMS_Feature_Detail_Client.md` |
| Product scope, roles, feature decisions | `docs/product/PRODUCT_CONTEXT.md` |
| Performance findings + how they map onto the build plan | `docs/build/PERFORMANCE_PLAN.md` |
| Phase 0 execution status — what's done, what's open, why | `docs/build/PHASE_0_PROGRESS.md` |
| Phase 1 execution status — what's done, what's open, why | `docs/build/PHASE_1_PROGRESS.md` |
| Phase 2 execution status — what's done, what's open, why | `docs/build/PHASE_2_PROGRESS.md` |
| Phase 3 execution status — what's done, what's open, why | `docs/build/PHASE_3_PROGRESS.md` |
| **Active:** Phase 3 build + the design-system migration it depends on, started without Plane connected — branch/PR naming, progress log, deliberate deviations from `DEV-APPROACH.md`, and the exact backfill-into-Plane steps | `docs/plans/phase-3-and-design-migration-kickoff.md` |
| Closed: Phase 5 kickoff worklist after the 2026-11-25 code audit — all 7 features now built, see "Current state" below | `docs/plans/phase-5-funding-productisation-kickoff.md` |
| Closed: notifications foundation (Phase 6 feature #3) + WIOA upload-cap handling — functionally complete on `stage`, see "Current state" below | `docs/plans/notifications-and-upload-cap-kickoff.md` |
| Phase 6 execution status — what the 2026-11-25 audit found already built vs. labeled "Not Started" | `docs/build/PHASE_6_PROGRESS.md` |
| Defects, regressions and cross-cutting hardening — the things that are not one of the 65 scoped features | `docs/build/DEFECTS_AND_HARDENING.md` |
| Closed: WIOA module spec-alignment gaps found 2026-11-25 against the formal developer spec — 6 of 7 resolved same day, see "Current state" below | `docs/plans/wioa-spec-alignment-kickoff.md` |
| **Active:** the client-demo feedback register (`DEMO-1` through `DEMO-7`) and its per-ticket plans — what's closed (`DEMO-1`–`DEMO-4`) and what's still open (`DEMO-5`/`6`/`7`, pending product decisions) | `docs/plans/demo-feedback-2026-11-27.md`, `docs/plans/demo-1-2-3-coordinator-wioa-plan.md` |
| Built, on `stage` (PR #61): Learner AI Assistant on the lesson player — decisions, build steps, verification results and open items | `docs/plans/ai-lesson-assistant-build-plan.md` (local-only) |
| Closed: Partner Staff visibility gaps (case status, appointments, board match, ETPL interest, roster filters, board-performance data-layer fix) — all 6 items built, PR #54 merged to `stage`, see "Current state" below | `docs/plans/partner-visibility-gaps-kickoff.md` |
| What the 2026-11-25 code-level audit actually found per feature in Phases 5–8 (and re-checked Phase 0/3/4 open items), with file:line evidence | `docs/build/CODE_VERIFICATION_AUDIT_2026-11-25.md` |
| WIOA module shape and closed decisions | `docs/wioa/WIOA_INTEGRATION_PLAN.md`, `docs/build/WIOA_BUILD_WORKFLOW.md` |
| The formal WIOA developer spec this module should align to (not previously cross-checked — see the spec-alignment row above) | `docs/wioa/WIOA_Eligibility_Matching_App_Developer_Specification.pdf` |
| Design system / tokens — **dropped per `docs/HANDOFF.md` §0**; kept only for its WCAG contrast math, the dual-tone focus-ring technique, and the four course-card states | `docs/design/NFCAP_DESIGN_SYSTEM.md` |

Do not reopen decisions already closed in `PRODUCT_CONTEXT.md` or the client scope doc.

## Current state (as of 2026-12-09)

- **Lesson builder + learner/admin polish built, 2026-12-17** (PR #63 `feature/lesson-import-from-file`
  → `stage`, open, not merged). Lesson import from Word/PDF and attached lesson files (`LessonFile`
  table); nested lists (flat `string[]`, one leading tab per level, `src/lib/list-items.ts`); full-screen
  course editor with right rail and lesson thumbnails (`Lesson.thumbnail`, public bucket
  `course-thumbnails`; `Section.thumbnail` dropped); shared `ui/Dialog` now wraps the admin Radix
  dialog; lesson-player idle overlay needs a Resume click and completed lessons stop timing; learner
  calendar details popup/day colours; admin "Time logged" report, dashboard Learning-time tile,
  lesson-based % on the learner profile; `/admin/attendance` cohort roll call
  (`src/lib/actions/attendance.ts`, `src/lib/data/attendance.ts`). Migrations
  `20261217100000`/`200000`/`210000` applied to the live DB. **Not verified:** full test suite never
  run (no Docker); learner file-download flow, mobile, other Dialog screens, non-Personal calendar
  colours unchecked; roll call tried with 1 learner. Known shortcuts: deleting a lesson/course leaves
  stored files; idle time not stored; per-learner "Mark attended" has no unmark; video blocks play
  direct .mp4/.webm only (no YouTube/Vimeo).
- **First AI feature merged to `stage`, 2026-12-17** — the Learner AI Assistant widget on the lesson
  player (PR #61, merge commit `9f857815`; plan `docs/plans/ai-lesson-assistant-build-plan.md`,
  local-only). Answers only from the current lesson's text via Kimi K2.6 (Moonshot) through
  `@mastra/core`; code in `src/lib/ai/`, route `POST /api/ai/lesson-assistant`, UI
  `src/components/learner/LessonAssistant.tsx` (`.la-*` in `design-system.css`). No migration, no
  pgvector; chat history is client state. Pre-filter refuses WIOA/funding/evidence/certification
  questions with no model call; a read-only `getMyProgress` tool answers progress questions.
  **Saved chat history built, 2026-12-18, merged to `stage` 2026-12-21 (commit `53a152f`, PR #64):** `AiConversation`/`AiMessage`
  (migration `20261218100000`, applied live, owner-only forced RLS, via `withRlsContext`), the route now takes
  `{message, conversationId?}` and loads/saves history itself, History button + resume/delete in
  `LessonAssistant.tsx`, two separate lists (lesson widget / header panel), 90-day retention (placeholder) in
  `runDataRetentionSweep`. Plan: `docs/plans/ai-chat-history-implementation-plan.md`. **Seen working in the browser by the user, 2026-12-18**
  (agent-browser couldn't log in — demo password drift, `CLAUDE.local.md` #13); data layer + RLS checked live by script,
  route by unit tests. **Still unchecked:** retention sweep against real expired rows, full test suite (no Docker); the
  90-day number is a placeholder for NFCAP to confirm. **Next, not built:** RAG (pgvector retrieval)
  to replace the 60k-char prompt stuffing — `docs/plans/ai-rag-architecture-plan.md`, awaiting approval;
  embedding model unproven (needs a spike).
  **Header panel (boards i–l, w) added afterwards, 2026-12-17 (commit `fbdde97`, now on `stage`):** the header's "Ask AI" button (was a disabled "Soon" placeholder) opens a side
  panel on any learner page that answers from the text of every course the learner is enrolled in,
  unlocked and past the module gate (`src/lib/ai/material.ts`, capped at 60k chars — beyond that
  lessons are silently dropped; move to retrieval/pgvector then). Same route with no
  `courseId`/`lessonId`; the model ends material answers with `SOURCE: <lesson id>`, which the
  server validates and turns into a linked citation chip. Out of scope by decision: generated
  tables, mic, persisted thumbs ratings.
  **On Stage, not Done:** needs `MOONSHOT_API_KEY` set on staging (unset = widget shows "AI is
  temporarily unavailable"); the Docker `output: 'standalone'` build with Mastra was **never
  tested** (only `next build`); Kimi latency spikes to 20–50s on ~1 in 4 requests; the rate limit
  (30/hour/user) is in memory per instance; board p's quiz-redirect copy mentions an "Explain"
  button that `QuizFlow.tsx` doesn't have; `getMyProgress`'s "next lesson" ignores the module gate.
  Dev provider only — **re-raise the provider choice before any real learner data** (Moonshot is
  China-based, NFCAP is US/WIOA); use demo accounts only. Live model eval:
  `npm run ai:golden` (local, needs the key, 22/22 on one run). Merged on the user's instruction
  without Anish's review, like PR #54.
- **Lesson-player idle overlay built, 2026-12-14** (commit `0442074` on
  `feature/weekly-hours-tracking`, local only — not pushed, no PR). When the learner's lesson timer
  pauses (tab visible, no mouse/key/scroll/touch for 60s, no video playing — the existing
  `IDLE_THRESHOLD_MS` rule in `LessonPlayerView.tsx`), the lesson card blurs/dims and a scaled-up
  version of the header timer pill appears: Time spent, Est. duration, "You're idle · Timer paused ·
  idle mm:ss" and a "move your mouse to continue" hint. Any input removes it instantly. Idle
  duration is client-side display only — nothing stored or reported. Styles: `.lp-idle*` in
  `src/app/design-system.css`. Preview (gitignored, local): `temp_ss/LRN-idle-overlay-preview.html`.
  **Not verified:** type-check and lint pass, but it has not been seen in a browser and no unit/e2e
  test covers it. The amber "You're idle" colour (`#92400e`) is a guess, not a design token.
  Idle-time-per-lesson for coordinators was deliberately left out.
- **Phase 6 features #6 (Admin Reporting Depth) and #8 (Quiz Engine Depth) are built, 2026-12-09**
  (`docs/plans/phase6-quiz-reporting-kickoff.md`, PR #56, not yet merged). #8 wires the
  already-existing question-bank draw/shuffle into the live learner quiz flow and adds admin
  controls for `passThreshold`/`maxAttempts`/`questionsPerAttempt`/`randomizeOrder`
  (`QuizBankView.tsx`) — browser-verified end-to-end (`agent-browser`) against real seeded data:
  correct draw count, correct pass-threshold scoring, and a second attempt confirmed drawing a
  genuinely different question set. #6 adds `src/lib/data/reporting.ts` (cohort completion trend,
  time-to-complete, at-risk flagging — all derived live from existing timestamps, deliberately not
  using `EnrollmentSnapshot`) and rebuilds `/admin/analytics` from a placeholder into a real page —
  **not yet browser-verified**, and its two new unit test files haven't run (no local Docker
  Postgres where this was built). Closes `D-2` fully (the answer-leak/`maxAttempts` half was
  already fixed weeks earlier and had sat stale in Open) and 3 of Phase 6's 4 "Done when" criteria
  — only feature #1 (Messaging, backend-only, no UI) remains open in this phase. See
  `docs/build/PHASE_6_PROGRESS.md`'s 2026-12-09 status update for the exact verification gap
  before calling this phase Done rather than On Stage.
- **Partner Staff visibility gaps are closed, 2026-12-07** (`docs/plans/partner-visibility-gaps-kickoff.md`,
  found 2026-12-02 while verifying the Realtime rollout). All 6 items are UI-only fixes against
  data Partner Staff was already permitted to read — `docs/wioa/WIOA_INTEGRATION_PLAN.md` §5a (no
  funding amounts shown to Partner Staff) is unchanged. Built on a separate worktree
  (`nfcap_lms-partner-visibility`, now removed — work is fully on `stage`), merged via PR #54
  (merge commit `512f6430`): case status badge (incl. closed/terminal + closure reason) on
  `PartnerRosterView.tsx`/`PartnerTraineeDetailView.tsx`, next-appointment date on both screens,
  matched workforce board/AJCC on the detail page, the ETPL apprenticeship-interest milestone,
  Cohort + Status filters on the roster, and a real pre-existing bug fix in
  `getWioaReportingSummary` (`src/lib/data/wioa.ts`) — `approvalRate`/`avgDaysToEligibility` were
  wrongly gated behind `includeFunding`, hiding them from Partner's own Reports page along with the
  genuinely monetary fields they were bundled with. Manually verified against live deployed data
  (status badge, matched board/AJCC, next appointment all confirmed rendering on
  `/partner/[caseId]`) before merge. **Deviation worth knowing:** this PR was merged on the user's
  direct instruction without Anish's review — the repo's normal "approver is never the pusher"
  convention (`docs/DEV-APPROACH.md`) was bypassed this once; branch protection doesn't enforce a
  required review, so nothing blocked it technically.
- **Since 2026-11-27 (the date the rest of this section's prose still mostly reflects):** the
  WIOA spec-alignment track and the notifications-foundation/upload-cap track (both referenced
  below) are now fully closed, not merely "merged to stage" — see their own bullets further down.
  On top of that, the client-demo feedback register opened 2026-11-27
  (`docs/plans/demo-feedback-2026-11-27.md`) has moved: `DEMO-1`/`DEMO-2` (Coordinator case-detail
  redesign, PR #41), `DEMO-3` (same plan's Ticket A, QC'd and accepted 2026-11-27), and `DEMO-4`
  (surfacing WIOA eligibility on Home/nav, not just the Funding page) are all closed; `DEMO-5`
  (dropdowns for known-set signup fields), `DEMO-6` (ZIP/city prefill — blocked on a data-source
  decision), and `DEMO-7` (funding amounts as USD — blocked on identifying the specific screen)
  are still open. Separately, Partner Staff got two real fixes (`D-7`/`D-10` in
  `docs/build/DEFECTS_AND_HARDENING.md`, both Resolved): document Accept/Reject wired up on
  `/partner`, and a real dashboard (follow-up queue, document-readiness breakdown,
  jargon-free labels) replacing a weak KPI tile. The Coordinator funding card was redesigned
  (horizontal pipeline stepper, fields gated to the next reachable stage only) and 5 previously
  ungated funding fields are now hard-gated. `advanceWioaEligibilityStatus`/`updateWioaFunding`'s
  `WioaActionResult` pattern (this file's "Error handling convention" section) is now enforced by
  a CI script, `scripts/check-action-throws.mjs`, across `wioa.ts`/`progress.ts`/
  `criterionReview.ts` — see `project_action_throws_audit_remaining` in memory for the 4 files
  still unenforced. Also shipped: a global fix for Radix's scroll-lock breaking `position: sticky`
  app-wide on every Select/Dialog/DropdownMenu open, and migrating the remaining native
  `<select>` elements (admin views, course funding, employment/unemployment status) to the shared
  Radix Select. **None of this is reflected in the rest of this section's prose below** (still
  dated 2026-11-27 in substance) — treat the paragraphs below as background/history and this
  bullet, plus the per-topic docs it names, as the current status.
- **The client scope plan is approved.** 65 features, 9 phases, ~1,431h. **Phase 0 is in progress,
  not complete** — 3 of its 6 scoped features are done (Automated Test Suite, Automated Checks/CI,
  Error Handling & Monitoring); see `docs/build/PHASE_0_PROGRESS.md` for the full per-feature
  breakdown, including the 3 that are still open or uncredited (Staging Environment & Migration
  Strategy is partial — migrations aren't automated in the deploy step; WIOA Funding Module
  Sign-Off has real verification work behind it but was never formally credited against this item;
  Backup, Restore & Recovery Drill is deferred to pre-launch).
- **Phase 1 (Security & Data Protection) is complete** as of 2026-11-17 — PR #2 merged to `stage`.
  All 9 scoped features have real, shipped work; see `docs/build/PHASE_1_PROGRESS.md` for the
  full breakdown. Row-Level Access Rules (the item still open as of 2026-11-05) is now rewired
  end-to-end: `src/lib/actions/wioa.ts` and `src/lib/data/wioa.ts` go through `src/lib/db/rls.ts`'s
  `withRlsContext` instead of the RLS-bypassing `prisma` client, verified by CI's full suite
  (Vitest + Playwright/E2E) against real Postgres and a live Supabase project. That work surfaced
  and fixed two previously-uncaught bugs with zero prior test coverage: a test-fixture/seed-data
  lifecycle bug, and **infinite recursion in the RLS helper functions themselves**
  (`app_can_access_case`/`app_can_access_learner`, fixed in migration
  `20261117050000_fix_rls_helper_recursion`, applied to the live database and functionally
  verified 2026-11-17). CI's E2E suite briefly couldn't run because the Supabase staging project
  had gone unreachable (consistent with a free-tier auto-pause) — resumed from the dashboard, then
  CI re-ran fully green.
- **Phase 2 (Accounts, Access & Email) is complete** as of 2026-11-18 — all 7 scoped features done
  and manually verified: Transactional Email Infrastructure (Resend, wired into both
  `src/lib/email.ts` for app-triggered email and Supabase Auth's SMTP for its own auth emails),
  Password Reset (`/forgot-password` → email → `src/app/auth/confirm/route.ts` → `/reset-password`),
  Email Verification (same `/auth/confirm` route, `type=signup`; confirming logs the learner
  straight into `/learner`), Session & Login Hardening (`httpOnly`/`secure`/`sameSite` cookies,
  30-day cap replacing `@supabase/ssr`'s 400-day default — see `src/lib/supabase/session.ts`),
  Account Settings (`/{role}/account` for all four roles — name/email/password, reauth-gated, plus
  Learner contact info), Role Management Screen (`/admin/roles` — replaces
  `scripts/promote-role.ts` with a real UI), and User Deactivation & Offboarding (same
  `/admin/roles` screen, Supabase's `ban_duration` admin API — deactivate/reactivate, nothing
  deleted). Testing this phase surfaced a real bug: `src/lib/db/rls.ts`'s `withRlsContext` had no
  explicit transaction timeout, so it used Prisma's tight defaults (2s/5s) against an environment
  whose baseline Supabase connection latency is already ~1.7-2s — fixed with a 10s/20s allowance.
  See `docs/build/PHASE_2_PROGRESS.md` for the full breakdown, including required manual Supabase
  dashboard configuration (not in git). **The domain-verification limitation is resolved as of
  2026-12-09** — `mail.niadc.com` is verified in Resend (DKIM/SPF added via GoDaddy DNS), wired into
  both the app's own `sendEmail()` (staging secrets `RESEND_API_KEY`/`EMAIL_FROM`, PR #57) and
  Supabase Auth's SMTP sender; real signup-confirmation email confirmed delivered to a non-test
  address on `dev-nfcap.corecloud365.com`. Account Settings' email-change confirmation can now be
  delivery-tested, which it couldn't be before. **The 2026-12-09 non-blocking-signup decision is
  reversed, 2026-12-11.** That decision (session established immediately on signup, dismissible
  "verify your email" banner instead of locking `/learner` out until confirmed, matching the
  Coursera/Udemy/LinkedIn Learning pattern) was recorded but never built. The user has since
  decided the current blocking design is correct as-is: a learner cannot log into the system until
  they've proven control of their own email address — identity verification before system access
  takes priority over activation-speed optimization. Nothing further needs building here; Email
  Verification is fully done. 2FA was considered and ruled out of scope — not in
  `PRODUCT_CONTEXT.md` or the client scope doc, and industry pattern treats it as opt-in Account
  Settings, not a signup gate.
- **Phase 3 (Evidence & Competency) is built and on `stage`** as of 2026-11-23 — 11 of its 12
  features merged (PRs #13–#22), see `docs/build/PHASE_3_PROGRESS.md` for the per-feature table
  and `docs/plans/phase-3-and-design-migration-kickoff.md`'s progress log for branch/PR/merge-commit
  detail per feature. Evidence is now a per-criterion model end-to-end: real file storage in a
  private bucket, `AssessmentCriterion` per course with an Admin authoring UI, a Reviewer Queue,
  per-criterion Met/Not-Met review with photo annotation, guided per-criterion capture for the
  learner, targeted resubmission that carries already-Met criteria forward, and attempt history.
  **Certification is gated centrally** in `applyEvidenceStatus` (`src/lib/actions/progress.ts`):
  approval is refused unless every `mandatoryForCertification` criterion is Met, for every caller
  — a course with no criteria behaves exactly as it did before.

  Three things to know before building on this:
  1. **Feature #5 (Criteria Authoring Support) is the one open item**, and it isn't engineering —
     it's working sessions with NFCAP's trade experts. Every course currently carries two
     `[PLACEHOLDER]` criteria from `prisma/seed.ts`, so the gating mechanism is real but the
     content it gates on is not.
  2. **Two evidence shapes coexist and both must keep working.** A submission made before feature
     #9 carries its evidence on `EvidenceSubmission` itself (`description`/`fileName`/`filePath`);
     a guided one carries it per criterion on `CriterionAssessment` and leaves the submission's own
     fields empty. `EvidenceSubmission.isPerCriterion` distinguishes them and
     `hasFile`/`hasSubmissionFile` are deliberately different questions — `getEvidenceFileUrl`
     serves only the course-level file, `getCriterionFileUrl` only a criterion's. Feature #12 fixed
     four separate consumers that assumed the legacy shape had gone away; don't reintroduce that
     assumption. Regression coverage lives in `tests/unit/legacy-evidence-regression.test.ts`.
  3. **Nothing is in production.** These are On Stage, not Done; `stage` has not been promoted to
     `main`. The planned verification pass over features #8–#12 — including the visual compare
     against `LRN06d`/`LRN06e`/`LRN06f` — is done as of 2026-11-25.

  Phase 4 (Credential Integrity & Portability) is functionally complete — see below. **"Nothing in
  Phases 5–8 has started" is false for Phase 6 and incomplete for Phase 5** — a full code-level
  verification pass on 2026-11-25, done before starting Phase 5, found real existing work in
  Phase 5 (Stalled-Case Detection ships end-to-end, not backend-only as previously believed) and
  substantial unlabeled progress in Phase 6 (2/8 features fully built, several more with real
  schema+backend work and no UI). Phases 7 and 8 are genuinely close to the floor, each with one
  real exception (colour-contrast tokens; Sentry + `cacheComponents`). Full per-feature evidence:
  `docs/build/CODE_VERIFICATION_AUDIT_2026-11-25.md`. Corrected Phase 5 worklist and the
  Phase-6 regression this surfaced (quiz answers leak on every result screen, `QuizFlow.tsx`):
  `docs/plans/phase-5-funding-productisation-kickoff.md`.
- **WIOA spec-alignment: 6 of 7 gaps resolved, 2026-11-25 (same day as the original audit).** The
  original audit found a real architecture gap — `WioaCase` was built per learner-per-course; the
  spec's data model calls it a "Master student WIOA case," singular per student — plus six
  smaller, independent gaps. That architecture gap is now fully resolved: `WioaCase` is a genuine
  per-student master case (eligibility pipeline, documents, appointments, board/contact/staff
  assignment), with a new `WioaCourseCase` holding just the per-course funding pipeline, only
  reachable once the master is `WIOA_ELIGIBLE`. Two migrations applied to staging and verified
  against real (previously duplicated) data; RLS redesigned around the split; every consumer in
  `src/lib/actions/wioa.ts`/`src/lib/data/wioa.ts`/`src/lib/wioa/status.ts` and every WIOA UI
  component rewritten; live-verified end-to-end as Learner, Coordinator, and Partner Staff
  (including the Reports page's funding aggregation — the highest-risk rewrite — and the
  Coordinator-assigns-Partner-Staff flow). The five smaller gaps (matching's fallback chain,
  Age 18+ check, upload audit logging, stale-contact flagging, failed-email logging) are all
  fixed too, the last via its own small migration. Only automation triggers (dashboard-only, one
  missing entirely) remain open, paused on a product decision (dashboard-only-with-fixes vs. real
  notifications). **Merged to `stage` 2026-11-25** via PR #29 (`feature/phase5-funding-productisation`,
  commit `2c2abb7`, merge commit `65e11ca2`) — this line previously said "still uncommitted," written
  in the same commit that merged it; corrected 2026-11-27 during a doc-reconciliation pass, the exact
  kind of drift `docs/MOCKUP-INDEX.md`'s own maintenance rule warns about. Full evidence, what
  changed, and the resume plan: `docs/plans/wioa-spec-alignment-kickoff.md`; Phase 5's own
  feature-by-feature status against the new architecture: `docs/build/PHASE_5_PROGRESS.md`.
- **The active track as of 2026-11-27 is Phase 6's notifications foundation plus WIOA upload-cap
  handling** — plan and worklist in `docs/plans/notifications-and-upload-cap-kickoff.md`, which is
  the local source of truth while Plane is disconnected. Three decisions are closed there and must
  not be reopened: two notification panels rather than one shared, in-app notifications only until
  a verified sending domain exists, and the staff upload action plus learner upload history built
  as ordinary capability rather than reported to NFCAP as a defect (which is why no "override" or
  "reset limit" language appears anywhere in it).

  **Shipped so far:** `CAP-1`/`CAP-2`/`CAP-5` merged to `stage` 2026-11-27 via PR #35 (merge commit
  `0782d5e`) — the upload cap now returns a `WioaActionResult` instead of throwing, writes an audit
  record when it refuses, and has a test proving it fires. That closes Phase 5 feature #6 (Document
  Upload Limits), which had been built since 2026-11-25 but never verified. **On Stage, not Done:**
  `stage` has still never been promoted to `main`, so nothing here is in production.

  **`CAP-3`/`CAP-4`/`CAP-6` are also done** — boards drawn/approved, built, merged to `stage` via
  PR #40 (merge commit `0f4c537`), and manually verified 2026-11-28 against seeded capped-document
  data on `learner@nfcap.demo` (seed data cleaned up afterward). Detail in
  `docs/plans/notifications-and-upload-cap-kickoff.md`. **Pending:** commit `5b12fe8` (docs-only —
  records that verification/cleanup) is on local `stage` but deliberately not pushed; fold it into
  the next task's PR rather than pushing it on its own.

  **`NOTIF-0`/`NOTIF-1`/`NOTIF-2`/`NOTIF-3` are also all done** — split write path (PR #36,
  `2788f4a`), the two panels (learner + staff, same PR #36, `6f904c5`), `EVIDENCE_REVIEWED`
  emission (PR #38, `ee70625`), and WIOA follow-up triggers emitting notifications (PR #39,
  `beb3799`). This whole notifications-foundation-plus-upload-cap track is functionally complete
  on `stage`, not in production. `docs/plans/notifications-and-upload-cap-kickoff.md`'s own "Open
  questions and blocked items" section has since been corrected to reflect this.

  **The product question this track turned on is resolved.** Does any WIOA document requirement
  need more than one file (e.g. "proof of income" = three months of pay stubs)? No — Sadin
  confirmed 2026-11-28 the single-live-file model is correct as-is: a multi-page/month requirement
  gets combined into one PDF before upload, not split across slots. `CAP-3`/`CAP-4`/`CAP-6` were
  built and verified against that answer (detail above and in
  `docs/plans/notifications-and-upload-cap-kickoff.md`).
- **Deployment: self-hosted, VPS + Docker.** Supabase is retained for database and object storage.
  Deploy target was decided 2026-11-01 (VPS + Docker). Replica count is still undecided but isn't a
  blocker — **build for 2+ instances** is already the working assumption everything is built
  against; the final number waits on the Phase 8 scale target.
- The performance audit (`docs/build/PERFORMANCE_PLAN.md`) found 9 issues, F1–F9. **F1–F7 are all
  resolved** — this is a narrower claim than "Phase 0 is done" (see above); don't conflate the two.
  Three items remain open, each deliberately deferred rather than outstanding effort (detail in
  `docs/build/PHASE_0_PROGRESS.md`): Redis + `'use cache'`/`cacheTag` on the curriculum layer
  (blocked on a WIOA-consumer audit), duplicating the staging environment, and the Backup/Restore/
  Recovery Drill (the latter two both blocked on a prod environment existing to duplicate/drill
  against).

## Performance conventions — apply to all new code

These come from `docs/build/PERFORMANCE_PLAN.md` §5. They are cheap to follow per feature and
expensive to retrofit later, which is the entire reason they are written here rather than deferred
to Phase 8.

1. **Never add `export const dynamic = 'force-dynamic'`.** F6, fixed 2026-11-03 — all 15 instances
   resolved (9 removed as redundant, 6 replaced with the scoped `connection()` primitive). Don't
   reintroduce it; use a cached shell with per-user dynamic holes under Suspense instead
   (`cacheComponents` is enabled — see `docs/build/PHASE_0_PROGRESS.md`).
2. **Every route segment gets a `loading.tsx`.** F7, fixed 2026-11-03 — all 31 route segments have
   one, backed by the shared `PageLoading`/`Spinner` in `src/components/ui/`. Keep adding one as new
   routes are built; a retrofit sweep is not free once routes accumulate without it.
3. **Fetch the narrowest shape that works.** F1, fixed 2026-11-03 — `src/lib/data/courses.ts`'s
   `courseInclude` is down to 1 call site (was 13). Do not add new call sites to it; prefer a scoped
   `select`.
4. **No per-entity queries in a loop.** F5, fixed 2026-11-03 — `getProgressByLearner`
   (`src/lib/data/progress.ts:89`) now batches with `where: { learnerId: { in: [...] } } }` and
   groups in memory. Keep following this pattern for new per-entity data fetches.
5. **Keep `'use client'` at the leaves.** 36 of 90 components are client components today.
6. **Nothing inside `$transaction` but database writes.** No uploads, no fetches — a transaction
   holds a Supavisor pooler slot. `src/lib/actions/wioa.ts:187` does this correctly: storage write
   first, then the transaction.

## Error handling convention — Server Actions on data-dependent pages

Added 2026-11-27 after a client demo hit this live on `/coordinator/[caseId]`. A Server Action that
validates by `throw new Error('message')` can have that message silently replaced by a generic,
useless `Minified React error #441` on any page whose component tree shape varies with the data
being rendered (e.g. a form section that disappears entirely once a status goes terminal, or
fields that only render for certain selections) — `cacheComponents` (PPR)'s resumable-tree
reconciliation can mismatch on pages like that, and when it does, a thrown action error gets
swallowed instead of delivered to the client. The validation logic itself isn't broken — confirmed
by checking the production server's own terminal log, which still shows the real message even
though the browser doesn't — but the user sees a crash-looking error with zero actionable
information. Full incident: `CLAUDE.local.md` #11.

**Convention:** for a Server Action that can fail in an *expected* way (validation, business-rule
gating) and is called from a page with data-dependent conditional rendering, return a result
(`{ ok: true } | { ok: false; error: string }`, see `WioaActionResult` in
`src/lib/actions/wioa.ts`) instead of throwing, and have the caller check `result.ok` instead of
try/catch. Reserve `throw` for genuinely unexpected failures (access control, not-found) that
should hit Next's error boundary rather than be shown inline. `advanceWioaEligibilityStatus` and
`updateWioaFunding` already follow this; convert other throw-based actions on similarly
data-dependent pages as you touch them, rather than waiting for another live failure to surface it.

## Known environment issues

- **Several sessions share one working tree — never `git checkout`, `git stash`, or delete a branch.**
  The lead/planner session, the executor session, and any extra terminal all open
  `C:/Users/sthas/Projects/nfcap_lms` — one checkout, one `HEAD`, one set of working-tree files.
  Switching branches in one session changes the files under every other session, and when the files
  involved happen to be **byte-identical across the two branches, `git checkout` does not refuse or
  warn** — it succeeds silently and carries another session's uncommitted work onto the wrong
  branch. Observed 2026-11-27: the lead session nearly moved the executor's in-progress `CAP-1`
  edits (`src/lib/actions/wioa.ts`, `src/app/learner/funding/WioaCaseFeed.tsx`) onto a docs branch
  this way.

  **Read another branch with `git show <ref>:<path>`**, which touches nothing. When you genuinely
  need a second branch checked out, `git worktree add <temp-dir> <branch>` gives it its own
  directory and leaves the shared checkout alone; remove it with `git worktree remove` after.
  `git push <refspec>`, `git fetch` and all `gh` commands are safe — they never touch the working
  tree. `git pull` is safe only when the tree is clean.

  Two corollaries worth knowing: a bare `gh pr create` infers its head from the *currently checked
  out* branch, so from a shared checkout it can open a PR for another session's half-finished work
  — always pass `--head` and `--base` explicitly. And a doc edited by one session sits uncommitted
  in everyone's tree, so `git add .` / `git commit -a` from another session will sweep it into an
  unrelated PR; stage explicit paths.
- **A doc corrected on an unpushed branch is invisible to every other session.** `CLAUDE.md` and
  the `docs/` tree are read by agents at session start from whatever is *checked out*, not from the
  branch where the newest edit lives. On 2026-11-27 four docs commits sat unpushed on
  `docs/notifications-and-upload-cap-kickoff` while the checked-out copy still claimed Phase 5 was
  uncommitted and had no pointer to the active kickoff plan at all — a new session reading
  `CLAUDE.md` would have been actively misled. Land docs corrections promptly rather than
  accumulating them on a local branch, and if you must check, diff them:
  `git diff HEAD <branch> -- CLAUDE.md`.
- **`git` does not work in agent sessions.** The repo is owned by `sthas` but sessions may run as a
  different Windows user, so git reports "dubious ownership" and exits 128. Fix with
  `git config --global --add safe.directory C:/Users/sthas/Projects/nfcap_lms`. Until then, do not
  rely on git to inspect or revert changes.
- **F4 is fixed.** `src/lib/prisma.ts:7` now reads `DATABASE_URL` (port 6543, Supavisor transaction
  mode) rather than `DIRECT_URL`. The `max: 4` pool cap and the retry extension in that file were
  originally workarounds for the wrong connection string; whether they're still needed with the fix
  in place hasn't been re-evaluated.
- **`next.config.ts`'s Sentry wrapping is gated to `NODE_ENV === 'production'`** (fixed 2026-11-17).
  `withSentryConfig` only earns its keep when `SENTRY_AUTH_TOKEN` is set (CI/deploy, for source-map
  upload), but it was running its bundler instrumentation on every `next dev` cold compile regardless
  — that was the entire cause of ~15-20s first-loads per route in dev (e.g. `/login` took 18.9s, 17.9s
  of it in Next.js itself). Gating it to production dropped that to ~1-2s per route, with zero change
  to production builds, CI, or deploys. Don't remove the gate to "simplify" the config — dev was never
  using what it bought.
- **The active `gh` account drifts to `anishb-nepa` on its own between commands** (observed twice,
  2026-11-27) — not something this session changed deliberately. `anishb-nepa` lacks merge
  permission on this repo (by design: Manjila's PRs are approved by Anish, not merged by him), so a
  `gh pr merge`/`gh pr create` can fail or silently act as the wrong identity. Check
  `gh auth status` before any `gh` write operation and `gh auth switch --user manjila-tech` first if
  it shows `anishb-nepa` active — git commit authorship (`git config user.name`) is separate and
  usually stays correct as `manjila`, but the `gh` CLI's active account is what actually
  pushes/merges/comments on GitHub's side.
- **`cacheComponents` (PPR) has a real, open, unfixed bug on every dynamic `[param]` route under
  `/admin`, `/coordinator`, and `/partner`** — full writeup, root cause, and what's been tried:
  `docs/build/DEFECTS_AND_HARDENING.md` `D-11` (related: `D-1`, `D-3`). React throws `Couldn't find
  all resumable slots by key/index during replaying` and falls back to a full client-side
  re-render — confirmed 2026-11-30 via local repro (real production build, real browser) to fire on
  **every single render** of those routes, including a page stripped to nothing but its own route
  param. Root cause: the shared staff-shell layout has 3 nested dynamic Suspense holes at once
  (sidebar footer's `ResolvedNavUser`, header's `ResolvedStaffHeaderMenus`, the page's own dynamic
  content) — more than Next `16.3.4`'s PPR resume mechanism reliably reassembles. Usually invisible
  to a real user (sub-second silent recovery); the only place it causes real failures is in
  Playwright e2e tests, where a slow-recovery run on a contended CI runner can exceed the test
  timeout.

  **Not fixed yet** — two things tried and confirmed insufficient: widening the one affected e2e
  suite's retry/timeout budget (still failed most runs), and merging the header's 2 Suspense
  boundaries into 1 (kept as a legitimate minor cleanup regardless, but the sidebar footer's own
  boundary means the total nested-hole count didn't actually drop). `tests/e2e/wioa-status.spec.ts`
  — the one e2e test that happened to navigate to a dynamic route under these layouts — is
  **quarantined** (`test.describe.skip`) rather than left flaky, pending either the Next.js
  `16.3.4` → `16.4.6` upgrade or fully unifying all 3 dynamic holes into 1 (both real, scoped,
  not-yet-attempted fixes — see `D-11` for the tradeoffs of each).

  **The practical risk going forward:** no *other* e2e test currently navigates to a dynamic route
  under these three layouts (checked 2026-12-01), so a normal UI/code fix with no new e2e coverage
  of those routes is unaffected. Writing a **new** e2e test that does navigate to one (a funding
  section, document review, a board-detail page, a partner trainee page, etc.) will hit this exact
  same flake — it's a property of the route pattern, not of `wioa-status.spec.ts` specifically.

## Conventions

- Prettier + ESLint are configured; run `npm run format` and `npm run lint`.
- Prisma client is generated to `src/generated/prisma` — it is **gitignored** (not checked in, despite
  older notes): a fresh clone or `git worktree` needs `npx prisma generate` after `npm install`,
  or `next build` fails with "Can't resolve `@/generated/prisma/enums`". It is also **large**. Exclude it
  from searches; grepping `src/` without excluding it returns the whole inlined schema.
- Code comments reference docs by repo-relative path (`docs/<folder>/<file>`). Keep that habit.
- Vitest + Playwright are installed (`tests/unit/`, `tests/e2e/`), wired into `.github/workflows/ci.yml`.
  Running them needs a local Docker Postgres (`docker-compose.test.yml`) — not available in every
  agent sandbox; CI has it.

## Browser automation (agent-browser)

For ad-hoc manual checks against the running dev server — not a replacement for the Playwright
suite in `tests/e2e/`, which stays the source of truth for regression coverage. `agent-browser` is
a global CLI (`npm install -g agent-browser`, already installed on this machine), not a project
dependency — nothing to add to `package.json`.

1. Start the dev server first: `npm run dev` (default `http://localhost:3000`). agent-browser does
   not start it — it only drives a browser against whatever's already listening.
2. Drive it against that URL:
   ```
   agent-browser open http://localhost:3000/learner
   agent-browser snapshot -i
   agent-browser click @e1
   agent-browser screenshot shot.png
   agent-browser close
   ```
3. Useful for the kind of thing `CLAUDE.local.md` mistake #1 and #5 describe — actually looking at
   a real route with real (not seed-shaped) data before calling a board "done."

## Development approach and Plane (added 2026-11-18, OPS-177)

How we work, on top of everything above. **Read `docs/DEV-APPROACH.md` after `docs/HANDOFF.md`.** It
does not change scope: the build plan in `docs/client/` stays the source of what we build.

- **Two sessions, never one.** The **lead / QC** session owns the design canvas (sitemap, design direction,
  journeys, all mockups), writes a brief per ticket and checks the builder's work against the boards; it
  does not build. The **builder** session builds one ticket per branch and ends every handoff with a
  "Not verified" list; it does not check its own work.
- **Gates in order, each approved before the next:** sitemap (NFCAP-3) → design direction (NFCAP-4) →
  user journeys (NFCAP-5) → all mockups on the canvas (NFCAP-6) → build.
- **Plane is the board** (project NFCAP, workspace `zunkireelabs`). No work without a ticket; search before
  creating. Use `/project-pm` for "status", "what's mine?", "start NFCAP-n", "sync". Plane setup per
  machine: `INSTALL.md`.
- **Branches and states:** `feature/NFCAP-n-short-name` → PR `NFCAP-n: …` to `stage` → `main`.
  In Progress → QC Accepted (lead's acceptance comment) → In Review (PR open) → On Stage (merged to
  `stage`) → Done (live in production). Only Sadin moves a ticket to Client Review.
- **The approver is never the pusher.** Anish approves Manjila's PRs.
- **Approved plans go to `docs/plans/` or the ticket straight away**, never only in chat.
- `tasks/TRACKER.md` is generated by `/project-pm sync`, never hand-edited. While this repo is public,
  don't commit it.

## Agent skills

### Issue tracker

Issues are tracked as local markdown files under `.scratch/<feature>/` — a stand-in while Plane
isn't connected in this environment. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
