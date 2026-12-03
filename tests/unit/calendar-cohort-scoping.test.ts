import { beforeEach, describe, expect, it } from 'vitest';
import { getLearnerCalendarEvents } from '@/lib/data/calendar';
import { prisma } from '@/lib/prisma';
import { mockAuthUser } from '../setup/auth-mock';
import {
  createCourse,
  createCohort,
  addCohortMember,
  enrollLearner,
  fakeUserId,
} from '../setup/fixtures';

describe('CourseSession cohort scoping', () => {
  beforeEach(() => {
    mockAuthUser('LEARNER', fakeUserId());
  });

  it('a session with cohortId: null appears for every learner enrolled in the course', async () => {
    const course = await createCourse();
    const learnerA = fakeUserId();
    const learnerB = fakeUserId();
    await enrollLearner(learnerA, course.id);
    await enrollLearner(learnerB, course.id);

    const now = new Date();
    await prisma.courseSession.create({
      data: {
        courseId: course.id,
        cohortId: null,
        type: 'VIRTUAL_CLASS',
        title: 'Course-wide class',
        startsAt: now,
        endsAt: new Date(now.getTime() + 3600_000),
        timezone: 'America/Denver',
        meetingLink: 'https://example.test/meet',
        createdBy: fakeUserId(),
      },
    });

    const from = new Date(now.getTime() - 1000);
    const to = new Date(now.getTime() + 1000);
    expect(await getLearnerCalendarEvents(learnerA, from, to)).toHaveLength(1);
    expect(await getLearnerCalendarEvents(learnerB, from, to)).toHaveLength(1);
  });

  it("a session with cohortId set appears only for that cohort's members", async () => {
    const course = await createCourse();
    const inCohort = fakeUserId();
    const notInCohort = fakeUserId();
    await enrollLearner(inCohort, course.id);
    await enrollLearner(notInCohort, course.id);

    const cohort = await createCohort();
    await addCohortMember(cohort.id, inCohort);

    const now = new Date();
    await prisma.courseSession.create({
      data: {
        courseId: course.id,
        cohortId: cohort.id,
        type: 'VIRTUAL_CLASS',
        title: 'Cohort-only class',
        startsAt: now,
        endsAt: new Date(now.getTime() + 3600_000),
        timezone: 'America/Denver',
        meetingLink: 'https://example.test/meet',
        createdBy: fakeUserId(),
      },
    });

    const from = new Date(now.getTime() - 1000);
    const to = new Date(now.getTime() + 1000);
    expect(await getLearnerCalendarEvents(inCohort, from, to)).toHaveLength(1);
    expect(await getLearnerCalendarEvents(notInCohort, from, to)).toHaveLength(0);
  });
});
