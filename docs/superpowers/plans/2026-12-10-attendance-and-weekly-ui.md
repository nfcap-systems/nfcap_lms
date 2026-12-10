# Admin-Verified Attendance + Weekly-Hours UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace learner self-reported hands-on time with Admin-verified, per-lesson attendance marking (gated to the real scheduled weekday), guarantee every learner lands in a cohort (new registrations auto-assigned, existing cohortless learners backfilled), and revamp three learner-facing UI surfaces (lesson list grouping, This-Week calendar chips, lock-progress clarity) that were confusing even with correct data.

**Architecture:** Extend the existing `LessonTimeSpent`/`Cohort` models rather than adding new tables — `isSectionUnlocked` keeps reading `handsOnSeconds` exactly as today, only who writes it changes. A new `Cohort.isActive` flag (single-active, atomic swap) drives both future auto-assignment and a one-time backfill. UI changes are additive restructuring of three existing client components, no new routes.

**Tech Stack:** Next.js 16 / React 19 Server Actions, Prisma 7, Vitest (unit tests, `tests/setup/fixtures.ts` + `tests/setup/auth-mock.ts`), existing `src/components/icons.tsx` icon set.

**Spec:** `docs/superpowers/specs/2026-12-10-attendance-and-weekly-ui-design.md`

## Global Constraints

- No "Instructor" role exists — attendance marking is Admin-only (`requireAdmin`), per the spec.
- `isSectionUnlocked` (`src/lib/types.ts:139`)'s comparison logic (classroom seconds + hands-on seconds vs. planned minutes, 100% threshold) does not change.
- `recordHandsOnMinutes` and its `LessonPlayerView.tsx` self-report UI are removed entirely, not left as a fallback.
- Attendance gate: "today's real date ≥ the *latest* scheduled hands-on weekday for that lesson" (not "==", and latest in case of a future split block) — never allow marking before the session could have happened.
- Marking is a per-lesson upsert (re-marking overwrites `handsOnMarkedAt`/`handsOnMarkedByAdminId`); no separate unmark action.
- `Cohort.isActive`: exactly one cohort active at a time, enforced by an atomic swap (same transaction pattern as `setLearnerCohort` in `src/lib/actions/cohorts.ts:148`).
- `courseInclude` (`src/lib/data/courses.ts`) keeps its single call site — no new joins added to it; any new per-lesson schedule read uses its own scoped `select`.
- Every new/changed Server Action follows this repo's existing per-file error convention already used by `recordHandsOnMinutes`/`recordLessonTime` (`{ ok: true } | { ok: false; error: string }`), not a thrown error, since these are expected-failure paths (not-yet-eligible, out-of-range input) on pages with conditional rendering.

## Review Focus

- A lesson whose hands-on block is scheduled for a weekday that has already passed in a *previous* week (learner started this section late) — must still be markable; the gate must not implicitly require "this week," only "on or after that weekday has occurred at least once." (Covered in Task 4's tests.)
- Marking attendance for a lesson with `handsOnMinutes === 0` (no hands-on component at all) — must be rejected; there's nothing to mark. (Covered in Task 5's tests.)
- Two cohorts both marked active in rapid succession (double-submit / race) — the atomic swap must never leave two cohorts active at once. (Covered in Task 2's tests.)
- A learner who already has a `CohortMembership` row when the backfill script runs — must be left untouched, not reassigned or duplicated. (Covered in Task 3's tests.)
- `ThisWeekPanel` rendering a day with more than one hands-on chip (Week 1's real seed data: 6 lessons, each contributing its own Friday chip) — every chip must independently show its own lesson's name and link, not collapse into one combined entry. (Covered in Task 8's tests.)

---

## Task 1: Schema — `Cohort.isActive` and `LessonTimeSpent` attendance columns

**Files:**
- Modify: `prisma/schema.prisma` (`Cohort` model, `LessonTimeSpent` model)
- Create: `prisma/migrations/<timestamp>_add_attendance_and_active_cohort/migration.sql`

**Interfaces:**
- Produces: `Cohort.isActive: boolean` (default `false`), `LessonTimeSpent.handsOnMarkedByAdminId: string | null`, `LessonTimeSpent.handsOnMarkedAt: DateTime | null`.

- [ ] **Step 1: Add fields to `prisma/schema.prisma`**

On `Cohort`: `isActive Boolean @default(false)`.
On `LessonTimeSpent`: `handsOnMarkedByAdminId String?` and `handsOnMarkedAt DateTime?`.

- [ ] **Step 2: Generate the migration**

Run: `npx prisma migrate dev --name add_attendance_and_active_cohort` (or, if no local/shadow DB is available in this environment, `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --script > prisma/migrations/<timestamp>_add_attendance_and_active_cohort/migration.sql`, matching this repo's documented fallback for environments without a shadow DB).
Expected: a new migration directory under `prisma/migrations/` with `ALTER TABLE "Cohort" ADD COLUMN "isActive" ...` and the two new `LessonTimeSpent` columns.

- [ ] **Step 3: Apply and verify against the real database**

Run: `npx prisma migrate status` then `npx prisma migrate deploy` if it shows the new migration as pending. Confirm with `npx prisma migrate status` again that nothing is pending. (Per `CLAUDE.local.md` #12 — flag the before/after `migrate status` output before this is merged, don't just note it.)

- [ ] **Step 4: Regenerate the client and restart any running dev server**

Run: `npx prisma generate`. (Per `CLAUDE.local.md` #3 — a running dev server's in-memory client won't see new fields until restarted.)

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat: add Cohort.isActive and LessonTimeSpent attendance columns"
```

---

## Task 2: Active-cohort mechanism (atomic swap) + fixture support

**Files:**
- Modify: `src/lib/actions/cohorts.ts` (add `setActiveCohort`)
- Modify: `src/lib/data/cohorts.ts` (add `getActiveCohortId`, add `isActive` to the `Cohort` and `CohortOption` types/queries)
- Modify: `tests/setup/fixtures.ts` (`createCohort` accepts an `isActive` override)
- Test: `tests/unit/cohorts-active.test.ts`

**Interfaces:**
- Produces: `setActiveCohort(cohortId: string): Promise<void>` (Admin-only action in `cohorts.ts`), `getActiveCohortId(): Promise<string | null>` (data helper in `data/cohorts.ts`).
- Consumes: `requireAdmin`, `logAuditEvent` from `src/lib/actions/guard.ts` / `./audit` (same imports `cohorts.ts` already has).

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { setActiveCohort } from '@/lib/actions/cohorts';
import { getActiveCohortId } from '@/lib/data/cohorts';
import { mockAuthUser } from '../setup/auth-mock';
import { createCohort, fakeUserId } from '../setup/fixtures';

describe('setActiveCohort', () => {
  it('leaves exactly one cohort active, swapping atomically', async () => {
    mockAuthUser('ADMIN', fakeUserId());
    const a = await createCohort();
    const b = await createCohort();

    await setActiveCohort(a.id);
    expect(await getActiveCohortId()).toBe(a.id);

    await setActiveCohort(b.id);
    const refreshedA = await prisma.cohort.findUniqueOrThrow({ where: { id: a.id } });
    expect(refreshedA.isActive).toBe(false);
    expect(await getActiveCohortId()).toBe(b.id);
  });

  it('returns null when no cohort is active', async () => {
    await createCohort();
    expect(await getActiveCohortId()).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/cohorts-active.test.ts`
Expected: FAIL — `setActiveCohort`/`getActiveCohortId` not defined.

- [ ] **Step 3: Add `isActive: boolean` override to `createCohort` in `tests/setup/fixtures.ts`**

`createCohort(overrides: Partial<{ name: string; isActive: boolean }> = {})` — pass `isActive: overrides.isActive ?? false` into `prisma.cohort.create`'s `data`.

- [ ] **Step 4: Implement `setActiveCohort(cohortId: string): Promise<void>` in `src/lib/actions/cohorts.ts`**

`requireAdmin()`, then in one `prisma.$transaction`: `updateMany({ where: { isActive: true }, data: { isActive: false } })` followed by `update({ where: { id: cohortId }, data: { isActive: true } })`. Log an audit event (`'SET_ACTIVE_COHORT'`, same shape as the file's other actions) and `revalidatePath('/admin')`.

- [ ] **Step 5: Implement `getActiveCohortId(): Promise<string | null>` in `src/lib/data/cohorts.ts`**

`prisma.cohort.findFirst({ where: { isActive: true }, select: { id: true } })`, return `.id ?? null`.

- [ ] **Step 6: Run test to verify it passes**

Run: `npx vitest run tests/unit/cohorts-active.test.ts`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add src/lib/actions/cohorts.ts src/lib/data/cohorts.ts tests/setup/fixtures.ts tests/unit/cohorts-active.test.ts
git commit -m "feat: add single-active-cohort swap mechanism"
```

---

## Task 3: Auto-assign at registration + backfill existing cohortless learners

**Files:**
- Modify: `src/lib/actions/auth.ts` (`signup`, after the `learnerProfile.create` block, before `if (data.session)` — currently ends around line 132)
- Create: `scripts/backfill-active-cohort.ts`
- Test: `tests/unit/signup-cohort-assignment.test.ts`

**Interfaces:**
- Consumes: `getActiveCohortId` (Task 2), `prisma.cohortMembership.upsert` (same idempotent pattern as `addLearnerToCohort`, `src/lib/actions/cohorts.ts:87`).

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { setActiveCohort } from '@/lib/actions/cohorts';
import { assignLearnerToActiveCohortIfAny } from '@/lib/actions/cohorts';
import { mockAuthUser } from '../setup/auth-mock';
import { createCohort, fakeUserId } from '../setup/fixtures';

describe('assignLearnerToActiveCohortIfAny', () => {
  it('assigns the learner to whichever cohort is active', async () => {
    mockAuthUser('ADMIN', fakeUserId());
    const cohort = await createCohort();
    await setActiveCohort(cohort.id);
    const learnerId = fakeUserId();

    await assignLearnerToActiveCohortIfAny(learnerId);

    const membership = await prisma.cohortMembership.findUnique({
      where: { cohortId_learnerId: { cohortId: cohort.id, learnerId } },
    });
    expect(membership).not.toBeNull();
  });

  it('is a no-op when no cohort is active', async () => {
    const learnerId = fakeUserId();
    await assignLearnerToActiveCohortIfAny(learnerId);
    const count = await prisma.cohortMembership.count({ where: { learnerId } });
    expect(count).toBe(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/signup-cohort-assignment.test.ts`
Expected: FAIL — `assignLearnerToActiveCohortIfAny` not defined.

- [ ] **Step 3: Implement `assignLearnerToActiveCohortIfAny(learnerId: string): Promise<void>` in `src/lib/actions/cohorts.ts`**

Call `getActiveCohortId()`; if null, return. Otherwise `prisma.cohortMembership.upsert({ where: { cohortId_learnerId: { cohortId, learnerId } }, update: {}, create: { cohortId, learnerId } })` — no `requireAdmin()` here, since `signup()` calls this for the brand-new learner themselves, before any session/role exists to check.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/signup-cohort-assignment.test.ts`
Expected: PASS

- [ ] **Step 5: Wire the call into `signup()` in `src/lib/actions/auth.ts`**

Immediately after the `withRlsContext(...)` block that creates the `LearnerProfile` (the block ending at the `);` before `if (data.session)`), add `await assignLearnerToActiveCohortIfAny(learnerId);`. Import `assignLearnerToActiveCohortIfAny` from `@/lib/actions/cohorts`.

- [ ] **Step 6: Write the backfill script `scripts/backfill-active-cohort.ts`**

A standalone script (same shape as `scripts/promote-role.ts`): find the active cohort via
`getActiveCohortId()`; if none, log and exit. `CohortMembership.learnerId` is a plain string, not
a Prisma relation (there is no `LearnerProfile`/`User` side to join through), so enumerate
learners via `getLearnerRoster()` (`src/lib/data/learners.ts:44` — lists every Supabase Auth user
with `role: 'LEARNER'`), then for each one call `prisma.cohortMembership.findUnique({ where: {
cohortId_learnerId: { cohortId: activeCohortId, learnerId } } })` — actually, simpler: just call
`assignLearnerToActiveCohortIfAny(learnerId)` for every learner in the roster; its `upsert`
(Task 3, Step 3) is already a no-op for anyone with an existing membership in *this* cohort, and
Review Focus requires it not to touch a learner who already has a membership in *any* cohort — so
first batch-fetch `prisma.cohortMembership.findMany({ where: { learnerId: { in: allLearnerIds } },
select: { learnerId: true } })` (one query, not one per learner, per `CLAUDE.md`'s "no per-entity
queries in a loop" convention) and only call `assignLearnerToActiveCohortIfAny` for learner ids
not in that result set. Log a count of how many were assigned.

- [ ] **Step 6b: Write a test proving the backfill script leaves already-cohorted learners alone**

```typescript
import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { setActiveCohort } from '@/lib/actions/cohorts';
import { runBackfill } from '../../scripts/backfill-active-cohort'; // export the body as a callable function; the script's own CLI entry point just calls it
import { mockAuthUser } from '../setup/auth-mock';
import { createCohort, addCohortMember, fakeUserId } from '../setup/fixtures';

it('does not move a learner already in a different cohort into the active one', async () => {
  mockAuthUser('ADMIN', fakeUserId());
  const originalCohort = await createCohort();
  const activeCohort = await createCohort();
  await setActiveCohort(activeCohort.id);
  const learnerId = fakeUserId();
  await addCohortMember(originalCohort.id, learnerId);
  // runBackfill enumerates via getLearnerRoster() in real use; accept an injectable learner-id
  // list for the test so it doesn't depend on a real Supabase Auth roster.
  await runBackfill({ learnerIds: [learnerId] });

  const memberships = await prisma.cohortMembership.findMany({ where: { learnerId } });
  expect(memberships).toHaveLength(1);
  expect(memberships[0].cohortId).toBe(originalCohort.id);
});
```

Run: `npx vitest run tests/unit/signup-cohort-assignment.test.ts -t "does not move"` — FAIL first (confirms `runBackfill` isn't exported/callable yet), then structure `scripts/backfill-active-cohort.ts` so its logic lives in an exported `runBackfill(opts?: { learnerIds?: string[] }): Promise<number>` (using `opts.learnerIds` when provided, else `getLearnerRoster()`), with the script's own `if (require.main === module)`-style entry point just calling it — then re-run to confirm PASS.

- [ ] **Step 7: Run the backfill script against the real database, after confirming with the user**

Run: `npx tsx scripts/backfill-active-cohort.ts` — this is a direct write to the shared live database; confirm with the user before running it (same standard as any other direct DB mutation per `CLAUDE.local.md` #13), and report the count it logs.

- [ ] **Step 8: Commit**

```bash
git add src/lib/actions/auth.ts src/lib/actions/cohorts.ts scripts/backfill-active-cohort.ts tests/unit/signup-cohort-assignment.test.ts
git commit -m "feat: auto-assign learners to the active cohort at signup, backfill existing"
```

---

## Task 4: Hands-on attendance eligibility (the Friday-gate check)

**Files:**
- Modify: `src/lib/weekly-schedule-calc.ts` (pure helper)
- Modify: `src/lib/data/weekly-schedule.ts` (DB-aware wrapper)
- Test: `tests/unit/weekly-schedule.test.ts` (add to existing file)

**Interfaces:**
- Produces: `latestHandsOnWeekdayIndex(blocks: ScheduleBlockView[]): number | null` (pure, `weekly-schedule-calc.ts`), `canMarkHandsOnAttendance(learnerId: string, courseSlug: string, lessonId: string): Promise<boolean>` (DB-aware, `weekly-schedule.ts`).
- Consumes: `getCurrentCohortWeekNumber` (existing, `weekly-schedule.ts:64`), `WEEKDAY_ORDER` (existing, internal to `weekly-schedule-calc.ts` — export it so this helper and `canMarkHandsOnAttendance` can both use it).

- [ ] **Step 1: Write the failing test for the pure helper**

```typescript
import { latestHandsOnWeekdayIndex } from '@/lib/weekly-schedule-calc';

describe('latestHandsOnWeekdayIndex', () => {
  it('returns the index of the latest HANDS_ON block', () => {
    const blocks = [
      { weekday: 'MONDAY' as const, kind: 'LECTURE' as const, minutes: 120 },
      { weekday: 'FRIDAY' as const, kind: 'HANDS_ON' as const, minutes: 60 },
    ];
    expect(latestHandsOnWeekdayIndex(blocks)).toBe(4); // FRIDAY
  });

  it('returns null when there is no HANDS_ON block', () => {
    const blocks = [{ weekday: 'MONDAY' as const, kind: 'LECTURE' as const, minutes: 120 }];
    expect(latestHandsOnWeekdayIndex(blocks)).toBeNull();
  });

  it('picks the later of two HANDS_ON blocks split across days', () => {
    const blocks = [
      { weekday: 'WEDNESDAY' as const, kind: 'HANDS_ON' as const, minutes: 30 },
      { weekday: 'FRIDAY' as const, kind: 'HANDS_ON' as const, minutes: 30 },
    ];
    expect(latestHandsOnWeekdayIndex(blocks)).toBe(4);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/weekly-schedule.test.ts -t latestHandsOnWeekdayIndex`
Expected: FAIL — not defined.

- [ ] **Step 3: Implement `latestHandsOnWeekdayIndex` in `src/lib/weekly-schedule-calc.ts`**

Export `WEEKDAY_ORDER` (currently private). Filter `blocks` to `kind === 'HANDS_ON'`, map to `WEEKDAY_ORDER.indexOf(b.weekday)`, return the max, or `null` if the filtered list is empty.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/weekly-schedule.test.ts -t latestHandsOnWeekdayIndex`
Expected: PASS

- [ ] **Step 5: Write the failing test for the DB-aware wrapper**

```typescript
import { canMarkHandsOnAttendance } from '@/lib/data/weekly-schedule';
// setup: a cohort with startDate 14 days ago (so "today" is in week 3 of the pathway),
// a course whose only section's one lesson has a FRIDAY HANDS_ON block, learner is a member.

it('is false before the lesson's scheduled weekday has occurred for the learner's current week', async () => {
  // cohort startDate = today (so today is day 1 of week 1; Friday of week 1 hasn't happened yet
  // unless today literally is Friday)
  // ... construct so today's weekday index < FRIDAY's index
  expect(await canMarkHandsOnAttendance(learnerId, course.slug, lesson.id)).toBe(false);
});

it('is true once the scheduled weekday has passed, even in a later week', async () => {
  // cohort startDate = 14 days ago, so the learner is now in week 3 — week 1's Friday is long past
  expect(await canMarkHandsOnAttendance(learnerId, course.slug, lesson.id)).toBe(true);
});
```

- [ ] **Step 6: Run test to verify it fails**

Run: `npx vitest run tests/unit/weekly-schedule.test.ts -t canMarkHandsOnAttendance`
Expected: FAIL — not defined.

- [ ] **Step 7: Implement `canMarkHandsOnAttendance(learnerId: string, courseSlug: string, lessonId: string): Promise<boolean>` in `src/lib/data/weekly-schedule.ts`**

Fetch the lesson's `scheduleBlocks` and which section/week it belongs to (same narrow `select` shape `getCourseWeeklySyllabus` already uses). Compute `latestHandsOnWeekdayIndex` for that lesson's blocks — if `null`, return `false` (nothing to mark). Compute the learner's current cohort week via `getCurrentCohortWeekNumber(learnerId, courseSlug)` — if `null` (no cohort — should not happen post-Task-3, but defend anyway), return `false`. If the lesson's own section's week number is *before* the learner's current week, return `true` (that week's whole schedule, including its Friday, is in the past). If it's the *current* week, return `true` only if today's real weekday index is `>=` the lesson's `latestHandsOnWeekdayIndex`. If it's a *future* week relative to the learner, return `false`.

- [ ] **Step 8: Run test to verify it passes**

Run: `npx vitest run tests/unit/weekly-schedule.test.ts -t canMarkHandsOnAttendance`
Expected: PASS

- [ ] **Step 9: Commit**

```bash
git add src/lib/weekly-schedule-calc.ts src/lib/data/weekly-schedule.ts tests/unit/weekly-schedule.test.ts
git commit -m "feat: add Friday-gate eligibility check for hands-on attendance marking"
```

---

## Task 5: Admin attendance-marking action, replacing learner self-report

**Files:**
- Modify: `src/lib/actions/progress.ts` (remove `recordHandsOnMinutes`; add `markHandsOnAttendance`)
- Modify: `src/lib/progress-gate.ts` (no signature change expected — confirm `checkSectionUnlocked`'s private helper in `progress.ts` still works unchanged, since `isSectionUnlocked` itself is untouched)
- Delete/replace: `tests/unit/hands-on-time.test.ts` (its `recordHandsOnMinutes` tests describe a removed action)
- Test: `tests/unit/hands-on-attendance.test.ts` (new)

**Interfaces:**
- Produces: `markHandsOnAttendance(courseSlug: string, learnerId: string, lessonId: string): Promise<ProgressActionResult>` (Admin-only).
- Consumes: `canMarkHandsOnAttendance` (Task 4), `requireAdmin` (`./guard`), `getCourseBySlug` (existing).

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { markHandsOnAttendance } from '@/lib/actions/progress';
import { mockAuthUser } from '../setup/auth-mock';
import { createCohort, addCohortMember, enrollLearner, fakeUserId } from '../setup/fixtures';
// plus a fixture building a course/section/lesson with a FRIDAY HANDS_ON schedule block —
// extend createCourseWithOneLesson or add a sibling fixture if none exists yet with schedule blocks.

describe('markHandsOnAttendance', () => {
  it('rejects a non-admin caller', async () => {
    mockAuthUser('LEARNER', fakeUserId());
    const result = await markHandsOnAttendance(course.slug, learnerId, lesson.id);
    expect(result.ok).toBe(false);
  });

  it('rejects marking before the scheduled weekday has occurred', async () => {
    mockAuthUser('ADMIN', fakeUserId());
    // cohort startDate = today, lesson's HANDS_ON block is FRIDAY, today is not yet Friday of week 1
    const result = await markHandsOnAttendance(course.slug, learnerId, lesson.id);
    expect(result.ok).toBe(false);
  });

  it('rejects a lesson with no hands-on component', async () => {
    mockAuthUser('ADMIN', fakeUserId());
    const result = await markHandsOnAttendance(course.slug, learnerId, lessonWithNoHandsOn.id);
    expect(result.ok).toBe(false);
  });

  it('credits the full lesson.handsOnMinutes and stamps the admin/time, once eligible', async () => {
    mockAuthUser('ADMIN', adminId);
    // cohort startDate = 7 days ago so today is past week 1's Friday
    const result = await markHandsOnAttendance(course.slug, learnerId, lesson.id);
    expect(result.ok).toBe(true);
    const row = await prisma.lessonTimeSpent.findFirst({ where: { lessonId: lesson.id } });
    expect(row?.handsOnSeconds).toBe(lesson.handsOnMinutes * 60);
    expect(row?.handsOnMarkedByAdminId).toBe(adminId);
    expect(row?.handsOnMarkedAt).not.toBeNull();
  });

  it('re-marking upserts rather than duplicating or erroring', async () => {
    mockAuthUser('ADMIN', fakeUserId());
    await markHandsOnAttendance(course.slug, learnerId, lesson.id);
    const second = await markHandsOnAttendance(course.slug, learnerId, lesson.id);
    expect(second.ok).toBe(true);
    const count = await prisma.lessonTimeSpent.count({ where: { lessonId: lesson.id } });
    expect(count).toBe(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/hands-on-attendance.test.ts`
Expected: FAIL — `markHandsOnAttendance` not defined.

- [ ] **Step 3: Remove `recordHandsOnMinutes` from `src/lib/actions/progress.ts`**

Delete the function and the now-unused `HANDS_ON_STEP_MINUTES`/`HANDS_ON_MAX_MINUTES`-adjacent validation it alone used (check nothing else references the removed code before deleting).

- [ ] **Step 4: Implement `markHandsOnAttendance(courseSlug: string, learnerId: string, lessonId: string): Promise<ProgressActionResult>` in `src/lib/actions/progress.ts`**

`requireAdmin()`. Look up the lesson (via `getCourseBySlug(courseSlug)`, find the lesson in its sections) — if `handsOnMinutes === 0`, return `{ ok: false, error: 'This lesson has no hands-on component.' }`. Call `canMarkHandsOnAttendance(learnerId, courseSlug, lessonId)` — if `false`, return `{ ok: false, error: "This lesson's hands-on session hasn't happened yet." }`. Otherwise `getOrCreateEnrollment(learnerId, courseSlug)`, then `prisma.lessonTimeSpent.upsert({ where: { enrollmentId_lessonId: { enrollmentId, lessonId } }, update: { handsOnSeconds: lesson.handsOnMinutes * 60, handsOnMarkedByAdminId: admin.id, handsOnMarkedAt: new Date() }, create: { enrollmentId, lessonId, handsOnSeconds: lesson.handsOnMinutes * 60, handsOnMarkedByAdminId: admin.id, handsOnMarkedAt: new Date() } })`. `revalidatePath` the learner's course overview and the admin learner-profile page. Return `{ ok: true }`.

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run tests/unit/hands-on-attendance.test.ts`
Expected: PASS

- [ ] **Step 6: Delete `tests/unit/hands-on-time.test.ts`'s `recordHandsOnMinutes` describe block**

Its two tests exercise a removed action. The second describe block (`getCourseProgress hands-on/classroom split`) still exercises real behavior — rewrite it to seed `handsOnSeconds` directly via `prisma.lessonTimeSpent` instead of calling the removed action, keeping the assertion on `getCourseProgress`'s shape.

- [ ] **Step 7: Run the full unit suite to verify nothing else references the removed action**

Run: `npx vitest run`
Expected: PASS (or pre-existing unrelated failures only — compare against the suite's state before this task).

- [ ] **Step 8: Commit**

```bash
git add src/lib/actions/progress.ts tests/unit/hands-on-attendance.test.ts tests/unit/hands-on-time.test.ts
git commit -m "feat: replace learner self-reported hands-on time with admin-marked attendance"
```

---

## Task 6: `LessonPlayerView` — remove self-report UI, show attendance status

**Files:**
- Modify: `src/components/learner/LessonPlayerView.tsx`

**Interfaces:**
- Consumes: `lessonTimeSpent?: { classroomSeconds: number; handsOnSeconds: number }` prop (existing, unchanged shape — attendance status is inferred from whether `handsOnSeconds >= handsOnTargetSeconds`, no new prop needed).

- [ ] **Step 1: Remove the self-report state and handler**

Delete `handsOnMinutesValue`/`setHandsOnMinutesValue`, `loggingHandsOn`/`setLoggingHandsOn` state (lines 68-69), the lesson-change reset of `handsOnMinutesValue` (lines 74-78, keep `prevLessonId` tracking only if still needed elsewhere — it is not used elsewhere in this file, so remove the whole block), `handleLogHandsOn` (lines 158-172), and the `recordHandsOnMinutes` import (line 10).

- [ ] **Step 2: Replace the stepper UI block (lines 282-323) with a read-only status line**

Keep the `hasHandsOn &&` guard. Render: if `handsOnActualSeconds >= handsOnTargetSeconds`, a confirmed-style line ("Hands-on time confirmed by staff"); otherwise a pending-style line ("Hands-on time: pending staff confirmation"). Reuse the existing `Badge`/text styling already used elsewhere in this file rather than introducing a new visual pattern.

- [ ] **Step 3: Manually verify in the browser**

Start the dev server, open a lesson with a hands-on component as a learner (`agent-browser` or manual). Confirm no stepper/Apply button renders, and the status line reflects the lesson's current `handsOnSeconds` vs. target.

- [ ] **Step 4: Commit**

```bash
git add src/components/learner/LessonPlayerView.tsx
git commit -m "feat: remove learner hands-on self-report UI, show staff-confirmation status"
```

---

## Task 7: Admin attendance-marking UI

**Files:**
- Modify: `src/components/admin/LearnerProfileView.tsx` (add an attendance section to the existing "enrollment" tab)
- Modify: whichever server component currently fetches this view's props (find via `grep -rn "LearnerProfileView" src/app`) — add the per-course `canMarkHandsOnAttendance` eligibility data this section needs.

**Interfaces:**
- Consumes: `markHandsOnAttendance` (Task 5), `canMarkHandsOnAttendance` (Task 4).

- [ ] **Step 1: Locate the enrollment tab's existing per-course rendering in `LearnerProfileView.tsx`**

Find where `CourseProgress`/`CourseUnlockRecord` already render per enrolled course (grep `CourseProgress` in this file) — this is the natural place to add a per-lesson attendance list, since it's already course-scoped per learner.

- [ ] **Step 2: Add a list of this learner's hands-on-bearing lessons not yet marked, each with a "Mark attended" button**

For the selected/current course, list lessons where `handsOnMinutes > 0` and `handsOnMarkedAt` is null (or show marked ones with their confirmation date, for visibility). Each "Mark attended" button is disabled when `canMarkHandsOnAttendance` is false for that lesson (server-computed, passed down as a prop per lesson — not recomputed client-side), calling `markHandsOnAttendance(course.slug, learnerId, lessonId)` on click via the existing `startTransition`/`toast`/`showActionError` pattern already used elsewhere in this file (see `setEvidenceStatus`'s call site for the pattern).

- [ ] **Step 3: Wire the eligibility data through from the server component**

In the page/server component that renders `LearnerProfileView`, call `canMarkHandsOnAttendance` for each relevant lesson and pass the per-lesson boolean down as a prop map, same as any other precomputed-on-the-server flag this view already receives.

- [ ] **Step 4: Manually verify in the browser**

As Admin, open a learner's profile, enrollment tab. Confirm: a lesson whose Friday hasn't arrived shows a disabled "Mark attended" (or is hidden with an explanatory note); a lesson whose Friday has passed is markable; clicking it updates the learner's progress (visible on refresh).

- [ ] **Step 5: Commit**

```bash
git add src/components/admin/LearnerProfileView.tsx
git commit -m "feat: add admin hands-on attendance marking UI"
```

---

## Task 8: `ThisWeekPanel` — chips name and link to their lesson

**Files:**
- Modify: `src/lib/data/weekly-schedule.ts` (`getCourseWeeklySyllabus`)
- Modify: `src/lib/weekly-schedule-calc.ts` (`ScheduleBlockView`/`WeekPlan` types)
- Modify: `src/components/learner/ThisWeekPanel.tsx`

**Interfaces:**
- Produces: `ScheduleBlockView` gains `lessonId: string` and `lessonTitle: string`.

- [ ] **Step 1: Write the failing test**

```typescript
import { getCourseWeeklySyllabus } from '@/lib/data/weekly-schedule';
// against a course fixture with a known lesson/scheduleBlock

it('includes the owning lesson id and title on each schedule block', async () => {
  const weeks = await getCourseWeeklySyllabus(course.slug);
  const block = weeks[0].blocks.find((b) => b.kind === 'HANDS_ON');
  expect(block?.lessonId).toBe(lesson.id);
  expect(block?.lessonTitle).toBe(lesson.title);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/weekly-schedule.test.ts -t "owning lesson"`
Expected: FAIL — `lessonId`/`lessonTitle` undefined on the block.

- [ ] **Step 3: Add `lessonId`/`lessonTitle` to `ScheduleBlockView` in `src/lib/weekly-schedule-calc.ts`**

- [ ] **Step 4: Update `getCourseWeeklySyllabus` in `src/lib/data/weekly-schedule.ts`**

Add `id: true, title: true` to the lesson `select`. Change the `blocks: section.lessons.flatMap((lesson) => lesson.scheduleBlocks)` line to map each block to include `lessonId: lesson.id, lessonTitle: lesson.title` alongside its existing fields.

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run tests/unit/weekly-schedule.test.ts -t "owning lesson"`
Expected: PASS

- [ ] **Step 6: Update `ThisWeekPanel.tsx`'s chip rendering (lines 170-198) to show the lesson title and link to it**

Wrap each chip (currently a `<div>`) in a `Link` (`next/link`, already imported pattern elsewhere in learner components, e.g. `CourseOverviewView.tsx`'s `/learner/courses/${course.id}/learn/${lesson.id}` route) pointing to `/learner/courses/${courseId}/learn/${block.lessonId}` — this component doesn't currently receive `courseId` as a prop; add it. Add the `block.lessonTitle` as a small label on the chip (truncate with the `maxWidth`/`textOverflow: ellipsis` pattern `CLAUDE.local.md` #5 requires for free-text content, with a `title` attribute for the full name).

- [ ] **Step 7: Update `ThisWeekPanel`'s caller to pass `courseId`**

Find the server component rendering `<ThisWeekPanel ... />` (grep `ThisWeekPanel` in `src/app`) and pass the course's `id`/slug through.

- [ ] **Step 8: Manually verify in the browser**

Open a learner's course with Week 1's real seed data (6 lessons, all Friday hands-on) — confirm Friday shows 6 distinct chips, each naming its own lesson, each clickable to that lesson.

- [ ] **Step 9: Commit**

```bash
git add src/lib/weekly-schedule-calc.ts src/lib/data/weekly-schedule.ts src/components/learner/ThisWeekPanel.tsx
git commit -m "feat: ThisWeekPanel chips name and link to their lesson"
```

---

## Task 9: Quantified unlock-progress + per-week lesson-list grouping

**Files:**
- Modify: `src/lib/types.ts` (extract `sectionUnlockProgress`, used by both the gate and the UI)
- Modify: `src/components/learner/CourseOverviewView.tsx`

**Interfaces:**
- Produces: `sectionUnlockProgress(course: Course, lessonTimeByLessonId: LessonTimeByLessonId, sectionIndex: number): { classroomActualSeconds: number; classroomPlannedMinutes: number; handsOnActualSeconds: number; handsOnPlannedMinutes: number }` in `src/lib/types.ts`.
- `isSectionUnlocked` is refactored to call this helper internally rather than duplicating its summation loop — same external behavior, same signature, verified by the existing `tests/unit/types-weekly-gate.test.ts` continuing to pass unmodified.

- [ ] **Step 1: Write the failing test**

```typescript
import { sectionUnlockProgress } from '@/lib/types';
// using the same course fixture shape types-weekly-gate.test.ts already builds

it('returns actual and planned minutes for the given section', () => {
  const progress = sectionUnlockProgress(course, lessonTimeByLessonId, 0);
  expect(progress.classroomPlannedMinutes).toBe(/* sum of section 0's lesson durations */);
  expect(progress.handsOnPlannedMinutes).toBe(/* sum of section 0's lesson handsOnMinutes */);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/types-weekly-gate.test.ts -t "returns actual and planned"`
Expected: FAIL — `sectionUnlockProgress` not defined.

- [ ] **Step 3: Extract `sectionUnlockProgress` in `src/lib/types.ts`, refactor `isSectionUnlocked` to use it**

Move the summation loop currently inside `isSectionUnlocked` (lines 151-160: `plannedClassroomMinutes`, `plannedHandsOnMinutes`, `actualClassroomSeconds`, `actualHandsOnSeconds`) into this new function, operating on `course.sections[sectionIndex - 1]` (guard `sectionIndex === 0` the same way the caller does — this helper assumes `sectionIndex >= 1`). `isSectionUnlocked` calls it and compares the returned actual/planned values exactly as it does today.

- [ ] **Step 4: Run `sectionUnlockProgress` test and the full existing gate suite**

Run: `npx vitest run tests/unit/types-weekly-gate.test.ts`
Expected: PASS — including every pre-existing test in this file, unmodified, still green (confirms the refactor changed nothing observable about `isSectionUnlocked`).

- [ ] **Step 5: Add per-week collapse state and progress text to `CourseOverviewView.tsx`**

Add a `useState<Set<string>>` (or per-section boolean map) tracking which section ids are expanded, defaulting to: the first locked section and the section containing the next incomplete lesson expanded, everything else collapsed (reasonable default — not specified further by the design, builder's call per its own "what's left to the builder" section). Add a chevron (`chevron-down`/`chevron-up` from `src/components/icons.tsx`) toggle button on each section header (the `div` currently at lines 261-289) that toggles that section's expanded state; when collapsed, don't render that section's `lessons.map(...)` block at all.

- [ ] **Step 6: Replace the bare lock message with quantified progress**

Where the locked-section header currently renders `· unlocks after "{previousSection.title}"` (lines 284-288), when `!sectionUnlocked`, call `sectionUnlockProgress(course, lessonTimeByLessonId, sectionIndex)` and render both categories' progress, e.g. for whichever category is short: `` `${formatTimeSpent(actualSeconds)} of ${formatTimeSpent(plannedMinutes * 60)} — ${formatTimeSpent(plannedMinutes * 60 - actualSeconds)} to go` `` (reuse `formatTimeSpent`, already imported elsewhere in learner components) instead of the bare "unlocks after" text.

- [ ] **Step 7: Add a per-week progress indicator to each section header**

Next to the section title (regardless of locked/unlocked), show `{completed lessons in this section} of {total lessons in this section}` — same `completedLessonIds` data already available in this component, just scoped per-section instead of only the course-level `{done} of {total}` already shown above the list.

- [ ] **Step 8: Manually verify in the browser**

Open a course with real seed data (10 sections, 43 lessons). Confirm: sections collapse/expand, a locked section shows quantified hours-to-go instead of a bare lock, each section shows its own lesson-count progress.

- [ ] **Step 9: Commit**

```bash
git add src/lib/types.ts src/components/learner/CourseOverviewView.tsx tests/unit/types-weekly-gate.test.ts
git commit -m "feat: per-week lesson-list grouping and quantified unlock progress"
```
