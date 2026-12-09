# Learner time tracking — expected vs. target hours

Written 2026-12-08, step 1 of diagnosing why the in-progress time-tracking work (`LessonTimeSpent`
model, `recordLessonTime` heartbeat, `format-time-spent.ts` — all uncommitted on
`feature/stale-data-sync-fix`) doesn't match what was expected. No spec existed for the base
feature before this doc — `docs/plans/learner-time-tracking-idle-detection.md` only covers the
idle-detection follow-up, not the base feature's intent.

## The missing context

A course schedule spreadsheet (NFCAP's real curriculum document, e.g. Tile Setter,
`NFCAP/TS/APPREN/002`) defines, per course:

- **Modules** (`NFCAP-TS-APP-001`, ...), each containing several lessons (`AF1-6MT1`, `AF1-6MT2`, ...)
- A **planned number of hours per lesson**, assigned to a specific weekday (Mon–Fri)
- A separate **"Hand on Training" hour**, tracked apart from classroom/lesson hours, on Fridays
- A **Total Hours** rollup per module

## What this means the feature is actually for

Confirmed with the user 2026-12-08:

1. **Actual time spent must be compared against a target**, not just logged on its own.
2. **Hands-on training time must be tracked separately** from regular lesson time, matching the
   spreadsheet's split.
3. Visible to **both** the learner (My Learning) and admin/staff (e.g. `LearnerProfileView`).

This is a materially different, larger feature than what the in-progress code builds: the current
work (heartbeat + idle detection) only answers "how long was the tab active on this lesson," with
no target to compare against and no hands-on/classroom split.

## What already exists in the schema that's relevant

- `Lesson.durationMinutes` (`prisma/schema.prisma:130`) — **already a per-lesson planned-duration
  field.** This is very likely the "target" the spreadsheet's per-lesson hour column maps to; it
  may already be populated per lesson from curriculum authoring, in which case "actual vs target"
  may not need a new schema field for the target side at all. Needs checking against real course
  data, not assumed.
- `LessonType` enum (`VIDEO`, `TEXT`, `IMAGE`, `RESOURCE`) — **no "hands-on" category exists.**
  Tracking hands-on time separately needs either a new `LessonType` value or a new boolean/field on
  `Lesson` (e.g. `isHandsOn`), plus deciding how that interacts with the module/weekday structure
  the spreadsheet shows (no `Module` model exists in the schema at all — only `Course` → `Section`
  → `Lesson`).

## Resolved (confirmed with user 2026-12-08, second screenshot of the same spreadsheet)

- **"Module" = the existing `Section` model.** Confirmed by the spreadsheet's own structure: a
  module (`NFCAP-TS-APP-001`, title `INTRODUCTION`) is a titled, ordered group of several lessons
  (`AF1-6MT1`...`AF1-6MT6`) under one course — exactly `Section`'s shape
  (`prisma/schema.prisma:111`, `title` + `order`, `lessons Lesson[]`). **No new model needed for
  this.** Module 2 (`NFCAP-TS-APP-002 / TOOLS OF THE TRADE`, Week 2) confirms the pattern repeats:
  one module per week, each with its own lessons.
- **Weekday (Mon–Fri) does not need to be represented in the app.** It's how the paper schedule is
  laid out for planning, not a product requirement. What the app needs per lesson is: a target
  duration, and a separate hands-on target — not which day of the week it's assigned to.
- **`durationMinutes` data quality is unknown — must be checked, not assumed.** Needs a real query
  against course data (e.g. the Tile Setter course's actual `Lesson.durationMinutes` values) to see
  whether it already reflects hours like these (`2 HRS`, `1 HR`, `3 HRS`...) or is a placeholder.
  This is part of step 2 (code/data inventory), not step 1.

## Resolved: target field shape (confirmed 2026-12-08)

The spreadsheet's **"Total Hours" column is per lesson** (e.g. row 5 = 3 hrs: 2 hrs classroom +
1 hr hands-on), not per module. Since actual hands-on time must be tracked separately from actual
classroom time (per the earlier decision above), the *target* side needs the same split for
actual-vs-target to be a meaningful comparison — a single combined target can't be compared
against two separate actuals.

**Schema change: split into two target fields on `Lesson`.**
- `durationMinutes` (existing field) keeps its current meaning and becomes the **classroom**
  target — e.g. AF1-6MT1 → `120` (2 hrs). No rename; nothing currently reading this field changes
  meaning.
- New field `handsOnMinutes Int @default(0)` — the **hands-on** target — e.g. AF1-6MT1 → `60`
  (1 hr). Defaults to 0 for lessons with no hands-on component.

This is additive (one new nullable-by-default column), needs one migration, and mirrors the
actual-time side exactly: classroom time spent vs. `durationMinutes`, hands-on time spent vs.
`handsOnMinutes`.

**Still open:** whether every lesson gets a hands-on hour (the sample shows 1 hr every time) or it
varies lesson-to-lesson/course-to-course — don't hardcode "always +1" when building the actual
tracking/authoring UI in a later step.

## Step 2 — code + data inventory (done 2026-12-08)

**Current code, confirmed by reading every touched file:**

- `recordLessonTime` (`src/lib/actions/progress.ts:168`) — one action, writes `LessonTimeSpent.seconds`
  for whatever `lessonId` the client sends. No concept of classroom vs. hands-on, no target
  comparison, no idle gating (idle detection is still "Planned, not yet built" per
  `learner-time-tracking-idle-detection.md`).
- `LessonPlayerView.tsx` — client-side stopwatch ticks every second while `visibilityState ===
  'visible'`, calls `recordLessonTime` every 30s with a flat delta. Shows only a live
  session stopwatch + course-level running total (`courseTimeSpentSeconds`). No per-lesson target,
  no hands-on split, nothing module/section-level.
- `getCourseProgress` (`src/lib/data/progress.ts:106`) — sums `LessonTimeSpent.seconds` across the
  whole course into one `timeSpentSeconds` number. No comparison to `durationMinutes` anywhere in
  this file.
- `format-time-spent.ts` — pure display formatter (`"45 min"` / `"2h 15m"`), nothing target-related.
- `MyLearningView.tsx`, `CourseOverviewView.tsx`, `LearnerProfileView.tsx` — all three just render
  `"Time spent: {formatted actual}"`, course-level, no target, no split. (These three already cover
  the "learner + admin, both see it" requirement correctly — that part doesn't need rework.)

**Conclusion: none of the target-comparison or hands-on-split behavior exists yet anywhere.** The
in-progress work is 100% "track actual time," 0% "compare to target" or "split by kind" — which is
exactly why it didn't match what was expected; the expectation itself was never written down until
this session.

**Real `Lesson.durationMinutes` data, queried directly from the live database (not assumed):**

Current values across all lessons cluster **3–11 minutes**, and the seeded courses themselves
(`Flooring Fundamentals`, `Professionalism`, `Safety & Tools`, `Tile Installation`) are different
course names entirely from the real curriculum document's course (`Tile Setter`,
`NFCAP/TS/APPREN/002`, modules like `NFCAP-TS-APP-001`). There is no module-code field on `Section`
and no evidence any lesson's `durationMinutes` was ever sourced from a real schedule like the
spreadsheet.

**Confirmed: `durationMinutes` is placeholder/seed data, not real planned hours**, as suspected in
step 1. Before "actual vs. target" can mean anything, courses need to be authored (or re-authored)
with real target minutes per lesson — classroom and hands-on — sourced from documents like the
Tile Setter schedule. That authoring work is a prerequisite, not a side effect, of building the
comparison feature.

## Step 3 — open-question decisions (confirmed with user 2026-12-08)

Four real gaps the doc above leaves unresolved, each asked directly rather than guessed:

1. **How does "actual" time split into classroom vs. hands-on, when the player tracks one
   continuous stopwatch per lesson?** Resolved by naming the actual industry pattern instead of
   inventing one: NFCAP's classroom/"Hand on Training" split is the standard DOL registered-
   apprenticeship distinction between **RTI** (Related Training Instruction) and **OJT**
   (On-the-Job Training). No LMS auto-tracks OJT with page telemetry — it happens off-browser, so
   it's always a manual entry everywhere this pattern exists (DOL's RAPIDS, union JATC systems).
   **Decision: two different tracking mechanisms, not one split stopwatch** — classroom stays the
   existing passive heartbeat against `durationMinutes`; hands-on becomes a manual time entry the
   learner submits, compared against `handsOnMinutes`.
2. **Should hands-on entries require staff sign-off, or be self-reported?** **Self-reported, no
   approval** — same trust level as the rest of today's progress tracking. An approval workflow
   (mirroring evidence review's Met/Not-Met pattern) is a possible later increment, not this pass.
3. **Should idle detection (the separate, not-yet-built follow-up doc) be folded into this build?**
   **Yes, bundled** — an idle-unaware heartbeat would inflate "actual" and make the whole
   actual-vs-target comparison this feature exists to show untrustworthy from day one.
   `learner-time-tracking-idle-detection.md`'s plan (activity listeners, 60s threshold, gate both
   the heartbeat tick and the visible stopwatch on it) is adopted as-is, not redesigned here.
4. **How does real target data get authored?** **Manual re-authoring in the Admin Curriculum
   Builder UI** — add classroom/hands-on minute inputs to the existing lesson form; NFCAP staff
   type in real numbers per lesson by hand. No import-from-spreadsheet step.
5. **Do the seeded demo courses need real hours as part of this plan?** **No, out of scope.** This
   plan builds the mechanism only (schema, tracking, comparison UI, authoring inputs).
   Re-authoring real course content with real hours happens separately, whenever NFCAP provides it
   through the Admin UI this plan builds.

## Build plan

### 1. Migration (additive, two columns)

```prisma
model Lesson {
  ...
  durationMinutes Int           // existing — classroom target, meaning unchanged
  handsOnMinutes  Int @default(0)  // NEW — hands-on target
}

model LessonTimeSpent {
  ...
  seconds       Int @default(0)   // existing — classroom actual, meaning unchanged
  handsOnSeconds Int @default(0)  // NEW — hands-on actual, manual-entry
}
```

Both new columns default to `0`, so every existing row and every existing reader of `seconds`/
`durationMinutes` keeps working unchanged — this is purely additive, same shape as the
`handsOnMinutes` decision already locked in above.

Per `CLAUDE.local.md` #8/#12: run `prisma migrate dev`/`diff` to generate it, then
`prisma migrate deploy` against the real dev/staging database and confirm with `prisma migrate
status` **before** writing any code that queries the new columns, and flag that `migrate status`
result to the user before this merges to `stage`. Restart the dev server after `prisma generate`
(CLAUDE.local.md #3) — this session already discovered that the hard way with the live-database
connection check below.

### 2. Data layer

**`src/lib/types.ts`**
- Add `handsOnMinutes: number` to the `Lesson` type.
- Add `courseHandsOnMinutes(course: Course): number`, mirroring the existing
  `courseDurationMinutes` helper exactly (same reduce-over-sections-and-lessons shape) — the
  course-level hands-on target total.

**`src/lib/data/courses.ts`**
- `mapCourse`'s lesson mapping gains `handsOnMinutes: lesson.handsOnMinutes` alongside the existing
  `durationMinutes: lesson.durationMinutes` line. No `courseInclude` change needed — `include`
  already returns every scalar column.

**`src/lib/actions/curriculum.ts`**
- `createLesson`/`updateLesson` input types and their Prisma `create`/`update` calls gain
  `handsOnMinutes: number` (default `0` when the form omits it), mirroring `durationMinutes`
  exactly at each of the two call sites (~line 86–105 create, ~line 124–138 update).

**`src/lib/data/progress.ts`**
- `progressInclude.lessonTimeSpent.select` gains `lessonId: true, handsOnSeconds: true` (currently
  only `seconds: true`).
- `CourseProgress` type gains two fields:
  - `handsOnSecondsSpent: number` — course-level sum of `handsOnSeconds`, same shape as the
    existing `timeSpentSeconds` sum, for the three course-level display surfaces.
  - `lessonTimeByLessonId: Record<string, { classroomSeconds: number; handsOnSeconds: number }>`
    — per-lesson actual split, for `LessonPlayerView`'s current-lesson display. (Course-level target
    comparison is computed from the already-fetched `Course`/`AdminCourse` object at render time via
    `courseDurationMinutes`/`courseHandsOnMinutes` — confirmed by grep that `MyLearningView`,
    `LearnerProfileView` and `CourseOverviewView` already receive the full course object with
    per-lesson `durationMinutes`, so no new query is needed for the target side, only the actual
    side above.)
- `mapEnrollment` populates both from the same `enrollment.lessonTimeSpent` array it already reduces
  over for `timeSpentSeconds` — no new query, just reading the two extra selected columns.

### 3. Server actions (`src/lib/actions/progress.ts`)

- `recordLessonTime` — **unchanged.** It still only writes `seconds` (classroom actual); the idle
  gating happens client-side (below), not here.
- **New: `recordHandsOnMinutes(courseSlug: string, lessonId: string, minutes: number):
  Promise<ProgressActionResult>`** — mirrors `recordLessonTime`'s shape:
  - Validates `minutes` is an integer in `1..480` (shortcut: 480 min = 8h, a generous single-entry
    ceiling to block fat-finger garbage like `99999`; revisit if a real hands-on session is ever
    longer than a workday).
  - `getOrCreateEnrollment` → `prisma.lessonTimeSpent.upsert` on `{enrollmentId_lessonId}`,
    `increment`-ing `handsOnSeconds` by `minutes * 60` — same upsert pattern `recordLessonTime`
    already uses, just the other column.
  - Unlike the heartbeat, this is a discrete, infrequent, explicit learner submission — so, unlike
    `recordLessonTime`, it **does** call `revalidateLearnerViews(user.id, courseSlug)` so the new
    total shows immediately, matching `markLessonComplete`'s pattern rather than the heartbeat's.

### 4. Idle detection (bundled, per `learner-time-tracking-idle-detection.md`'s existing plan)

In `LessonPlayerView.tsx`'s existing heartbeat effect:
- Add a `lastActivityAt` `useRef<number>(Date.now())`, updated (no re-render) by `mousemove`/
  `keydown`/`scroll`/`touchstart` listeners attached once per lesson mount in the same effect that
  owns the heartbeat interval.
- Gate each tick on **both** `document.visibilityState === 'visible'` **and**
  `Date.now() - lastActivityAt.current < 60_000`.
- `sessionSeconds` (the visible stopwatch) only increments on ticks that pass both checks, so it
  visibly pauses when idle — the idle-detection doc's own verification step.
- No schema/DB change for this part — same `recordLessonTime` call, just fired less often.

### 5. Learner UI — `LessonPlayerView.tsx`

- Prop threading: `learn/[lessonId]/page.tsx` currently passes only the primitive
  `courseTimeSpentSeconds={progress.timeSpentSeconds}` down, not the whole `progress` object — add
  a new primitive prop `lessonTimeSpent={progress.lessonTimeByLessonId[lessonId]}` the same way
  (`{ classroomSeconds, handsOnSeconds } | undefined`), rather than passing the entire
  `CourseProgress`. The lesson's own `durationMinutes`/`handsOnMinutes` need no new prop — they're
  already on `active.lesson`, read from the `course` prop the component already receives.
- Classroom target/actual: next to the existing per-visit stopwatch, add a line reading
  `{formatTimeSpent(lessonTimeByLessonId[lessonId]?.classroomSeconds ?? 0)} of
  {formatTimeSpent(active.lesson.durationMinutes * 60)} target` — plain text matching this
  component's existing inline-style convention (no new shared component).
- Hands-on: **only rendered when `active.lesson.handsOnMinutes > 0`** (per the still-open "not
  every lesson has hands-on" note above — never assume every lesson needs this section). Shows the
  running total the same way, plus a small inline form (number input, minutes + "Log hands-on
  time" button) that calls `recordHandsOnMinutes`. Reuses the component's existing `error` state
  slot for failures (same pattern as `handleMarkComplete`) rather than adding a second one.

### 6. Learner/admin UI — `MyLearningView.tsx`, `CourseOverviewView.tsx`, `LearnerProfileView.tsx`

All three already render a correctly-scoped `Time spent: {formatTimeSpent(progress.
timeSpentSeconds)}` line (per step 2's conclusion that this part doesn't need rework) — this plan
only enriches that existing line and adds one conditional second line, in all three files
identically:

- Classroom: `Time spent: {formatted actual} of {formatTimeSpent(courseDurationMinutes(course) *
  60)} target`.
- Hands-on (only when `courseHandsOnMinutes(course) > 0` — skip entirely for courses with no
  hands-on component, to avoid a meaningless "0 of 0" line): `Hands-on: {formatTimeSpent(progress.
  handsOnSecondsSpent)} of {formatTimeSpent(courseHandsOnMinutes(course) * 60)}`.

### 7. Admin authoring UI — `CurriculumBuilderView.tsx`

- Lesson create/edit form (~line 890–945 create-mode state/inputs, ~line 1205–1314 edit-mode):
  add a `handsOnMinutes` number input next to the existing `durationMinutes` input, same styling,
  defaulting to `0`.
- Lesson list row (~line 576): extend the existing `{lesson.durationMinutes} min` badge to
  `{lesson.durationMinutes} min` + `, {lesson.handsOnMinutes} min hands-on` **only when
  `handsOnMinutes > 0`**.

### 8. Tests

- Unit test for `recordHandsOnMinutes`: rejects `0`, negative, non-integer, and out-of-bound
  (`> 480`) input; a valid call increments `handsOnSeconds` without touching `seconds`
  (classroom), proving the two actual-time columns stay independent — this repo's own
  `CLAUDE.local.md` #6 lesson (a new kind of row must not bleed into an existing reader/column) is
  the direct precedent for why this needs its own assertion, not just "the upsert works."
- Unit test for `getCourseProgress`/`mapEnrollment`: given lessons with both `seconds` and
  `handsOnSeconds` populated, `timeSpentSeconds` and `handsOnSecondsSpent` sum independently and
  `lessonTimeByLessonId` reports the correct split per lesson — same independence guarantee, at
  the read side.
- Idle detection gets **no Vitest coverage** (pure client-side timing/DOM-event behavior, same as
  the idle-detection doc's own scoping) — verified manually instead, below.

### 9. Manual verification (agent-browser, per `CLAUDE.md`'s Browser automation section)

1. Idle pause: open a lesson, let the stopwatch tick a few seconds, stop touching mouse/keyboard
   for over 60s without switching tabs — stopwatch should visibly stop advancing; touch the mouse
   again and it should resume. (This is the idle-detection doc's own verification step, carried
   over unchanged.)
2. Target display: in the Admin Curriculum Builder, author one lesson with real
   `durationMinutes`/`handsOnMinutes` (test data only, not a seed.ts change, per the "seed courses
   out of scope" decision above), then confirm as a learner that `LessonPlayerView` shows the
   correct classroom and hands-on target lines, that logging hands-on minutes updates the running
   total, and that `MyLearningView`/`CourseOverviewView`/`LearnerProfileView` all show the matching
   course-level totals.

## Sequencing

1. Migration (`handsOnMinutes` on `Lesson`, `handsOnSeconds` on `LessonTimeSpent`) — deployed and
   verified live before anything else lands.
2. Data layer (`types.ts`, `courses.ts`, `progress.ts`, `curriculum.ts`).
3. Server actions (`recordHandsOnMinutes`).
4. Admin authoring UI (`CurriculumBuilderView.tsx`).
5. Learner UI (idle detection + target/actual display + hands-on entry in `LessonPlayerView.tsx`;
   target lines in `MyLearningView.tsx`/`CourseOverviewView.tsx`/`LearnerProfileView.tsx`).
6. Tests.
7. Manual verification.

Per `CLAUDE.md`'s "bigger PRs for design migration" convention (`project_design_migration_bigger_
prs` in memory — fewer, larger PRs rather than one per sub-item), steps 1–3 can land in one PR and
4–7 in a second; final PR count is the executor's call, not mandated here.

## Status

**Steps 1–3 (expectation, code/data inventory, open-question resolution) done.** Build plan above
is ready for the executor. Nothing in it was filled in by assumption — every open question was
asked and answered by the user directly (see Step 3).
