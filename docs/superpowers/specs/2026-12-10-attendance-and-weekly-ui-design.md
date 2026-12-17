# Admin-verified attendance + weekly-hours UI clarity — design

## Intent and why

The weekly-hours-tracking feature shipped yesterday (`feature/weekly-hours-tracking`, not yet
merged) is functionally correct but surfaced three real problems once the user tried it against
real seed data:

1. `CourseOverviewView.tsx`'s lesson list is one flat 43-row list across 10 sections — no per-week
   grouping, no sense of progress per week. "Looking bad," in the user's words.
2. `ThisWeekPanel`'s calendar chips show correct data (confirmed against the source spreadsheet)
   but are bare hour totals with no lesson name and no link back to the lesson — "still confusing"
   even once the data was confirmed correct.
3. The module-completion gate's lock state is a bare lock icon + "unlocks after X" — no quantified
   progress toward unlock.

Working through #3 with the user surfaced a fourth, more serious problem: **hands-on time is
pure self-report with zero verification.** `recordHandsOnMinutes` (`src/lib/actions/progress.ts`)
lets a learner type any number of minutes and submit it — no day-of-week check, no instructor
confirmation, nothing stopping a learner from certifying hands-on trade training they never
attended, any day, instantly. Checked via `git log --all` across every branch and every doc in
this repo — no prior design or implementation of attendance verification exists anywhere. This is
new scope, not a recovery of lost work.

This document covers all four together since the user asked for them as one pass, and the fourth
item changes the shape of `ThisWeekPanel` and the lock UI anyway (both need to show
Admin-attendance status, not self-report status).

## Goals

- Lesson list on `/learner/courses/[courseId]` groups by section ("week"), collapsible, with a
  per-week progress indicator — not one flat list.
- `ThisWeekPanel` chips name their lesson and link to it.
- A locked section's UI shows quantified progress toward unlock (e.g. "7.5 of 10h logged, 2.5h to
  go"), not just a lock icon.
- Hands-on time can no longer be self-reported by the learner. It is recorded only by Admin,
  per lesson, and only once that lesson's scheduled hands-on day has actually arrived.
- Every learner lands in a cohort automatically and promptly, so "no cohort yet" becomes a rare
  operational gap rather than an expected, indefinite state this feature has to design around.

## Non-goals

- Changing the gate's 100%-of-planned-minutes threshold. Confirmed with the user: the rule is
  fine, only its presentation needed to change.
- Self-paced (no-cohort) learners as a distinct, permanently-supported population. Per the user's
  explicit decision, this is designed out of existence going forward (see Decisions #5) rather than
  accommodated.
- Any change to classroom/lecture time tracking (`recordLessonTime`'s heartbeat mechanism). It
  stays exactly as-is — no day-of-week restriction, self-tracked, already correct.
- Changing `isSectionUnlocked`'s actual comparison logic (classroom seconds + hands-on seconds vs.
  planned minutes). Unchanged — only who is allowed to write `handsOnSeconds` changes.
- A general attendance/scheduling system beyond this one gate. This is scoped to the hands-on
  minutes the module-completion gate already reads.

## Anti-goals (would make this a failure even if it technically works)

- An Admin UI for marking attendance that's slower or more tedious than the self-report it
  replaces — if marking attendance for a full cohort's Friday session takes meaningfully longer
  than the self-report flow did, Admins won't keep up with it and learners will be stuck for real.
- Silently discarding already-logged historical `handsOnSeconds` rows written by learners before
  this change. Those stay as-is; only new writes are restricted to Admin.
- A learner stuck indefinitely because no cohort is active when they register. The `isActive`
  cohort flag must make "no cohort is currently active" a visible, catchable Admin mistake, not a
  silent dead end.

## Constraints

- Four roles exist in this system: Learner, Admin, WIOA Coordinator, Partner Staff. There is no
  "Instructor" role. Per the user's decision, Admin is who marks attendance — no new role is
  introduced.
- `CohortMembership` is independent of `Enrollment` today; nothing currently links them
  automatically. `setLearnerCohort` (`src/lib/actions/cohorts.ts:148`) is the only write path, and
  it is Admin-only, called from nowhere automatic.
- Yesterday's design doc (`2026-12-10-weekly-hours-tracking-design.md`) explicitly ruled out using
  `Enrollment.enrolledAt` as a calendar anchor ("set lazily... cannot anchor 'week 1' for calendar
  purposes") and explicitly scoped self-paced learners out of calendar-based tracking. This design
  doesn't revisit that — it makes self-paced learners not exist going forward instead (Decision #5),
  which is consistent with, not a reversal of, that constraint.
- `isSectionUnlocked` (`src/lib/types.ts:139`) and `recordHandsOnMinutes`
  (`src/lib/actions/progress.ts:250`) are the two places hands-on minutes flow through today; both
  are touched by this change.
- `LessonTimeSpent` already has `handsOnSeconds`, already read by the gate — reused rather than
  replaced (Decision #2).

## Approaches considered

**Attendance storage: extend `LessonTimeSpent` (chosen) vs. a new `LessonAttendance` table.**
Extending the existing model with two audit columns (`handsOnMarkedByAdminId`,
`handsOnMarkedAt`) means `isSectionUnlocked` needs zero logic changes — it already reads
`handsOnSeconds`, this just restricts who can write it. A separate table would mean the gate reads
two sources for the same number with no behavioral difference to show for it. Chosen: extend
`LessonTimeSpent`.

**Cohort assignment: explicit `isActive` flag (chosen) vs. inferring from `startDate`/`endDate`
ranges.** An explicit flag means exactly one unambiguous "current" cohort at a time, toggled by an
Admin action — same atomic-swap pattern `setLearnerCohort` already uses. Inferring from date
ranges breaks the moment two cohorts overlap, a date field is forgotten, or no cohort's range
currently contains "today" — real failure modes with no corresponding benefit. Chosen: explicit
`isActive` boolean.

## Decisions made (in conversation, not reopened here)

1. **Lesson-list grouping.** Per-section ("week") grouping, collapsible, with a per-week progress
   indicator, replacing the current flat list. Exact visual treatment left to the builder.
2. **Hands-on attendance is Admin-marked, per lesson, feeding the gate directly.** Not a separate
   verification layer — Admin's mark *is* what populates `LessonTimeSpent.handsOnSeconds` for that
   lesson (full credit of `lesson.handsOnMinutes` at once; attendance is pass/fail per lesson, not
   a partial-minutes entry). The learner's own "Log hands-on time" input and `recordHandsOnMinutes`
   self-report path are removed entirely, not left as a parallel/fallback path.
3. **Gate threshold stays at 100%.** Only the UI changes — a locked section shows quantified
   progress ("X of Yh logged, Zh to go") instead of a bare lock state.
4. **Admin can only mark a lesson's hands-on attendance once the real calendar date reaches that
   lesson's section's scheduled hands-on weekday** (e.g., can't mark Friday's session on the
   preceding Monday, because it hasn't happened yet). "That week" means the learner's current
   cohort week, computed the same way `getCurrentCohortWeekNumber`
   (`src/lib/data/weekly-schedule.ts:64`) already does, from `Cohort.startDate`.
5. **No self-paced learner concept.** Rather than build calendar-gating logic for learners with no
   cohort, every learner is auto-assigned to the active cohort at registration (new scope, this
   design). A learner with no cohort membership becomes an operational gap (no active cohort was
   set when they registered) rather than a permanently-supported state the gate has to handle.
6. **Active-cohort mechanism:** add `Cohort.isActive` (boolean, default `false`). Setting one
   cohort active atomically unsets any other (same transaction pattern as `setLearnerCohort`'s
   cohort swap). Registration assigns the new learner's `CohortMembership` to whichever cohort
   currently has `isActive = true`; if none does, the learner is left unassigned — a condition
   Admin should be able to see and fix, not something this design silently papers over.
7. **ThisWeekPanel calendar chips** must display their lesson's title and link to that lesson
   (`/learner/courses/[courseId]/lessons/[lessonId]` or whatever the existing lesson route is) —
   not just a bare "Hands-on 1h" hour total.
8. **Gating weekday, when a lesson's hands-on block is split across more than one scheduled day**
   (the schema allows it; not exercised by real seed data today — every seeded lesson's hands-on
   block is a single Friday entry). Gate on the *latest* scheduled hands-on weekday for that
   lesson, never the earliest — the earliest would let Admin certify a day that hasn't happened
   yet, defeating the point of this feature.
9. **Admin can mark attendance any time on or after the scheduled weekday has arrived**, not only
   on that exact day — a learner who falls behind and catches up later still needs to receive
   credit for a session that already happened. "Today ≥ scheduled weekday," not "today ==
   scheduled weekday."
10. **Marking attendance is an upsert.** Admin re-marking a lesson overwrites
    `handsOnMarkedAt`/`handsOnMarkedByAdminId`. No separate unmark action in this pass.
11. **Backfill existing cohortless learners.** The migration that adds `Cohort.isActive` also
    assigns every learner who currently has no `CohortMembership` row into the active cohort, as a
    one-time step — not left as a pre-existing gap. Same treatment as any newly-registering learner
    going forward.

## What's left to the builder

- Exact visual design of the collapsible per-week lesson list and its progress indicator (item 1)
  — reuse existing admin-ui/learner UI primitives already in the codebase rather than inventing new
  ones.
- Exact wording/placement of the quantified unlock-progress UI (item 3) and the Admin
  attendance-marking screen's placement (likely an addition to the existing per-learner admin view,
  `src/components/admin/LearnerProfileView.tsx`, rather than a new top-level screen — builder's
  call unless a better existing surface fits).
- Exact migration for `Cohort.isActive` and `LessonTimeSpent.handsOnMarkedByAdminId` /
  `handsOnMarkedAt`.
- Where in the registration flow the active-cohort auto-assignment call goes (signup action,
  post-confirmation, wherever the learner's account is first fully created).
- Whether marking attendance for a lesson should be a single action per learner per lesson, or
  support a batch action across a roster for one Friday session (the per-learner mark is the
  decided granularity — a batch *UI* convenience on top of that is an implementation nicety, not a
  behavior change, and left to the builder's judgment on whether it's worth it in this pass).
