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
