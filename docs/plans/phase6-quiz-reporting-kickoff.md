# Phase 6 remaining work — Admin Reporting Depth (#6) and Quiz Engine Depth (#8)

**Status: both built, 2026-12-09. PR #56.** Feature #8 was browser-verified end-to-end against
real seeded data (`learner@nfcap.demo` on Safety & Tools — draw count, scoring, and shuffle across
attempts all confirmed live). Feature #6 is not yet browser-verified and its two new unit test
files haven't run (no local Docker Postgres available where this was built) — see
`docs/build/PHASE_6_PROGRESS.md`'s 2026-12-09 status update for the exact gap. The open-question
section below (`EnrollmentSnapshot`) is still genuinely open — building #6 deliberately left the
model untouched rather than deciding unilaterally.

Planning pass, 2026-12-09. Not started yet — this is the investigation + task breakdown, written
before touching code, per `docs/DEV-APPROACH.md`'s gate-before-build convention. Plane isn't
connected in this environment (`CLAUDE.md`'s Agent skills section), so this doc is the ticket.

## Feature #8 — Quiz Engine Depth (32h scoped)

### Correction to existing tracking

`docs/build/DEFECTS_AND_HARDENING.md`'s `D-2` said the quiz reveals answers on every retake and
`maxAttempts` isn't enforced. **Both are already fixed** (commit `ee39e4f` or earlier,
2026-11-29) — `recordQuizAttempt` (`src/lib/actions/progress.ts:236`) counts `QuizAttempt` rows
and rejects a new attempt past `Assessment.maxAttempts`; `QuizFlow.tsx`'s `canRevealAnswers`
correctly withholds the correct answer until the learner has passed or genuinely run out of
attempts. Moved to Resolved in that file. This sat stale in Open for two weeks.

### What's actually left

The real gap is narrower than the client scope doc's full 32h line item suggests:

1. **No admin UI to configure a quiz's settings at all.** `Assessment` has `passThreshold`,
   `maxAttempts`, `questionsPerAttempt`, `randomizeOrder` — but `createCourse`
   (`src/lib/actions/courses.ts:60`) only ever sets `passThreshold: 0.75`; the other three are
   stuck at their schema defaults (`null`, `null`, `false`) forever, for every course, because
   nothing ever writes to them. `QuizBankView.tsx` (admin) only *displays* `maxAttempts` as text —
   there's no form control and no server action to change it.
2. **The question-bank draw/randomization logic exists and is correct, but nothing calls it.**
   `getQuizForAttempt` (`src/lib/data/quiz.ts:41`) does exactly what the feature asks — draws
   `questionsPerAttempt` questions at random, shuffles if `randomizeOrder` is set, reproduces
   today's behavior exactly when both are unset — but it has **zero callers**. The live
   `QuizFlow.tsx` still gets its question list from the course's full, fixed-order set via a
   different data path entirely (`getCourseBySlug`'s `mapCourse`).

Both of these were already true at Layer 1 design time (`docs/build/LAYER1_DATA_MODEL_DESIGN.md`)
and both comments in the code (`quiz.ts:38-40`, `QuizFlow.tsx:20-22`) say so explicitly — this
isn't a regression, it's always been the known remaining half of the feature.

### Task breakdown

| # | Task | Rough effort |
| - | --- | ---: |
| 1 | `updateAssessmentSettings` server action — admin-gated, sets `passThreshold`/`maxAttempts`/`questionsPerAttempt`/`randomizeOrder` on a course's `Assessment`. | 3h |
| 2 | Edit controls in `QuizBankView.tsx` (or wherever course settings live) for those four fields, replacing the current read-only text. | 4h |
| 3 | Swap `QuizFlow.tsx`'s question source from the full fixed list to `getQuizForAttempt`, keeping the null/false-reproduces-today's-behavior guarantee the function was already built for. Scoring logic (`correct/total`) needs no change — it already derives `total` from the question list it's handed. | 4h |
| 4 | Unit tests: drawn-count matches `questionsPerAttempt`, shuffle isn't deterministic, `maxAttempts` boundary (already has some coverage — check `tests/unit/` before writing new ones). | 3h |
| 5 | Manual verification via `agent-browser`: configure a course to draw 5 of 10 questions, randomized, confirm two attempts show different orders/subsets. | 1h |

**Total: ~15h remaining**, against the original 32h scoped — most of the budget (attempt-limit
enforcement, answer-leakage gating, the core shuffle/draw logic itself) is already spent and done.

## Feature #6 — Admin Reporting Depth (28h scoped)

### What already exists and is reusable

- `getProgressByLearner` (`src/lib/data/progress.ts:151`) — already batched (one query for N
  learners, per `CLAUDE.md`'s performance conventions), returns `completedLessonIds`,
  `quizAttempt`, `timeSpentSeconds`, `certificateId` per learner per course. This is most of the
  per-learner building block a cohort rollup needs, already built for a different consumer
  (Admin's Dashboard/Learners roster).
- `Cohort`/`CohortMembership` (`prisma/schema.prisma:979`) — already has a real admin UI
  (`CohortsView.tsx`) for creating cohorts and assigning members. Nothing new needed here.
- `CompletedLesson.completedAt`, `QuizAttempt.submittedAt`, `Enrollment.enrolledAt`,
  `Certificate` — all per-row timestamps, already live.

### The `EnrollmentSnapshot` model is architecturally unnecessary — recommend dropping it

`EnrollmentSnapshot` (`completionPercent`, `capturedAt`, FK to `Enrollment`) was clearly meant to
back a completion trend chart with periodic snapshots. But `CompletedLesson` rows already carry
their own `completedAt` — so "completion % as of any past date" is just `count(CompletedLesson
WHERE completedAt <= date) / totalLessons`, computed at query time. A trend line is a series of
those counts at different cutoffs, not a series of stored snapshots.

This is the same principle `CLAUDE.md`'s Phase 1 section already applied and named explicitly —
**Hour-Derivable Progress History** was satisfied with *zero code change* for exactly this reason
("per-row timestamps already exist; no counter field anywhere in the schema"). `EnrollmentSnapshot`
quietly reintroduces the pattern that feature deliberately avoided: a point-in-time snapshot table
that needs its own cron job to stay current and can drift stale between runs, when the real data
to derive it from was already there.

**Recommendation: don't write to `EnrollmentSnapshot` at all — compute everything live from
existing tables, and drop the model in a follow-up migration once reporting is built and nothing
depends on it.** This avoids a new cron job, a new write path, and a staleness risk, for no loss
of capability. **This is a schema decision, not a unilateral call to make while executing** —
flagging it here rather than just doing it.

### Task breakdown

| # | Task | Rough effort |
| - | --- | ---: |
| 1 | `getCohortCompletionTrend(cohortId)` — for each member, reconstruct completion % at weekly checkpoints since cohort start, averaged across the cohort. Derived from `CompletedLesson.completedAt`, no snapshot table. | 6h |
| 2 | `getTimeToComplete(cohortId)` — avg(`Certificate.issuedAt` − `Enrollment.enrolledAt`) across members who finished; separate stat per course if a cohort spans more than one. | 3h |
| 3 | `getAtRiskLearners(cohortId)` — flag members whose last activity (`max(CompletedLesson.completedAt, QuizAttempt.submittedAt, LessonTimeSpent.updatedAt)`) is N days stale, or whose completion pace trails the cohort median. | 5h |
| 4 | Rebuild `/admin/analytics` (currently `AdminPlaceholderScreen`) into a real page: cohort selector, trend chart, time-to-complete stat, at-risk list. **Load the `dataviz` skill before building the chart** — this repo already triggers it for any chart/dashboard work. | 8h |
| 5 | Unit tests against known fixtures for all three aggregation functions. | 4h |
| 6 | Migration dropping `EnrollmentSnapshot` (only after the above ships and nothing references it) — separate PR, not bundled with the feature build. | 2h |

**Total: ~28h** — roughly matches the original estimate; the `getProgressByLearner` reuse saves
some but the three new aggregations and the chart page are real net-new work.

## Open question before building either

**Do you want to proceed with dropping `EnrollmentSnapshot`, or keep the model in the schema
(unused) and just build reporting around it without touching it?** Dropping it is a migration
against live-equivalent data — low risk (nothing reads or writes it today) but still a schema
change worth a yes before it's included in a PR.
