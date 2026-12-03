import { describe, expect, it } from 'vitest';
import {
  createPersonalCalendarEvent,
  updatePersonalCalendarEvent,
  deletePersonalCalendarEvent,
} from '@/lib/actions/personalCalendarEvents';
import { prisma } from '@/lib/prisma';
import { mockAuthUser } from '../setup/auth-mock';
import { fakeUserId } from '../setup/fixtures';

describe('personal calendar event actions', () => {
  it('create scopes the new row to the current authenticated user', async () => {
    const learnerId = fakeUserId();
    mockAuthUser('LEARNER', learnerId);

    const result = await createPersonalCalendarEvent({
      title: 'Submit timesheet',
      startsAt: new Date().toISOString(),
      endsAt: null,
      notes: null,
    });
    expect(result.ok).toBe(true);

    const rows = await prisma.personalCalendarEvent.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].learnerId).toBe(learnerId);
  });

  it("one learner's update call against another learner's event id is refused, not silently applied", async () => {
    const owner = fakeUserId();
    const attacker = fakeUserId();

    mockAuthUser('LEARNER', owner);
    await createPersonalCalendarEvent({
      title: 'Original',
      startsAt: new Date().toISOString(),
      endsAt: null,
      notes: null,
    });
    const [event] = await prisma.personalCalendarEvent.findMany();

    mockAuthUser('LEARNER', attacker);
    const result = await updatePersonalCalendarEvent(event.id, {
      title: 'Hijacked',
      startsAt: new Date().toISOString(),
      endsAt: null,
      notes: null,
    });

    expect(result.ok).toBe(false);
    const unchanged = await prisma.personalCalendarEvent.findUniqueOrThrow({
      where: { id: event.id },
    });
    expect(unchanged.title).toBe('Original');
  });

  it("one learner's delete call against another learner's event id is refused, never silently succeeds", async () => {
    const owner = fakeUserId();
    const attacker = fakeUserId();

    mockAuthUser('LEARNER', owner);
    await createPersonalCalendarEvent({
      title: 'Keep me',
      startsAt: new Date().toISOString(),
      endsAt: null,
      notes: null,
    });
    const [event] = await prisma.personalCalendarEvent.findMany();

    mockAuthUser('LEARNER', attacker);
    const result = await deletePersonalCalendarEvent(event.id);
    expect(result.ok).toBe(false);

    const stillThere = await prisma.personalCalendarEvent.findUnique({ where: { id: event.id } });
    expect(stillThere).not.toBeNull();
  });

  it('a learner can update and delete their own event', async () => {
    const learnerId = fakeUserId();
    mockAuthUser('LEARNER', learnerId);

    await createPersonalCalendarEvent({
      title: 'Original',
      startsAt: new Date().toISOString(),
      endsAt: null,
      notes: null,
    });
    const [event] = await prisma.personalCalendarEvent.findMany();

    const updateResult = await updatePersonalCalendarEvent(event.id, {
      title: 'Updated',
      startsAt: new Date().toISOString(),
      endsAt: null,
      notes: 'a note',
    });
    expect(updateResult.ok).toBe(true);

    const deleteResult = await deletePersonalCalendarEvent(event.id);
    expect(deleteResult.ok).toBe(true);
    expect(await prisma.personalCalendarEvent.findUnique({ where: { id: event.id } })).toBeNull();
  });
});
