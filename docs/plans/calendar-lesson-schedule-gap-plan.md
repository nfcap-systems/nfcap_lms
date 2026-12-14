# Calendar lesson-schedule gap — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make lesson-schedule blocks (lecture/hands-on/review, currently only rendered on the
current-week "This Week's Plan" panel) show up on `/learner/calendar` too, so the panel's "View
all" link actually leads somewhere with that content.

**Architecture:** `LessonScheduleBlock` stores weekday + kind + minutes only (no real date — it's
deliberately cohort-relative). `src/lib/data/weekly-schedule.ts` already has every piece needed to
turn "weekday in course week N" into a real date (`getLearnerCohortStartDate`,
`getCourseWeekOffset`, `getCourseWeeklySyllabus`). This plan adds one new function there,
`getLearnerScheduleBlockEvents`, that walks every enrolled course's weekly syllabus, derives a real
date per block the same way `ThisWeekPanel.tsx` already does for the current week, and returns
`CalendarEvent[]`. `src/lib/data/calendar.ts`'s `getLearnerCalendarEvents` calls it as a 5th
parallel source, same as the other 4. A new `CalendarEventSource` value (`'LESSON'`) is added and
wired into the existing legend/styling in `CalendarView.tsx` + `design-system.css`.

**Tech Stack:** Next.js 16 / Prisma 7 / TypeScript, existing project conventions (see Global
Constraints).

**Spec:** This plan's own "Approaches" discussion (no separate design doc — small, contained
change; see conversation this plan was drafted from) chose: add the derivation to
`weekly-schedule.ts` (not inline in `calendar.ts`), because that file already owns every piece of
the week-number/weekday→date math this needs, and bind the new source by `from`/`to` the same way
every existing calendar source already is (so past weeks show on navigation, not just
today-forward) — consistent with `CourseSession`/`Appointment`/`CohortDeadline`/
`PersonalCalendarEvent` all behaving that way already.

**Branch:** Corrected after the executor verified `weekly-schedule.ts`, `weekly-schedule-calc.ts`,
and the `LessonScheduleBlock` model only exist on `feature/weekly-hours-tracking` (unmerged to
`stage`) — this plan is a real dependent of that branch, not a standalone sibling. Build both
tasks as commits on top of `feature/weekly-hours-tracking` itself (user decision), and let this
work ride along in that branch's own PR to `stage` rather than opening a separate one.

## Global Constraints

- Never add `export const dynamic = 'force-dynamic'` (CLAUDE.md perf convention #1).
- No per-entity query in a loop for anything that scales with data volume (convention #4) — this
  plan's per-course loop is a deliberate, flagged exception: a learner's enrolled-course count is
  bounded by one pathway's course list (small, fixed), not an unbounded collection. Flagged in
  Task 1, not silently done.
- `src/generated/prisma` is checked in and large — never grep it, never edit it.
- Prettier/ESLint are configured (`npm run format`, `npm run lint`) — both must stay clean.
- Tests live in `tests/unit/` (Vitest, real Postgres via `docker-compose.test.yml`) — this plan's
  tests follow the existing fixture pattern in `tests/setup/fixtures.ts`.

## Review Focus

- **Self-paced learner (no cohort membership):** `getLearnerCohortStartDate` returns `null` —
  must return `[]` immediately, not throw or produce garbage dates. Covered in Task 1.
- **Duplicate schedule blocks on the same lesson+weekday+kind:** the schema has no unique
  constraint on `(lessonId, weekday, kind)`, so two blocks can collide — event `id`s must still be
  unique or React/the calendar lib will misbehave on duplicate keys. Covered in Task 1 (id includes
  a per-day index, not just lesson+weekday+kind).
- **A course with zero `LessonScheduleBlock` rows** (every course not yet authored with real
  weekly content — CLAUDE.md notes most are seed-only) must contribute zero events, not throw.
  Covered in Task 1.
- **Range boundary:** a block whose derived date falls exactly on `from` or `to` must be included
  (inclusive bound, matching every other source's `gte`/`lte` semantics), not silently dropped at
  the edge. Covered in Task 1.
- **A learner enrolled in a course from a *different* pathway position** (week offset > 0, e.g.
  the second course in the pathway) must get dates offset into the future, not all starting from
  the cohort's own day-one. Covered in Task 1 (reuses `getCourseWeekOffset`, already tested
  elsewhere, and this plan's own test exercises the two-course case directly).

---

## Task 1: `getLearnerScheduleBlockEvents` in `weekly-schedule.ts` + wire into `calendar.ts`

**Files:**
- Modify: `src/lib/data/weekly-schedule.ts`
- Modify: `src/lib/data/calendar.ts`
- Test: `tests/unit/weekly-schedule.test.ts`

**Interfaces:**
- Consumes (already exported from `weekly-schedule.ts`): `getLearnerCohortStartDate(learnerId: string): Promise<Date | null>`, `getCourseWeekOffset(courseId: string): Promise<number>`, `getCourseWeeklySyllabus(courseSlug: string): Promise<WeekPlan[]>`. `WEEKDAY_ORDER` from `@/lib/weekly-schedule-calc` (`['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY']`, index 0-4).
- Produces: `getLearnerScheduleBlockEvents(learnerId: string, from: Date, to: Date): Promise<CalendarEvent[]>` — exported from `weekly-schedule.ts`. `CalendarEvent`/`CalendarEventSource` are `import type`-ed from `@/lib/data/calendar` (type-only import, so no runtime circular dependency with `calendar.ts` importing this function back).

- [ ] **Step 1: Add `'LESSON'` to `CalendarEventSource` in `src/lib/data/calendar.ts`**

```ts
export type CalendarEventSource = 'SESSION' | 'APPOINTMENT' | 'PERSONAL' | 'DEADLINE' | 'LESSON';
```

- [ ] **Step 2: Write the failing tests in `tests/unit/weekly-schedule.test.ts`**

Add a `describe('getLearnerScheduleBlockEvents', ...)` block. Use `createCourse`, `createCohort`,
`addCohortMember`, `enrollLearner`, `fakeUserId`, `mockAuthUser` from existing fixtures (same
pattern already used elsewhere in this file). Create a `LessonScheduleBlock` directly via
`prisma.lessonScheduleBlock.create` (course → section → lesson → block, mirroring how
`getCourseWeeklySyllabus`'s own tests or `createCourseWithOneLesson` build fixtures).

```ts
it('returns [] for a self-paced learner (no cohort membership)', async () => {
  const learnerId = fakeUserId();
  const course = await createCourseWithOneLesson();
  await enrollLearner(learnerId, course.course.id);

  const events = await getLearnerScheduleBlockEvents(learnerId, new Date(0), new Date(2100, 0, 1));
  expect(events).toEqual([]);
});

it('derives a real date from cohort startDate + weekday, within range', async () => {
  const learnerId = fakeUserId();
  const cohort = await createCohort({ startDate: /* a known Monday, e.g. */ new Date('2026-01-05') });
  await addCohortMember(cohort.id, learnerId);
  const { course, section, lesson } = await createCourseWithOneLesson();
  await enrollLearner(learnerId, course.id);
  await prisma.lessonScheduleBlock.create({
    data: { lessonId: lesson.id, weekday: 'WEDNESDAY', kind: 'HANDS_ON', minutes: 180, order: 1 },
  });

  const events = await getLearnerScheduleBlockEvents(
    learnerId,
    new Date('2026-01-01'),
    new Date('2026-01-31'),
  );
  expect(events).toHaveLength(1);
  expect(events[0].source).toBe('LESSON');
  expect(events[0].startsAt).toEqual(new Date('2026-01-07')); // cohort week 1 Wednesday
  expect(events[0].href).toBe(`/learner/courses/${course.slug}/learn/${lesson.id}`);
});

it('excludes a block whose derived date falls outside the requested range', async () => {
  // same setup as above but `to` cuts off before the derived date — expect []
});

it('offsets a second-pathway-position course into a later week', async () => {
  // two courses, second has pathwayOrder: 2 and one prior section — assert the second
  // course's block lands one week later than it would at offset 0
});
```

(Confirm `createCohort`'s `overrides` already accepts `startDate` — if not, extend its signature
in `tests/setup/fixtures.ts` to accept an optional `startDate` override; currently it always uses
`new Date()`.)

- [ ] **Step 3: Run tests to verify they fail**

Run: `npm run test:unit -- weekly-schedule` (or the project's actual Vitest invocation — check
`package.json` scripts if the name differs)
Expected: FAIL with "getLearnerScheduleBlockEvents is not a function" (or similar — not yet
exported).

- [ ] **Step 4: Implement `getLearnerScheduleBlockEvents` in `src/lib/data/weekly-schedule.ts`**

```ts
import { WEEKDAY_ORDER } from '@/lib/weekly-schedule-calc';
import type { CalendarEvent } from '@/lib/data/calendar';

const LESSON_EVENT_LABEL: Record<ScheduleBlockView['kind'], string> = {
  LECTURE: 'Lecture',
  HANDS_ON: 'Hands-on',
  REVIEW: 'Review',
};

/** 5th computed source for the Learner Calendar (src/lib/data/calendar.ts) — LessonScheduleBlock
 * is weekday-only (docs/plans/calendar-lesson-schedule-gap-plan.md), so every block's real date is
 * derived from the cohort's startDate the same way ThisWeekPanel.tsx already derives "this week"'s
 * dates, just extended across the full enrolled range instead of stopping at the current week.
 * shortcut: loops per enrolled course (2 queries each) rather than batching — a learner's
 * enrolled-course count is bounded by one pathway's course list, not unbounded; revisit only if
 * that assumption changes (multi-pathway, per CLAUDE.md's existing single-pathway note). */
export async function getLearnerScheduleBlockEvents(
  learnerId: string,
  from: Date,
  to: Date,
): Promise<CalendarEvent[]> {
  const startDate = await getLearnerCohortStartDate(learnerId);
  if (!startDate) return [];

  const enrollments = await prisma.enrollment.findMany({
    where: { learnerId },
    select: { course: { select: { slug: true } } },
  });
  if (enrollments.length === 0) return [];

  const events: CalendarEvent[] = [];
  for (const { course } of enrollments) {
    const courseSlug = course.slug;
    const [offset, weeks] = await Promise.all([
      getCourseWeekOffset(courseSlug),
      getCourseWeeklySyllabus(courseSlug),
    ]);
    for (const week of weeks) {
      const pathwayWeek = offset + week.weekNumber;
      const weekMonday = new Date(startDate);
      weekMonday.setDate(weekMonday.getDate() + (pathwayWeek - 1) * 7);

      const byDay = new Map<string, number>(); // dedupe counter for stable ids
      for (const block of week.blocks) {
        const blockDate = new Date(weekMonday);
        blockDate.setDate(blockDate.getDate() + WEEKDAY_ORDER.indexOf(block.weekday));
        if (blockDate < from || blockDate > to) continue;

        const dayKey = `${block.lessonId}-${block.weekday}-${block.kind}`;
        const dupeIndex = byDay.get(dayKey) ?? 0;
        byDay.set(dayKey, dupeIndex + 1);

        events.push({
          id: `lesson-${dayKey}-${dupeIndex}`,
          source: 'LESSON',
          title: block.lessonTitle ? `${block.lessonTitle} (${LESSON_EVENT_LABEL[block.kind]})` : LESSON_EVENT_LABEL[block.kind],
          startsAt: blockDate,
          endsAt: null,
          allDay: true,
          meetingLink: null,
          href: block.lessonId ? `/learner/courses/${courseSlug}/learn/${block.lessonId}` : null,
          editable: false,
          notes: null,
        });
      }
    }
  }
  return events;
}
```

**Corrected during review (caught by the executor, not in the original draft):** `Enrollment.courseId`
is the raw FK to `Course.id` (a cuid) — NOT the slug. `getCourseWeekOffset`/`getCourseWeeklySyllabus`
both expect the slug (confirmed: `getCourseWeeklySyllabus` queries `where: { slug: courseSlug }`;
the "courseId IS the slug" comment on `getCourseWeekOffset` refers to `AdminCourse.id` from
`src/lib/data/courses.ts`'s `mapCourse`, a different, already-slug-mapped id — not this raw FK).
Select `course: { select: { slug: true } }` on the enrollment query (shown above) and use that
slug everywhere, including the `href`.

- [ ] **Step 5: Wire it into `getLearnerCalendarEvents` in `src/lib/data/calendar.ts`**

Add a 5th parallel call alongside the existing `Promise.all([enrollments, cohortMemberships,
wioaCase, personalEvents])` — either fold it into that same `Promise.all` or add a second one; add
its result directly into the `events` array (it is already `CalendarEvent[]`, no `.map` needed,
unlike the other four sources).

```ts
import { getLearnerScheduleBlockEvents } from '@/lib/data/weekly-schedule';
// ...
const [enrollments, cohortMemberships, wioaCase, personalEvents, lessonEvents] = await Promise.all([
  // ...existing four...
  getLearnerScheduleBlockEvents(learnerId, from, to),
]);
// ...
const events: CalendarEvent[] = [
  // ...existing four .map(...) blocks...
  ...lessonEvents,
];
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npm run test:unit -- weekly-schedule`
Expected: PASS (all new tests + existing ones in the file)

- [ ] **Step 7: `npm run lint` and `tsc --noEmit` clean**

- [ ] **Step 8: Commit**

```bash
git add src/lib/data/weekly-schedule.ts src/lib/data/calendar.ts tests/setup/fixtures.ts tests/unit/weekly-schedule.test.ts
git commit -m "feat: add lesson-schedule events to the learner calendar

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

## Task 2: Legend + styling for the new `'LESSON'` source

**Files:**
- Modify: `src/app/learner/calendar/CalendarView.tsx`
- Modify: `src/app/design-system.css`

**Interfaces:**
- Consumes: `CalendarEventSource` now includes `'LESSON'` (Task 1, Step 1). Events with
  `source: 'LESSON'` and `allDay: true` already flow through `CalendarView.tsx`'s existing
  rendering — this task only adds the missing label/color/legend entries so they don't fall
  through as unstyled.

- [ ] **Step 1: Add CSS variables in `src/app/design-system.css`**

Next to the existing `--cal-*` block (around line 4575), add a 5th tint — pick one visually
distinct from the existing 4 (blue/class, purple/appointment, pending-orange/deadline,
teal/personal); amber avoids collision and matches the HANDS_ON tone already used in
`ThisWeekPanel.tsx`'s `BLOCK_BADGE_TONE`:

```css
--cal-lesson-bg: #fef3c7;
--cal-lesson-ink: #b45309;
--cal-lesson-border: #fde68a;
```

Add the matching Schedule-X override next to the other `.sx-calendar-panel .cal-evt-*` rules
(around line 4701):

```css
.sx-calendar-panel .cal-evt-lesson {
  --sx-color-primary: var(--cal-lesson-ink);
  --sx-color-primary-container: var(--cal-lesson-bg);
  --sx-color-on-primary-container: var(--cal-lesson-ink);
}
```

- [ ] **Step 2: Add `'LESSON'` to `SOURCE_LABEL` and `SOURCE_TAG_STYLE` in `CalendarView.tsx`**

```ts
const SOURCE_LABEL = {
  SESSION: 'Class',
  APPOINTMENT: 'Appointment',
  DEADLINE: 'Deadline',
  PERSONAL: 'Personal',
  LESSON: 'Lesson plan',
};
const SOURCE_TAG_STYLE = {
  SESSION: { bg: 'var(--cal-class-bg)', ink: 'var(--cal-class-ink)' },
  APPOINTMENT: { bg: 'var(--cal-appt-bg)', ink: 'var(--cal-appt-ink)' },
  DEADLINE: { bg: 'var(--cal-deadline-bg)', ink: 'var(--cal-deadline-ink)' },
  PERSONAL: { bg: 'var(--cal-personal-bg)', ink: 'var(--cal-personal-ink)' },
  LESSON: { bg: 'var(--cal-lesson-bg)', ink: 'var(--cal-lesson-ink)' },
};
```

- [ ] **Step 3: Add `'LESSON'` to the legend array (around line 244)**

```ts
{(['SESSION', 'APPOINTMENT', 'DEADLINE', 'PERSONAL', 'LESSON'] as const).map((source) => (
```

- [ ] **Step 4: `npm run lint` and `tsc --noEmit` clean**

- [ ] **Step 5: Manual check** — not a Playwright addition (this view has no existing e2e coverage
  per the plan's scope; adding one would hit the known `D-11` PPR-resumable-slot flake on dynamic
  routes under some layouts — check whether `/learner/calendar` is affected before adding any new
  e2e test here, per `CLAUDE.local.md` #11's "practical risk" note). Use `agent-browser` or the
  user's own browser against a learner with cohort membership + authored `LessonScheduleBlock`
  rows: open `/learner/courses/[courseId]`, click "View all" on the This Week panel, confirm the
  lesson blocks now appear on `/learner/calendar` with the new amber "Lesson plan" tag, and that
  navigating to a different month still shows/hides blocks correctly at the range edges.

- [ ] **Step 6: Commit**

```bash
git add src/app/learner/calendar/CalendarView.tsx src/app/design-system.css
git commit -m "feat: style the new LESSON calendar source

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```
