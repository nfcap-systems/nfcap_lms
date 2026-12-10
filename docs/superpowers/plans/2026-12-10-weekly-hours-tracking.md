# Weekly Hours Tracking & Module Gate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Surface each course's weekly module plan, compare actual vs. planned hours against it, persist a cohort-only "behind schedule" status for staff reporting, and add a universal hard gate so a learner cannot open Module N+1 until Module N's hours are fully logged.

**Architecture:** Two independent mechanisms share the same underlying data (`Lesson.durationMinutes`/`handsOnMinutes` as planned, `LessonTimeSpent` as actual): (1) a live, pure module-completion gate enforced at every write/read path that touches a lesson, applying to every learner; (2) a cohort-only, calendar-anchored "behind schedule" status computed once daily by a cron sweep and persisted, read only by the admin reporting page. **All schema and logic work (Tasks 1–5) is sequenced before any UI work (Tasks 7–9), with a design-canvas mockup checkpoint (Task 6) in between** — per `docs/DEV-APPROACH.md`'s gate order, new UI surfaces get a board before they get built, and drawing boards is the lead/QC session's job, not the executor's.

**Tech Stack:** Next.js 16 Server Actions/Components, Prisma 7, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-10-weekly-hours-tracking-design.md` (the module gate described there in "Resolved by the builder-check pass" context was later changed in conversation to apply to **every** learner, cohort or self-enrolled, at a **100%** threshold, using `Lesson.durationMinutes`/`handsOnMinutes` rather than `LessonScheduleBlock` — this plan implements that final version, not the doc's earlier 80%/cohort-only draft of the same idea. The doc's cohort-only 80% "behind schedule" soft status is unchanged and still implemented as designed.)

## Global Constraints

- `courseInclude` (src/lib/data/courses.ts) keeps its one call site — no new reads join into it; every new query here uses its own scoped `select`.
- No per-entity queries in a loop (CLAUDE.md performance conventions #4) — the cron sweep fetches all relevant rows in one query per shape and aggregates in memory, same pattern as `getAtRiskLearners`/`getProgressByLearner`.
- `'use client'` stays at the leaves — the new "This Week" panel's data fetch happens in a Server Component page, the panel itself is a client component only where it needs interactivity (none is required here; it can be a plain server-rendered component).
- Server Actions that fail in an *expected* way (the gate blocking a write) return `{ ok: false, error }`, never throw — matches `src/lib/actions/progress.ts`'s existing convention for `markLessonComplete`/`recordLessonTime`/`recordHandsOnMinutes`.
- There is exactly one `Pathway` row in this project today (`src/lib/data/pathway.ts`'s own comment) — the week-offset calculation assumes this and does not need a multi-pathway branch.
- New cron work rides the existing `src/app/api/cron/wioa-follow-up/route.ts` route (its own comment already states this is the convention — "rides this existing route rather than a second cron"), not a new route.
- No task from Task 7 onward (the UI build tasks) starts until Task 6's boards are drawn and approved — same as every other NFCAP feature's gate order (`docs/DEV-APPROACH.md` gate 4, "All mockups").

## Review Focus

- A course with no `LessonScheduleBlock` rows at all (true for every course except Tile Setter right now) must not break the gate — the gate uses `Lesson.durationMinutes`/`handsOnMinutes`, which exist independent of schedule blocks, so this should already work; a test must prove a course with zero schedule blocks still gates correctly.
- A section with 0 total planned minutes (both classroom and hands-on) must never produce a false "not met" soft-status row, and must never block the next section in the hard gate (0 actual ≥ 0 planned is vacuously true) — covered in both the gate test and the sweep test.
- The first section of a course must always be open regardless of any hours data — a learner with zero progress must be able to start Module 1.
- A learner with no cohort membership hitting the gate must behave identically to a cohort learner — the gate must not silently no-op or always-pass for self-enrolled learners.
- The sweep's weekday proration must use the actual `LessonScheduleBlock` minutes up to and including today's weekday, not a flat day-count fraction — a test must pin this with a week whose hours are unevenly distributed across days (e.g., all hours on Friday) so a naive linear-fraction implementation would fail it.

---

## Phase A: schema and logic (no UI) — Tasks 1–5

### Task 1: `CourseWeekStatus` schema

**Files:**
- Modify: `prisma/schema.prisma` (add model near `EnrollmentSnapshot`, add `weekStatuses CourseWeekStatus[]` to `Enrollment`)
- Create: migration via `npx prisma migrate dev --name add_course_week_status` (or `migrate diff` if no local DB, per `CLAUDE.local.md` #8 — if generated via diff, do not proceed to Task 5 until it's applied and `prisma migrate status` is clean)

**Interfaces:**
- Produces: `CourseWeekStatus { id, enrollmentId, weekNumber: Int, classroomMet: Boolean, handsOnMet: Boolean, checkedAt: DateTime @updatedAt }`, `@@unique([enrollmentId, weekNumber])`, `@@index([enrollmentId])`.

- [ ] **Step 1: Add the model to `prisma/schema.prisma`**

```prisma
/// Weekly Hours Tracking (docs/superpowers/plans/2026-12-10-weekly-hours-tracking.md). One row per
/// (enrollment, week), overwritten daily by the cron sweep — current status, not a day-by-day log.
/// Cohort-only: a self-enrolled learner's enrollment never gets rows here.
model CourseWeekStatus {
  id           String     @id @default(cuid())
  enrollmentId String
  enrollment   Enrollment @relation(fields: [enrollmentId], references: [id], onDelete: Cascade)
  weekNumber   Int
  classroomMet Boolean
  handsOnMet   Boolean
  checkedAt    DateTime   @updatedAt

  @@unique([enrollmentId, weekNumber])
  @@index([enrollmentId])
}
```

Add `weekStatuses CourseWeekStatus[]` to the `Enrollment` model's relation list.

- [ ] **Step 2: Generate and apply the migration**

Run: `npx prisma migrate dev --name add_course_week_status` (or the `migrate diff` fallback if no local DB — see `CLAUDE.local.md` #8's standing instruction not to write dependent code until this is actually applied).

- [ ] **Step 3: Run `npx prisma generate` and restart the dev server if one is running** (`CLAUDE.local.md` #3 — the running process won't pick up the new client otherwise)

- [ ] **Step 4: Commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat: add CourseWeekStatus model for weekly hours tracking"
```

---

### Task 2: Pure helpers — section totals and the module gate

**Files:**
- Modify: `src/lib/types.ts`
- Test: `tests/unit/types-weekly-gate.test.ts`

**Interfaces:**
- Consumes: existing `Course`, `Section`, `Lesson` types from `src/lib/types.ts`.
- Produces: `sectionDurationMinutes(section: Section): number`, `sectionHandsOnMinutes(section: Section): number`, `isSectionUnlocked(course: Course, lessonTimeByLessonId: Record<string, { classroomSeconds: number; handsOnSeconds: number }>, sectionIndex: number): boolean` — all three consumed by Task 3 (server-side gate) and Task 7 (UI gate).

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect } from 'vitest';
import { sectionDurationMinutes, sectionHandsOnMinutes, isSectionUnlocked } from '@/lib/types';
import type { Course } from '@/lib/types';

const course: Course = /* 2 sections, section 0 has 2 lessons (60min + 30min classroom, 0 handsOn),
  section 1 has 1 lesson (45min classroom, 20min handsOn) — build literal fixture inline */;

describe('isSectionUnlocked', () => {
  it('section 0 is always unlocked with no time logged', () => {
    expect(isSectionUnlocked(course, {}, 0)).toBe(true);
  });
  it('section 1 stays locked when section 0 hours are not fully logged', () => {
    const times = { 'lesson-0-0': { classroomSeconds: 60 * 60, handsOnSeconds: 0 } }; // only 60 of 90 min
    expect(isSectionUnlocked(course, times, 1)).toBe(false);
  });
  it('section 1 unlocks once section 0 classroom AND handsOn both meet planned minutes', () => {
    const times = {
      'lesson-0-0': { classroomSeconds: 60 * 60, handsOnSeconds: 0 },
      'lesson-0-1': { classroomSeconds: 30 * 60, handsOnSeconds: 0 },
    }; // exactly 90 of 90 min, 0 of 0 handsOn
    expect(isSectionUnlocked(course, times, 1)).toBe(true);
  });
  it('a section with 0 planned minutes never blocks the next section', () => {
    // section whose lessons all have durationMinutes: 0, handsOnMinutes: 0
    expect(isSectionUnlocked(courseWithEmptySection, {}, 1)).toBe(true);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/unit/types-weekly-gate.test.ts`
Expected: FAIL with "sectionDurationMinutes is not a function" (or similar — nothing exported yet)

- [ ] **Step 3: Implement the three functions in `src/lib/types.ts`**

Place `sectionDurationMinutes`/`sectionHandsOnMinutes` next to `courseDurationMinutes`/`courseHandsOnMinutes` (same reduce pattern, scoped to one section's lessons instead of the whole course).

`isSectionUnlocked`: `sectionIndex === 0` → `true`. Otherwise sum `classroomSeconds`/`handsOnSeconds` across `course.sections[sectionIndex - 1].lessons` from the passed map (missing entries count as 0), compare against `sectionDurationMinutes`/`sectionHandsOnMinutes` of that same previous section (×60 for seconds), both must be `actual >= planned`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/unit/types-weekly-gate.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/types.ts tests/unit/types-weekly-gate.test.ts
git commit -m "feat: add module-completion gate helpers"
```

---

### Task 3: Enforce the gate server-side (route guard + actions)

Backend-only — the UI side of the gate (lock icon, message) is Task 7, built after the mockup checkpoint. This task makes the rule *real* (no write succeeds against a locked lesson) independent of whatever the UI ends up looking like.

**Files:**
- Modify: `src/app/learner/courses/[courseId]/learn/[lessonId]/page.tsx`
- Modify: `src/lib/actions/progress.ts`
- Test: `tests/unit/progress-gate.test.ts` (or extend an existing progress actions test file if one already covers `markLessonComplete`/`recordLessonTime` — check `tests/unit/` first)

**Interfaces:**
- Consumes: `isSectionUnlocked` (Task 2), `getCourseBySlug` (`src/lib/data/courses.ts`), `getCourseProgress` (`src/lib/data/progress.ts`).
- Produces: a shared helper `assertSectionUnlockedForLesson(course: Course, lessonTimeByLessonId: ..., lessonId: string): boolean` (find the lesson's section index via `flattenLessons`, then call `isSectionUnlocked`) — used by both the route guard and the three actions, and later by Task 7's UI, so the rule lives in one place per `CLAUDE.local.md` #9's lesson.

- [ ] **Step 1: Write the failing test**

```ts
it('recordLessonTime refuses to write time against a locked section\'s lesson', async () => {
  // seed: course with 2 sections, enrollment with 0 time logged on section 0
  const result = await recordLessonTime(courseSlug, section1LessonId, 30);
  expect(result).toEqual({ ok: false, error: expect.stringContaining('Complete') });
});
it('gates a self-enrolled (no cohort) learner identically to a cohort learner', async () => {
  // seed: same course/progress shape as above but learnerId has no CohortMembership row at all
  const result = await recordLessonTime(courseSlug, section1LessonId, 30);
  expect(result).toEqual({ ok: false, error: expect.stringContaining('Complete') });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/progress-gate.test.ts`
Expected: FAIL (currently writes succeed regardless of section)

- [ ] **Step 3: Implement `assertSectionUnlockedForLesson` and call it from the three actions**

Add the helper near `getOrCreateEnrollment` in `src/lib/actions/progress.ts` (or a shared `src/lib/progress-gate.ts` if it needs to be imported by the page too without pulling in Server Action-only code — check whether `progress.ts` is safely importable from a Server Component page first; if not, extract the helper to its own file). Call it at the top of `markLessonComplete`, `recordLessonTime`, and `recordHandsOnMinutes`, returning `{ ok: false, error: 'Complete the previous module\'s hours before continuing.' }` when locked — same return shape every other expected-failure path in this file already uses.

- [ ] **Step 4: Add the same guard to the lesson page**

In `src/app/learner/courses/[courseId]/learn/[lessonId]/page.tsx`, after the existing `course.access === 'restricted'` check, add the equivalent check using the shared helper; redirect to `/learner/courses/${courseId}` (the overview) when locked, same pattern as the existing restricted-course redirect/notice in that file. (This redirect works correctly even before Task 7 builds the overview's lock UI — the learner just lands back on a page that doesn't yet visually explain why. That gap closes in Task 7, not here.)

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run tests/unit/progress-gate.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/app/learner/courses src/lib/actions/progress.ts tests/unit/progress-gate.test.ts
git commit -m "feat: enforce the module-completion gate server-side"
```

---

### Task 4: Pathway week-offset and weekly syllabus data

**Files:**
- Create: `src/lib/data/weekly-schedule.ts`
- Test: `tests/unit/weekly-schedule.test.ts`

**Interfaces:**
- Consumes: `getAllCourses` (`src/lib/data/courses.ts`), `prisma.lessonScheduleBlock`, `prisma.cohortMembership`.
- Produces: `getCourseWeekOffset(courseId: string): Promise<number>`; `type ScheduleBlockView = { weekday: 'MONDAY'|'TUESDAY'|'WEDNESDAY'|'THURSDAY'|'FRIDAY'; kind: 'LECTURE'|'HANDS_ON'|'REVIEW'; minutes: number }`; `type WeekPlan = { weekNumber: number; sectionId: string; sectionTitle: string; blocks: ScheduleBlockView[] }`; `getCourseWeeklySyllabus(courseSlug: string): Promise<WeekPlan[]>`; `getLearnerCohortStartDate(learnerId: string): Promise<Date | null>`; `getCurrentCohortWeekNumber(learnerId: string, courseSlug: string): Promise<number | null>` (returns `null` only when the learner has no cohort; clamps to `[1, totalWeeks]` otherwise per this plan's builder-level call on the "hasn't started yet" edge); three **pure** functions consumed by both Task 8 (the panel's live badge) and Task 5 (the sweep) — defined here, not in either of those, so neither depends on the other: `computeExpectedMinutesByToday(blocks: ScheduleBlockView[], todayWeekdayIndex: number, kind: 'classroom' | 'handsOn'): number`; `meetsThreshold(actualSeconds: number, expectedMinutes: number): boolean` (`actualSeconds >= expectedMinutes * 60 * 0.8`); `computeWeekStatus(blocks: ScheduleBlockView[], actual: { classroomSeconds: number; handsOnSeconds: number }, todayWeekdayIndex: number): { classroomMet: boolean; handsOnMet: boolean } | null` (`null` when the week's full-week planned total is 0 in both categories).

- [ ] **Step 1: Write the failing tests**

```ts
describe('getCourseWeekOffset', () => {
  it('returns 0 for the first course in the (only) pathway', async () => { /* ... */ });
  it('returns the prior course\'s section count for the second course', async () => { /* ... */ });
});
describe('getCurrentCohortWeekNumber', () => {
  it('returns null for a learner with no cohort membership', async () => { /* ... */ });
  it('clamps to week 1 when the cohort started after today somehow, and to the last week once past the end', async () => { /* ... */ });
});
describe('computeExpectedMinutesByToday', () => {
  it('counts only blocks on or before today\'s weekday, by actual minutes not a day fraction', () => {
    const blocks = [
      { weekday: 'MONDAY', kind: 'LECTURE', minutes: 0 },
      { weekday: 'FRIDAY', kind: 'LECTURE', minutes: 300 },
    ];
    expect(computeExpectedMinutesByToday(blocks, 2, 'classroom')).toBe(0); // today = Wed (index 2)
    expect(computeExpectedMinutesByToday(blocks, 4, 'classroom')).toBe(300); // today = Fri (index 4)
  });
});
describe('computeWeekStatus', () => {
  it('returns null when the week has 0 planned minutes in both categories', () => {
    expect(computeWeekStatus([], { classroomSeconds: 0, handsOnSeconds: 0 }, 4)).toBeNull();
  });
  it('flags not-met below 80% of expected-by-today, met at or above it', () => {
    const blocks = [{ weekday: 'MONDAY', kind: 'LECTURE', minutes: 300 }]; // 5hrs expected by Monday
    expect(computeWeekStatus(blocks, { classroomSeconds: 200 * 60, handsOnSeconds: 0 }, 0)!.classroomMet).toBe(false); // 200/300 = 66%
    expect(computeWeekStatus(blocks, { classroomSeconds: 240 * 60, handsOnSeconds: 0 }, 0)!.classroomMet).toBe(true); // 240/300 = 80%
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/unit/weekly-schedule.test.ts`
Expected: FAIL (module does not exist yet)

- [ ] **Step 3: Implement `getCourseWeekOffset`**

`getAllCourses()` already returns courses in `pathwayOrder`. Sum `course.sections.length` for every course whose `pathwayOrder` is less than the target course's.

- [ ] **Step 4: Implement `getCourseWeeklySyllabus`**

`prisma.course.findUnique({ where: { slug }, select: { sections: { orderBy: { order: 'asc' }, select: { id: true, title: true, lessons: { select: { scheduleBlocks: { select: { weekday: true, kind: true, minutes: true } } } } } } } })` — deliberately its own scoped select, not `courseInclude`. Flatten each section's lessons' blocks into one list; `weekNumber` is `section.order + 1`.

- [ ] **Step 5: Implement `getLearnerCohortStartDate` and `getCurrentCohortWeekNumber`**

`getLearnerCohortStartDate`: `prisma.cohortMembership.findFirst({ where: { learnerId }, select: { cohort: { select: { startDate: true } } } })`, same pattern as `getCohortDeadlinesForLearner` in `src/lib/data/cohorts.ts`. `getCurrentCohortWeekNumber`: if no cohort start date, return `null`; else `pathwayWeek = Math.floor((Date.now() - startDate.getTime()) / (7 * 24 * 60 * 60 * 1000)) + 1`, `courseWeek = pathwayWeek - (await getCourseWeekOffset(courseId))`, clamp to `[1, totalWeeksOfThisCourse]`.

- [ ] **Step 6: Implement the three pure functions**

Weekday order is `['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY']`; `computeExpectedMinutesByToday` sums `minutes` for blocks whose weekday index `<= todayWeekdayIndex`, filtered to `kind === 'LECTURE' || kind === 'REVIEW'` for `'classroom'` and `kind === 'HANDS_ON'` for `'handsOn'`. `meetsThreshold` is the one-line comparison above. `computeWeekStatus` calls `computeExpectedMinutesByToday` for both categories against the full week's blocks (for the "is there any plan at all" null check, sum the *full*-week total, not the expected-by-today figure, so a week whose only hours land on Friday isn't nulled out on Monday) and `meetsThreshold` for each.

- [ ] **Step 7: Run tests to verify they pass**

Run: `npx vitest run tests/unit/weekly-schedule.test.ts`
Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add src/lib/data/weekly-schedule.ts tests/unit/weekly-schedule.test.ts
git commit -m "feat: add pathway week-offset and weekly syllabus data layer"
```

---

### Task 5: Weekly hours status sweep (cron)

**Files:**
- Create: `src/lib/actions/weekly-hours-status.ts`
- Modify: `src/app/api/cron/wioa-follow-up/route.ts`
- Test: `tests/unit/weekly-hours-status.test.ts`

**Interfaces:**
- Consumes: `getAllCourses`, `getCourseWeekOffset`, `getCourseWeeklySyllabus`, `computeWeekStatus` (all Task 4), `prisma.cohortMembership`, `prisma.enrollment`, `prisma.lessonTimeSpent`.
- Produces: `runWeeklyHoursStatusSweep(): Promise<{ checked: number; written: number }>`. (The threshold/proration math itself — `computeExpectedMinutesByToday`, `meetsThreshold`, `computeWeekStatus` — lives in Task 4 so Task 8's live badge and this sweep share one implementation; this task only consumes it.)

- [ ] **Step 1: Write the failing integration test for `runWeeklyHoursStatusSweep`**

```ts
it('upserts a CourseWeekStatus row for a cohort-enrolled learner\'s current week, skips self-enrolled learners entirely', async () => {
  // seed: one cohort with a startDate 14 days ago, one member enrolled in the one pathway course,
  // one self-enrolled learner with identical progress but no cohort membership
  const result = await runWeeklyHoursStatusSweep();
  const rows = await prisma.courseWeekStatus.findMany();
  expect(rows).toHaveLength(1); // only the cohort learner got a row
});
```

(This needs the local Docker Postgres per `CLAUDE.md`'s testing conventions — run it there, not in an agent sandbox without it; note in the commit if it had to be skipped locally and confirm green in CI instead.)

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/weekly-hours-status.test.ts`
Expected: FAIL (`runWeeklyHoursStatusSweep` not defined)

- [ ] **Step 3: Implement `runWeeklyHoursStatusSweep`**

One query for all `CohortMembership` rows with `cohort.startDate` selected; one `getAllCourses()` call plus `getCourseWeekOffset` per course (small, bounded, admin-managed list — not a per-learner loop, matches the `/admin/analytics` page's own comment on this exact trade-off); for each (learner, course) pair compute the current week number and that week's `WeekPlan` (reuse Task 4's `getCourseWeeklySyllabus`, called once per course and cached in a `Map` across learners, not once per learner); batch-fetch every relevant `LessonTimeSpent` row in one `findMany` keyed by the `enrollmentId`s and `lessonId`s involved, aggregate in memory per enrollment; call `computeWeekStatus`; `prisma.courseWeekStatus.upsert` on `[enrollmentId, weekNumber]` when the result isn't `null`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/unit/weekly-hours-status.test.ts`
Expected: PASS

- [ ] **Step 5: Wire into the existing cron route**

In `src/app/api/cron/wioa-follow-up/route.ts`, add `runWeeklyHoursStatusSweep()` as a third entry in the existing `Promise.all`, include its result in the returned JSON (`weeklyHoursStatus` key).

- [ ] **Step 6: Commit**

```bash
git add src/lib/actions/weekly-hours-status.ts src/app/api/cron/wioa-follow-up/route.ts tests/unit/weekly-hours-status.test.ts
git commit -m "feat: add weekly hours status sweep and persist CourseWeekStatus"
```

---

## Phase B: design canvas checkpoint — owned by the lead, not the executor

### Task 6: Mockups for the three new UI surfaces

Per `docs/DEV-APPROACH.md` gate 4 ("All mockups... one board per screen") and the "Who does what" section (the lead/QC session "owns the design canvas... writes a brief for each ticket"; the builder "does not" draw boards) — **this task is not handed to the executor.** The lead session does this against the existing canvas (`https://claude.ai/artifact/6othp9hKDpwXeLJsWtkt3Y`, "NFCAP Mockups") before Task 7 starts.

**Boards needed:**

1. **Locked-section state** — extends the existing `LRN03-CourseOverview` board (named in `CourseOverviewView.tsx`'s own header comment): the lock icon, the disabled row style, and the "Complete {section}'s hours to unlock" message on a section whose predecessor isn't met yet. Status: `extend`.
2. **"This Week" panel** — a new board in the `LRN` series (next free number per `MOCKUP-INDEX.md`'s own numbering — the lead assigns the exact id when drawing it, per `DEV-APPROACH.md`'s "the lead may change these"). Needs both states: a cohort learner's single-week view with a met/behind badge, and a self-enrolled learner's full-syllabus view with no badge. Status: `new`.
3. **"Behind on hours" admin card** — extends the existing `RPT01-AdminReporting` board (`/admin/analytics`, per `MOCKUP-INDEX.md`'s own board table): one more card in the same style as the existing "Trainees falling behind" card. Status: `extend`.

- [ ] **Step 1:** Draw/update the three boards on the canvas, including the empty-state and phone-width views per `DEV-APPROACH.md`'s "Three mistakes Zone POS made" §3 (mock data is never binding; layout, copy, and states are).
- [ ] **Step 2:** Add each board to `docs/MOCKUP-INDEX.md` with its final id, phase, and status.
- [ ] **Step 3:** Get each board approved (a canvas comment "Approved" from Manjila or Sadin, per `DEV-APPROACH.md`'s approval rule) and record it in `MOCKUP-INDEX.md`'s Approved column.
- [ ] **Step 4:** Only once all three are approved, hand Tasks 7–9 to the executor, each referencing its board by id in the handoff brief.

---

## Phase C: UI build (after Task 6's boards are approved) — Tasks 7–9

### Task 7: Enforce the gate in the learner UI

**Board:** the `LRN03-CourseOverview` extension from Task 6 — build to match it exactly (copy, icon, disabled styling), not from this task's own prose description.

**Files:**
- Modify: `src/components/learner/CourseOverviewView.tsx`

**Interfaces:**
- Consumes: `isSectionUnlocked` from Task 2; `progress?.lessonTimeByLessonId` (already fetched, `src/lib/data/progress.ts`).

- [ ] **Step 1: Compute per-section unlock state**

In `CourseOverviewView`, before the `course.sections.map(...)` render, compute `course.sections.map((_, i) => isSectionUnlocked(course, progress?.lessonTimeByLessonId ?? {}, i))` once into a `sectionUnlocked: boolean[]` array.

- [ ] **Step 2: Gate `canOpen` per lesson**

Change `const canOpen = enrolled;` (inside the lesson-row render) to `const canOpen = enrolled && sectionUnlocked[sectionIndex];` — requires tracking `sectionIndex` in the existing `course.sections.map((section) => ...)` call (switch to `course.sections.map((section, sectionIndex) => ...)`).

- [ ] **Step 3: Show a lock icon and message on a locked section's lessons**

Match the approved board exactly. As a starting point absent the board's specifics: when `!sectionUnlocked[sectionIndex]`, render the lesson row's leading icon as `lock` (matching the existing `quizPassed ? 'check' : allLessonsComplete ? 'clipboard' : 'lock'` pattern already used for the quiz row) and add one line under that section's header with the board's exact copy.

- [ ] **Step 4: Manually verify with `agent-browser`, screenshot against the board**

Start the dev server, open a course as a seeded learner with partial time logged on section 0's lessons, confirm section 1's lessons render locked with the message, then log enough time (via the existing heartbeat/hands-on actions) and confirm they unlock on refresh. Compare the screenshot against the board per `DEV-APPROACH.md`'s "100%-match rule," not just a description of it.

- [ ] **Step 5: Commit**

```bash
git add src/components/learner/CourseOverviewView.tsx
git commit -m "feat: lock next module's lessons until current module's hours are met"
```

---

### Task 8: "This Week" learner-facing panel

**Board:** the new `LRN` panel board from Task 6 — build to match it exactly, both states (cohort-learner-with-badge and self-enrolled-syllabus-only).

**Files:**
- Create: `src/components/learner/ThisWeekPanel.tsx`
- Modify: `src/components/learner/CourseOverviewView.tsx` (render the panel)
- Modify: `src/app/learner/courses/[courseId]/page.tsx` (fetch the data, pass as props)

**Interfaces:**
- Consumes: `getCourseWeeklySyllabus`, `getCurrentCohortWeekNumber`, `computeWeekStatus` (Task 4); `progress.lessonTimeByLessonId`/`timeSpentSeconds`/`handsOnSecondsSpent`; `sectionDurationMinutes`/`sectionHandsOnMinutes` (Task 2).

- [ ] **Step 1: Fetch the weekly data in the course page**

In `src/app/learner/courses/[courseId]/page.tsx`, call `getCourseWeeklySyllabus(courseId)` and `getCurrentCohortWeekNumber(user.id, courseId)` alongside the existing course/progress fetches; pass both down to `CourseOverviewView`.

- [ ] **Step 2: Build `ThisWeekPanel`**

Props: `{ syllabus: WeekPlan[]; currentWeekNumber: number | null; sectionTimeTotals: Record<string, { classroomSeconds: number; handsOnSeconds: number }> }`. When `currentWeekNumber` is `null` (no cohort), render every week in `syllabus` as a plain list (day, kind, minutes) with no badge, per the board's self-enrolled state. When it's a number, render only the matching `WeekPlan`'s blocks plus a met/behind badge computed by calling `computeWeekStatus` (Task 4, `src/lib/data/weekly-schedule.ts`) with today's weekday index — the same function Task 5's sweep calls, so the live badge and the persisted status never drift apart from using two different implementations of the same math.

- [ ] **Step 3: Render it in `CourseOverviewView`**

Match the board's layout exactly (position within the sticky column, spacing, card styling).

- [ ] **Step 4: Manually verify with `agent-browser`, screenshot against the board**

Open the course page as a cohort-enrolled seeded learner and as a self-enrolled one; confirm the cohort learner sees one week with a badge and the self-enrolled learner sees the full syllabus with no badge, matching the board's two states.

- [ ] **Step 5: Commit**

```bash
git add src/components/learner/ThisWeekPanel.tsx src/components/learner/CourseOverviewView.tsx src/app/learner/courses/[courseId]/page.tsx
git commit -m "feat: add This Week panel to the course overview"
```

---

### Task 9: Admin reporting — "behind on hours"

**Board:** the `RPT01-AdminReporting` extension from Task 6 — build to match it exactly.

**Files:**
- Modify: `src/lib/data/reporting.ts`
- Modify: `src/app/admin/analytics/page.tsx`
- Modify: `src/app/admin/analytics/AnalyticsView.tsx`
- Test: `tests/unit/reporting-behind-on-hours.test.ts`

**Interfaces:**
- Consumes: `CourseWeekStatus` (Task 1/5).
- Produces: `type BehindOnHoursLearner = { id: string; name: string; email: string; weekNumber: number; courseTitle: string }`; `getBehindOnHoursLearners(cohortId: string): Promise<BehindOnHoursLearner[]>`.

- [ ] **Step 1: Write the failing test**

```ts
it('lists a cohort learner whose latest CourseWeekStatus has classroomMet or handsOnMet false', async () => {
  // seed one CourseWeekStatus row with classroomMet: false for a cohort member
  const result = await getBehindOnHoursLearners(cohortId);
  expect(result).toHaveLength(1);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/reporting-behind-on-hours.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `getBehindOnHoursLearners`**

Same shape as `getAtRiskLearners` immediately above it in this file: `cohortMembership.findMany` for `learnerId`s, `getLearnerRoster()` for name/email, then one `courseWeekStatus.findMany({ where: { OR: [{ classroomMet: false }, { handsOnMet: false }], enrollment: { learnerId: { in: learnerIds } } }, orderBy: { checkedAt: 'desc' }, include: { enrollment: { include: { course: { select: { title: true } } } } } })`, grouped in memory to one (most recent) row per learner.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/reporting-behind-on-hours.test.ts`
Expected: PASS

- [ ] **Step 5: Wire into the analytics page and view**

In `page.tsx`, add `getBehindOnHoursLearners(cohort.id)` to the existing `Promise.all` alongside `trend`/`timeToComplete`/`atRisk`, add `behindOnHours` to the returned object and the `CohortReport` type. In `AnalyticsView.tsx`, add a new `Card` matching the board exactly — modeled on the existing "Trainees falling behind" card's structure (same empty-state copy pattern, same list-row style) but with the board's final copy, listing each learner's name + "Week N of {courseTitle}".

- [ ] **Step 6: Manually verify with `agent-browser`, screenshot against the board**

Open `/admin/analytics` after running the sweep against seeded data with at least one behind learner; confirm the new card renders with the right week/course, matching the board.

- [ ] **Step 7: Commit**

```bash
git add src/lib/data/reporting.ts src/app/admin/analytics tests/unit/reporting-behind-on-hours.test.ts
git commit -m "feat: surface behind-on-hours learners in admin reporting"
```

---

### Task 10: Whole-feature review

- [ ] **Step 1:** Run the full unit suite: `npx vitest run`. Expected: all green.
- [ ] **Step 2:** Run `npm run lint` and `npm run format`. Expected: clean.
- [ ] **Step 3:** Run `npx prisma migrate status` against the real target database and flag the result before this branch merges to `stage`, per `CLAUDE.local.md` #12 — do not merge past an unexpected result silently.
- [ ] **Step 4:** Dispatch a fresh reviewer (per `superpowers:requesting-code-review`) against the whole branch's diff, checking it against this plan's Review Focus section line by line **and** against the three approved boards (not just their text descriptions in Tasks 7–9).
- [ ] **Step 5:** Commit any fixes from the review, then stop — this plan does not include opening a PR or merging; follow this repo's own branch/PR convention (`CLAUDE.md`'s "Development approach and Plane" section) for that next step.
