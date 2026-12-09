# Lesson time-tracker UI cleanup — plan for executor

Written 2026-12-08 by the planner session, after the user flagged the real learner-facing UI for
the just-built target/actual time-tracking feature (`docs/plans/learner-time-tracking-target-hours.md`,
committed `1468ea3`, not yet pushed) as confusing. Logic/data model is correct and already built —
this plan is **presentation only**, scoped to one file.

## The problem (confirmed against a real screenshot + the live component)

On `/learner/courses/[courseId]/learn/[lessonId]` (`src/components/learner/LessonPlayerView.tsx`),
a single lesson shows **four** separate, visually unrelated time readouts at once:

1. A small clock icon + `0:02` top-right of the lesson header (line ~152–165) — session stopwatch,
   "time spent this visit."
2. `Classroom: 1 min of 8 min target` — a plain text line below the lesson content card (line 211–214).
3. A bordered `Hands-on: … target` panel with its own number input + button, only when
   `handsOnMinutes > 0` (line 216–253).
4. `Lessons · 1 min total` in the sidebar panel header (line ~341+) — a 4th, differently-labeled
   number.

None of these share a visual language (pill vs. plain text vs. bordered card vs. sidebar label), so
a learner can't tell at a glance how they relate to each other or to course completion. That's the
"confusing" the user flagged.

## 3 redesign directions — static previews, ready to look at

**`temp_ss/mockups/learner-lesson-time-tracker-options.html`** — open directly in a browser. One
file, three full page mockups stacked (Option A / B / C), each reproducing the real nav, breadcrumb,
video, lesson card, and sidebar using the app's real tokens (`src/app/design-tokens.css`:
`--nfcap-accent: #2563eb` learner blue, Geist, the real radius/shadow scale). All three keep the
exact same underlying data (classroom actual/target, hands-on actual/target, per-lesson and
course-level) — only the IA/visual treatment differs:

- **Option A — Header pill.** Replaces readouts 1–3 with one pill-shaped summary under the
  breadcrumb: Classroom and Hands-on as two equal labeled metrics, each with a hairline progress
  track, "Log hands-on time" as a text-link not a bordered form. Time stays visible while learning.
- **Option B — Segmented progress rail.** Replaces readouts 1–2 with a single two-tone progress bar
  below the video (blue = classroom, amber = hands-on, against their own targets, read
  left-to-right as one story). The stopwatch disappears entirely — the live session number IS the
  classroom segment. Hands-on logging becomes an inline +/– stepper. Fewest distinct UI elements.
- **Option C — Sidebar ledger.** Moves all time OUT of the lesson body into the sidebar's existing
  "Lessons" panel as a 2-row ledger under its header. Lesson body goes back to just video + title +
  description; only the hands-on logging control stays near the video, as one plain inline row.
  Quietest lesson body; time-tracking becomes secondary.

**Not independently screenshot-verified in this sandbox** — no Chrome available via `agent-browser`
here (`agent-browser install` would be needed). Open the HTML file directly to view it; it's plain
static markup, nothing dynamic to break.

## Scope for the executor

- **Touch only** `src/components/learner/LessonPlayerView.tsx`. No data/action/schema changes —
  `lessonTimeSpent`, `formatTimeSpent`, `recordHandsOnMinutes`, `active.lesson.durationMinutes`/
  `handsOnMinutes` all already exist and already work; this is a template/markup rewrite of the
  same values.
- **Do not** touch `MyLearningView.tsx`, `CourseOverviewView.tsx`, or `LearnerProfileView.tsx` in
  this pass — those also render target/actual lines (per the `1468ea3` commit) but are out of scope
  here; a follow-up plan can extend whichever direction gets picked to those surfaces once this one
  is validated.
- Keep the sidebar's existing "N min total" element — in Options A and B it's relabeled to reflect
  the *lesson-set target* sum (not an actual-time total, which was arguably part of the original
  confusion: "1 min total" reads like elapsed time, not a target); in Option C it's extended in place.

## Before building: show the user the 3 options and get a pick

Per standing process, **give a full overview of this plan back and wait for the user to confirm —
including which of the 3 options to build — before writing any code.** Don't default to one;
they haven't chosen yet. Open `temp_ss/mockups/learner-lesson-time-tracker-options.html` yourself
first (via `agent-browser` or by reading it) so your overview reflects what's actually in the file,
not just this doc's prose.

## After the pick: build + verify

- Implement the chosen option in `LessonPlayerView.tsx`, matching the mockup's structure/tokens.
- Verify with `agent-browser` against the real dev server, logged in as a learner, on a lesson with
  `handsOnMinutes > 0` (hands-on panel visible) and one with `handsOnMinutes === 0` (hands-on
  segment/row hidden, not just empty) — both states exist in the current code and must still work.
- Run `npm run lint` — this is a presentation-only change to one already-typed component, no new
  logic branch, so no new unit test is needed per ponytail's "trivial changes need none" rule; the
  existing `tests/unit/hands-on-time.test.ts` covers the underlying `recordHandsOnMinutes` logic,
  which isn't being touched.
- End the handoff back to the user/lead with your usual "Not verified" list.
