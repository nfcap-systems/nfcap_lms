import { beforeEach, describe, expect, it } from 'vitest';
import { getLearnerCalendarEvents } from '@/lib/data/calendar';
import { prisma } from '@/lib/prisma';
import { mockAuthUser } from '../setup/auth-mock';
import {
  createCourse,
  createCohort,
  addCohortMember,
  enrollLearner,
  createWioaMasterCase,
  createAppointment,
  fakeUserId,
} from '../setup/fixtures';

describe('getLearnerCalendarEvents', () => {
  beforeEach(() => {
    mockAuthUser('LEARNER', fakeUserId());
  });

  it('merges sessions, appointments, deadlines and personal events for a given range', async () => {
    const learnerId = fakeUserId();
    const course = await createCourse();
    await enrollLearner(learnerId, course.id);
    const cohort = await createCohort();
    await addCohortMember(cohort.id, learnerId);
    const masterCase = await createWioaMasterCase({ learnerId });

    const now = new Date();
    const inRange = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
    const from = new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000);
    const to = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    await prisma.courseSession.create({
      data: {
        courseId: course.id,
        type: 'VIRTUAL_CLASS',
        title: 'Live Q&A',
        startsAt: inRange,
        endsAt: new Date(inRange.getTime() + 60 * 60 * 1000),
        timezone: 'America/Denver',
        meetingLink: 'https://example.test/meet',
        createdBy: fakeUserId(),
      },
    });
    await createAppointment({ masterCaseId: masterCase.id, scheduledAt: inRange });
    await prisma.cohortDeadline.create({
      data: { cohortId: cohort.id, label: 'Paperwork due', dueDate: inRange },
    });
    await prisma.personalCalendarEvent.create({
      data: { learnerId, title: 'Submit timesheet', startsAt: inRange },
    });

    const events = await getLearnerCalendarEvents(learnerId, from, to);

    expect(events.map((e) => e.source).sort()).toEqual(
      ['APPOINTMENT', 'DEADLINE', 'PERSONAL', 'SESSION'].sort(),
    );
  });

  it('excludes a CourseSession outside the requested range', async () => {
    const learnerId = fakeUserId();
    const course = await createCourse();
    await enrollLearner(learnerId, course.id);

    const now = new Date();
    await prisma.courseSession.create({
      data: {
        courseId: course.id,
        type: 'VIRTUAL_CLASS',
        title: 'Far future class',
        startsAt: new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000),
        endsAt: new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000 + 3600_000),
        timezone: 'America/Denver',
        meetingLink: 'https://example.test/meet',
        createdBy: fakeUserId(),
      },
    });

    const events = await getLearnerCalendarEvents(
      learnerId,
      now,
      new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
    );
    expect(events).toHaveLength(0);
  });

  it('marks allDay true only for DEADLINE events', async () => {
    const learnerId = fakeUserId();
    const cohort = await createCohort();
    await addCohortMember(cohort.id, learnerId);
    const dueDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await prisma.cohortDeadline.create({
      data: { cohortId: cohort.id, label: 'Paperwork due', dueDate },
    });
    await prisma.personalCalendarEvent.create({
      data: { learnerId, title: 'Reminder', startsAt: dueDate },
    });

    const events = await getLearnerCalendarEvents(
      learnerId,
      new Date(Date.now() - 1000),
      new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
    );

    for (const event of events) {
      expect(event.allDay).toBe(event.source === 'DEADLINE');
    }
  });

  it('marks editable true only for PERSONAL events', async () => {
    const learnerId = fakeUserId();
    const course = await createCourse();
    await enrollLearner(learnerId, course.id);
    const masterCase = await createWioaMasterCase({ learnerId });
    const now = new Date();

    await prisma.courseSession.create({
      data: {
        courseId: course.id,
        type: 'VIRTUAL_CLASS',
        title: 'Class',
        startsAt: now,
        endsAt: new Date(now.getTime() + 3600_000),
        timezone: 'America/Denver',
        meetingLink: 'https://example.test/meet',
        createdBy: fakeUserId(),
      },
    });
    await createAppointment({ masterCaseId: masterCase.id, scheduledAt: now });
    await prisma.personalCalendarEvent.create({
      data: { learnerId, title: 'Personal', startsAt: now },
    });

    const events = await getLearnerCalendarEvents(
      learnerId,
      new Date(now.getTime() - 1000),
      new Date(now.getTime() + 1000),
    );

    for (const event of events) {
      expect(event.editable).toBe(event.source === 'PERSONAL');
    }
  });

  it('renders an Appointment with no endsAt as a point-in-time item, without throwing', async () => {
    const learnerId = fakeUserId();
    const masterCase = await createWioaMasterCase({ learnerId });
    const now = new Date();
    await createAppointment({ masterCaseId: masterCase.id, scheduledAt: now });

    const events = await getLearnerCalendarEvents(
      learnerId,
      new Date(now.getTime() - 1000),
      new Date(now.getTime() + 1000),
    );

    expect(events).toHaveLength(1);
    expect(events[0].endsAt).toBeNull();
  });
});
