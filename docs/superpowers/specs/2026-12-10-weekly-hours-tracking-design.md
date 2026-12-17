# Weekly hours tracking — design

## Intent and why

A course is already broken into weekly modules (`Section` = one week) with a literal day-by-day
schedule underneath each lesson (`LessonScheduleBlock`: which weekday, LECTURE/HANDS_ON/REVIEW,
how many minutes) — added yesterday, currently seed/import-only, read by nothing in the app.
Separately, the app already tracks actual time-on-task (`LessonTimeSpent`: classroom seconds via
heartbeat, hands-on seconds via manual entry). The two have never been compared, and the weekly
structure itself is invisible to everyone. This closes that gap: surface the week, compare actual
vs. planned hours against it, and persist a met/not-met status per learner per week so staff can
report on who's falling behind.

## Goals

- Show a cohort-enrolled learner which week of their course they're in, what that week calls for
  (which lessons, which days, how many hours), and whether they're on pace.
- Show staff (via the existing `/admin/analytics` reporting page) which learners are behind on
  hours, with history — not just a live snapshot.
- Do this without touching the existing heartbeat/hands-on-entry mechanisms (`recordLessonTime`,
  `recordHandsOnMinutes`) — they're correct and untouched.

## Non-goals

- Self-enrolled (no-cohort) learners getting a met/not-met status. They see the weekly plan as a
  syllabus only — there's no calendar date to be "behind" relative to.
- A day-by-day trend chart. The persisted status is one row per (learner, course, week), not a log
  of every day's reading.
- Changing how `LessonTimeSpent` or `LessonScheduleBlock` are populated — both already work.
- Any change to the WIOA funding/eligibility pipeline. This has no WIOA concept today and this
  feature doesn't add one.

## Anti-goals (would make this a failure even if it technically works)

- Flagging learners "behind" on rounding noise from heartbeat/manual-entry imprecision. (→ 80%
  threshold, not 100%.)
- A table nobody reads because reporting quietly reverts to live derivation later, the way
  `EnrollmentSnapshot` did. This is why we persist here: unlike Phase 6's numbers, "hours logged as
  of a past date" cannot be reconstructed after the fact from `LessonTimeSpent`'s running totals —
  there is no live-derivation fallback if this table goes unused.

## Constraints

- `Enrollment.enrolledAt` is set lazily (first interaction with the course), not a scheduled start
  date — cannot anchor "week 1" for calendar purposes.
- `CohortMembership` is independent of `Enrollment`; a learner can be enrolled with no cohort.
  Calendar-anchored tracking is only meaningful for cohort members.
- `courseInclude` (src/lib/data/courses.ts) has exactly one call site per CLAUDE.md's performance
  conventions — new reads of `scheduleBlocks` must use their own scoped `select`, not join into it.
- Two cron routes already exist (`src/app/api/cron/wioa-follow-up`,
  `src/app/api/cron/data-retention`) — new scheduled work follows that same pattern (a route under
  `src/app/api/cron/`, triggered by the existing scheduler/cron config, not a new mechanism).

## Decisions made (in conversation, not reopened here)

1. **Calendar anchoring only for cohort learners.** Self-enrolled learners get the weekly
   breakdown as a display-only syllabus; no met/not-met is computed or stored for them.
2. **Pathway courses run back-to-back for a cohort, no gaps.** `Cohort.startDate` is day one of
   the whole pathway. A course's own week 1 starts however many weeks into the pathway fall after
   every earlier-`pathwayOrder` course's own week-count (its number of `Section`s). This is an
   assumption, not verified against a real NFCAP schedule — flagged to the user as the one thing
   that could be wrong; if cohorts actually have gaps/breaks between courses, the offset
   calculation needs a per-cohort-per-course override, not a pure pathway-order sum.
3. **Actual-vs-planned split.** Classroom actual (`LessonTimeSpent.seconds`) compares against
   planned LECTURE + REVIEW minutes; hands-on actual (`handsOnSeconds`) compares against planned
   HANDS_ON minutes. Two separate numbers, matching the existing split everywhere else in the
   code (`timeSpentSeconds` vs `handsOnSecondsSpent`).
4. **Status is computed daily by a cron job and persisted — not computed live.** Needed for
   reportability/history (see anti-goals).
5. **Threshold: 80% of the current week's planned hours, prorated to the current weekday.**
   Proration uses the specific `LessonScheduleBlock` minutes falling on or before today's weekday
   within the week (not a flat day-count fraction) — e.g. if week 3 plans 2hrs Mon + 1hr Wed + 2hrs
   Thu and today is Wednesday, the expected-by-now figure is 3hrs (Mon+Wed), not 3/5 of the week's
   total. This is a builder-level implementation detail, not reopened with the user.
6. **Persisted table: one row per (enrollment, week), overwritten daily**, not an append-per-day
   log. Current status, not a trend. History of *which week* a learner fell behind is retained
   (one row survives per week once that week ends), just not a day-by-day log within a week.
7. **Surfaces:**
   - Learner: a "This Week" panel on the course screen (exact component TBD by builder — likely
     `CourseOverviewView.tsx`, which already renders per-section/lesson structure) showing the
     week's plan and actual-vs-planned with a met/not-met badge.
   - Staff: a new "behind on hours" list added to the existing `/admin/analytics` page (Phase 6
     reporting, `src/lib/data/reporting.ts` + its admin view), alongside the at-risk flagging
     already there.

## What's left to the builder

- Exact new Prisma model name/fields for the persisted weekly status (e.g. `CourseWeekStatus`:
  `enrollmentId`, `weekNumber`, `classroomMet: Boolean`, `handsOnMet: Boolean`, `checkedAt`, unique
  on `[enrollmentId, weekNumber]`, upsert semantics).
- The exact pathway-week-offset calculation (helper function, where it lives — likely
  `src/lib/data/` alongside `courses.ts`/`progress.ts`).
- The cron route's exact iteration strategy (which cohorts/enrollments it walks each run) and
  whether it needs batching given CLAUDE.md's "no per-entity queries in a loop" convention —
  must batch, same pattern as `getProgressByLearner`.
- Whether the "This Week" panel reads the persisted status or computes a live display number for
  "right now" convenience while still relying on the persisted row for the met/not-met badge
  itself (the persisted row is daily-granularity, so "today's live hours" vs. "yesterday's saved
  status" may differ slightly within the same day — builder's call how to present that, as long as
  the *reportable* figure staff see is always the persisted one).
- Which existing migration this rides on top of vs. needs its own (the two uncommitted migrations
  from yesterday's `code`/`LessonScheduleBlock` work are unrelated and already applied — this is a
  net-new migration on top of them).
- Test coverage for the threshold/proration math specifically, given it's the one piece of new
  non-trivial logic in this feature.

## Resolved by the builder-check pass (fresh-agent review of this doc)

Four questions came back from an independent read of this doc. All four were answerable without
going back to the user — recorded here rather than re-opened:

1. **A week with zero (or partial) `LessonScheduleBlock` data.** Added yesterday, so most existing
   sections may have none yet. **Resolution: a week with 0 total planned minutes gets no status
   row written at all** — not "met" (which would fabricate compliance data for under-seeded
   courses) and not "not met" (which would flood false positives the moment this ships). No plan
   means nothing to report on for that week.
2. **A cohort course outside any pathway.** Doesn't exist today: `Course.pathwayId` is mandatory,
   and this project currently has exactly one `Pathway` row total (`src/lib/data/pathway.ts`'s own
   comment: "There is exactly one pathway in this prototype," `docs/product/PRODUCT_CONTEXT.md`
   §5). **Resolution: the pathway-offset calculation assumes exactly one pathway and does not need
   a pathway-less branch.** If NFCAP ever adds a second pathway, this assumption needs revisiting —
   flagged, not silently handled.
3. **Status after a learner finishes or leaves.** `CohortMembership` has no "left" state (only
   `joinedAt`) — removal from a cohort is row deletion, so a learner who's gone simply isn't in the
   cron's query anymore, no extra handling needed. A learner who's finished the course has no
   "current week" left to check (they're past the last `Section`), so the cron naturally produces
   no new row for them. **Resolution: both cases are handled by what the cron already selects —
   no explicit stop condition required.**
4. **Timezone for "today"/proration.** No existing cron or timestamp logic in this codebase picks
   an explicit timezone (checked `wioa-follow-up`'s cron route — it doesn't either).
   **Resolution: use server-clock day-of-week, same as everything else defaults to.** A timezone
   mismatch could shift which day's proration a learner near a cohort's actual timezone sees by
   at most one day at a week boundary — absorbed by the 80% threshold buffer already chosen to
   tolerate this kind of fuzz, not treated as a correctness bug. `shortcut: ignores cohort/learner
   timezone for proration; upgrade if a specific cohort's real class days start landing on the
   wrong side of this calculation in practice.`
