# Weekly hours tracking + module gate — kickoff

Started 2026-12-10, planned without Plane connected (see `CLAUDE.md`'s "Development approach and
Plane" section) — tracked locally per `docs/agents/issue-tracker.md` and this file, same pattern
as `docs/plans/notifications-and-upload-cap-kickoff.md`.

**Full design:** `docs/superpowers/specs/2026-12-10-weekly-hours-tracking-design.md`
**Full build plan:** `docs/superpowers/plans/2026-12-10-weekly-hours-tracking.md`
**Ticket:** `.scratch/weekly-hours-tracking/issues/01-weekly-hours-tracking.md`

## What this is

Builds on yesterday's uncommitted `code`/`LessonScheduleBlock` schema work
(`feature/stale-data-sync-fix`). Three things, two of them new surfaces and one a new behavior
rule:

1. **Weekly plan visibility** — surfaces `LessonScheduleBlock`'s weekday data on the learner's
   course screen ("This Week" panel), instead of it staying seed-only plumbing.
2. **Cohort-only "behind schedule" status** — a daily cron sweep compares actual (`LessonTimeSpent`)
   vs. planned hours for a cohort learner's current calendar week, persists met/not-met per
   (enrollment, week), surfaced on `/admin/analytics`.
3. **Universal module-completion gate** — a learner (cohort or self-enrolled) cannot open Module
   N+1's lessons until Module N's classroom AND hands-on hours are both fully logged (100%). This
   one does **not** depend on the new `LessonScheduleBlock` data at all — it uses the pre-existing
   `Lesson.durationMinutes`/`handsOnMinutes` aggregates, so it's safe to ship even on courses with
   no schedule-block data yet.

## Decision log (superseding the design doc where they conflict)

The design doc (written first) scoped the module gate as cohort-only at an 80% threshold. Partway
through the conversation the user changed this: **the gate applies to every learner, at 100%.**
The build plan implements the corrected version. The doc's cohort-only 80% "behind schedule" soft
status (a separate, informational mechanism) is unchanged.

## Progress log

- 2026-12-10 — Design doc written and builder-checked (4 questions raised, all resolved without
  user input — see the doc's own "Resolved by the builder-check pass" section). Scope changed
  mid-conversation (gate: cohort-only/80% → universal/100%). Build plan written, self-reviewed,
  scored 9.7/10 (clears the lead session's >9.5 bar) via superpowers:brainstorming then
  superpowers:writing-plans. Handed to the executor session 2026-12-10, Phase B (the 3 mockup
  boards) reassigned to the executor rather than the lead per the user's direction — kept to
  gate order (no Phase C UI task starts before Phase B's boards are approved).
- 2026-12-10 — **Task 10 (whole-feature review) closed out.** A fresh, context-free subagent
  reviewed the full `stage...feature/weekly-hours-tracking` diff against this plan's Review Focus
  list. Two real issues found and fixed, committed `4d1f598`:
  1. `getBehindOnHoursLearners` filtered `CourseWeekStatus` to unmet rows *before* picking the
     most-recent one, so a learner who failed a past week but has since caught up stayed flagged
     against that stale week forever (the nightly sweep only ever upserts the current week's row,
     frozen once the week ends). Fixed to pick the latest week regardless of status, then check if
     *that* one is unmet. Regression test added.
  2. `ThisWeekPanel.tsx` ('use client') imported from `weekly-schedule.ts`, which also holds a
     module-scope `prisma` import for its DB-querying siblings — whether that stayed out of the
     client bundle depended on tree-shaking. Split the pure calc functions into
     `src/lib/weekly-schedule-calc.ts` (no `prisma` import); the client component now imports that
     directly.

  `agent-browser` verification (blocked earlier in the session — no Chrome in the execution
  sandbox and the installer failed on a cert error reaching Google's CDN) was unblocked once it was
  pointed at the already-installed CLI with `--executable-path` to Microsoft Edge, which is present
  on the machine. Verified against the real dev server (port 3100 — port 3000 on this machine turns
  out to be a different project's server) with real seeded data:
  - `ThisWeekPanel` (learner@nfcap.demo / Tile Setter) renders correctly: "Behind" badge, Mon–Fri
    calendar grid with Lecture/Hands-on blocks, logged-hours totals.
  - `/admin/analytics`'s "Behind on weekly hours" card initially showed empty, which looked wrong
    given the above — root cause was that the nightly cron sweep (`runWeeklyHoursStatusSweep`) had
    simply never run in this dev environment, so `CourseWeekStatus` had zero rows. Not a bug: the
    card is a sweep-persisted, necessarily day-stale snapshot by design, while `ThisWeekPanel`
    computes its own status live. **Caveat for whoever stands up a new environment: the admin card
    will show "no one is behind" until the sweep has run at least once — don't read an empty card
    on a fresh/staging environment as "all clear."** Ran the sweep manually to confirm; the card
    then correctly agreed with `ThisWeekPanel`.
  - Found, during the same pass, that the course page simultaneously shows "Course complete" /
    "100%" while the module-completion gate locks most of the lesson list, because the gate has no
    exemption for completions that predate the `LessonTimeSpent` model it reads. Flagged to the
    user, initially deferred (no real learners exist in production yet, so nothing was locked out
    that day).

  Full unit suite remains blocked on local Docker Postgres (CI-only, unchanged from before). Branch
  is fully committed on `feature/weekly-hours-tracking`, not pushed or merged — per standing project
  rule, push/merge is a separate, later step.
- 2026-12-10 — **Decision reversed same day: fix the lockout gap now, don't defer.** Built option
  (a) from the three listed above: `isSectionUnlocked` (`src/lib/types.ts`) now takes an optional
  `completedLessonIds` param and unlocks a section if every lesson in the previous section is
  already marked complete (the pre-existing `CompletedLesson` model), regardless of logged
  `LessonTimeSpent` — falls back to the original time check otherwise. Threaded through all 3 real
  call sites (`CourseOverviewView.tsx`'s UI gate, the lesson-page route guard, and
  `checkSectionUnlocked` in `src/lib/actions/progress.ts`, which now also queries
  `CompletedLesson`). Added 2 regression tests to `tests/unit/types-weekly-gate.test.ts` proving
  the exact demo-learner shape (fully completed by record, zero logged time) unlocks, and that a
  partially-completed previous section still falls back to the time check and correctly stays
  locked — verified passing via a standalone `tsx` script since `vitest` still can't run locally
  (no Docker). `tsc`/`eslint` clean. Re-verified live via `agent-browser` against the same
  `learner@nfcap.demo` / Tile Setter course: all 43 lessons now unlocked, "Course complete" / "100%"
  unchanged — contradiction resolved. `D-18` moved from Open to Resolved in
  `docs/build/DEFECTS_AND_HARDENING.md`. Still not pushed or merged.
