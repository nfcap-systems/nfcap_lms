import { describe, expect, it } from 'vitest';
import { runSessionReminderSweep } from '@/lib/actions/wioa-notifications';
import { prisma } from '@/lib/prisma';
import {
  createCourse,
  enrollLearner,
  createWioaMasterCase,
  createAppointment,
  fakeUserId,
} from '../setup/fixtures';

describe('runSessionReminderSweep', () => {
  it('a CourseSession starting within 24h produces one Notification for each enrolled learner', async () => {
    const course = await createCourse();
    const learnerId = fakeUserId();
    await enrollLearner(learnerId, course.id);

    const soon = new Date(Date.now() + 2 * 60 * 60 * 1000);
    await prisma.courseSession.create({
      data: {
        courseId: course.id,
        type: 'VIRTUAL_CLASS',
        title: 'Live Q&A',
        startsAt: soon,
        endsAt: new Date(soon.getTime() + 3600_000),
        timezone: 'America/Denver',
        meetingLink: 'https://example.test/meet',
        createdBy: fakeUserId(),
      },
    });

    await runSessionReminderSweep();

    const notifications = await prisma.notification.findMany({
      where: { userId: learnerId, type: 'SESSION_UPCOMING' },
    });
    expect(notifications).toHaveLength(1);
  });

  it('a session starting in 48h does not produce a notification', async () => {
    const course = await createCourse();
    const learnerId = fakeUserId();
    await enrollLearner(learnerId, course.id);

    const farOut = new Date(Date.now() + 48 * 60 * 60 * 1000);
    await prisma.courseSession.create({
      data: {
        courseId: course.id,
        type: 'VIRTUAL_CLASS',
        title: 'Far class',
        startsAt: farOut,
        endsAt: new Date(farOut.getTime() + 3600_000),
        timezone: 'America/Denver',
        meetingLink: 'https://example.test/meet',
        createdBy: fakeUserId(),
      },
    });

    await runSessionReminderSweep();

    const notifications = await prisma.notification.findMany({
      where: { userId: learnerId, type: 'SESSION_UPCOMING' },
    });
    expect(notifications).toHaveLength(0);
  });

  it('an Appointment starting within 24h produces one Notification for the case learner', async () => {
    const learnerId = fakeUserId();
    const masterCase = await createWioaMasterCase({ learnerId });
    const soon = new Date(Date.now() + 2 * 60 * 60 * 1000);
    await createAppointment({ masterCaseId: masterCase.id, scheduledAt: soon });

    const result = await runSessionReminderSweep();
    expect(result.notificationsEmitted).toBeGreaterThanOrEqual(1);

    const notifications = await prisma.notification.findMany({
      where: { userId: learnerId, type: 'SESSION_UPCOMING' },
    });
    expect(notifications).toHaveLength(1);
  });

  it('a PersonalCalendarEvent never produces a notification, even starting within 24h', async () => {
    const learnerId = fakeUserId();
    await prisma.personalCalendarEvent.create({
      data: {
        learnerId,
        title: 'Submit timesheet',
        startsAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
      },
    });

    await runSessionReminderSweep();

    const notifications = await prisma.notification.findMany({
      where: { userId: learnerId, type: 'SESSION_UPCOMING' },
    });
    expect(notifications).toHaveLength(0);
  });
});
