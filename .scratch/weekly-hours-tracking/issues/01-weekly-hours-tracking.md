# 01 — Weekly hours tracking + module gate

Status: Ready for executor (pending planner score >9.5)

Full plan: `docs/superpowers/plans/2026-12-10-weekly-hours-tracking.md`
Full design: `docs/superpowers/specs/2026-12-10-weekly-hours-tracking-design.md`

9 tasks: schema (`CourseWeekStatus`), pure gate helpers + tests, UI gate enforcement, server-side
gate enforcement, pathway week-offset + syllabus data, "This Week" learner panel, daily cron sweep
persisting weekly status, admin reporting ("behind on hours"), whole-feature review.

Branch: to be created off `stage` per `feedback_never_commit_directly_to_stage` — exact name
TBD by whoever executes (suggest `feature/weekly-hours-tracking`).

## Comments

- 2026-12-10 — Plan written by the planner/lead session after a full brainstorming pass (scope
  changed mid-conversation: the module gate is universal/100%, not the design doc's original
  cohort-only/80% draft of the same idea — see the kickoff doc's decision log). Not yet scored.
