import { prisma } from '@/lib/prisma';

export type CalendarEventSource = 'SESSION' | 'APPOINTMENT' | 'PERSONAL' | 'DEADLINE';

/** Normalized shape for the Learner Calendar (docs/plans/learner-calendar-kickoff.md) — a
 * read-side merge of four sources, not a new table. `allDay` is true only for DEADLINE (date-only,
 * no clock time). `editable` is true only for PERSONAL — the UI uses this one flag to decide
 * whether to show edit/delete affordances, instead of re-deriving "is this mine" per component
 * (the duplication mistake CLAUDE.local.md #9 warns about). */
export type CalendarEvent = {
  id: string;
  source: CalendarEventSource;
  title: string;
  startsAt: Date;
  endsAt: Date | null;
  allDay: boolean;
  meetingLink: string | null;
  href: string | null;
  editable: boolean;
  /** Only set for PERSONAL — the one source with free-text notes to re-populate an edit form. */
  notes: string | null;
};

/** This learner's calendar items across all four sources, range-bound on every side (no
 * load-then-filter, per CLAUDE.md's performance conventions). A `CourseSession` with `cohortId`
 * set only appears for learners in that cohort; `cohortId: null` means course-wide. */
export async function getLearnerCalendarEvents(
  learnerId: string,
  from: Date,
  to: Date,
): Promise<CalendarEvent[]> {
  const [enrollments, cohortMemberships, wioaCase, personalEvents] = await Promise.all([
    prisma.enrollment.findMany({ where: { learnerId }, select: { courseId: true } }),
    prisma.cohortMembership.findMany({ where: { learnerId }, select: { cohortId: true } }),
    prisma.wioaCase.findUnique({ where: { learnerId }, select: { id: true } }),
    prisma.personalCalendarEvent.findMany({
      // overlap, not just "starts in range" — an event that starts before `from` and ends inside
      // it (e.g. spans midnight) would otherwise vanish from that day's view entirely.
      where: {
        learnerId,
        startsAt: { lte: to },
        OR: [{ endsAt: { gte: from } }, { endsAt: null, startsAt: { gte: from } }],
      },
      orderBy: { startsAt: 'asc' },
    }),
  ]);

  const courseIds = enrollments.map((e) => e.courseId);
  const cohortIds = cohortMemberships.map((m) => m.cohortId);

  const [sessions, appointments, deadlines] = await Promise.all([
    courseIds.length === 0
      ? []
      : prisma.courseSession.findMany({
          where: {
            courseId: { in: courseIds },
            course: { isPublished: true },
            canceledAt: null,
            // overlap, not just "starts in range" — see personalEvents query above for why.
            startsAt: { lte: to },
            endsAt: { gte: from },
            OR: [{ cohortId: null }, { cohortId: { in: cohortIds } }],
          },
          select: {
            id: true,
            title: true,
            startsAt: true,
            endsAt: true,
            meetingLink: true,
            course: { select: { slug: true } },
          },
          orderBy: { startsAt: 'asc' },
        }),
    wioaCase
      ? prisma.appointment.findMany({
          where: { masterCaseId: wioaCase.id, scheduledAt: { gte: from, lte: to } },
          select: { id: true, type: true, scheduledAt: true },
          orderBy: { scheduledAt: 'asc' },
        })
      : [],
    cohortIds.length === 0
      ? []
      : prisma.cohortDeadline.findMany({
          where: { cohortId: { in: cohortIds }, dueDate: { gte: from, lte: to } },
          select: { id: true, label: true, dueDate: true },
          orderBy: { dueDate: 'asc' },
        }),
  ]);

  const events: CalendarEvent[] = [
    ...sessions.map((s) => ({
      id: `session-${s.id}`,
      source: 'SESSION' as const,
      title: s.title,
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      allDay: false,
      meetingLink: s.meetingLink,
      href: `/learner/courses/${s.course.slug}`,
      editable: false,
      notes: null,
    })),
    ...appointments.map((a) => ({
      id: `appointment-${a.id}`,
      source: 'APPOINTMENT' as const,
      title: `${a.type.charAt(0) + a.type.slice(1).toLowerCase()} appointment`,
      startsAt: a.scheduledAt,
      endsAt: null,
      allDay: false,
      meetingLink: null,
      href: '/learner/funding',
      editable: false,
      notes: null,
    })),
    ...deadlines.map((d) => ({
      id: `deadline-${d.id}`,
      source: 'DEADLINE' as const,
      title: d.label,
      startsAt: d.dueDate,
      endsAt: null,
      allDay: true,
      meetingLink: null,
      // shortcut: CohortDeadline has no course/evidence link in the schema (only
      // cohort -> pathway), so this can't point at "the" relevant course the plan describes —
      // My Learning is the closest real destination; revisit if CohortDeadline ever gains a
      // courseId.
      href: '/learner/my-learning',
      editable: false,
      notes: null,
    })),
    ...personalEvents.map((p) => ({
      id: `personal-${p.id}`,
      source: 'PERSONAL' as const,
      title: p.title,
      startsAt: p.startsAt,
      endsAt: p.endsAt,
      allDay: false,
      meetingLink: null,
      href: null,
      editable: true,
      notes: p.notes,
    })),
  ];

  return events.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

export type CourseSessionForAdmin = {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  cohortName: string | null;
  recurrenceGroupId: string | null;
};

/** Upcoming (not canceled, not yet started) sessions for one course — the Admin scheduling
 * screen's "Cancel" list (docs/plans/learner-calendar-kickoff.md). */
export async function getUpcomingCourseSessions(
  courseSlug: string,
): Promise<CourseSessionForAdmin[]> {
  const sessions = await prisma.courseSession.findMany({
    where: { course: { slug: courseSlug }, canceledAt: null, startsAt: { gte: new Date() } },
    select: {
      id: true,
      title: true,
      startsAt: true,
      endsAt: true,
      recurrenceGroupId: true,
      cohort: { select: { name: true } },
    },
    orderBy: { startsAt: 'asc' },
  });
  return sessions.map((s) => ({
    id: s.id,
    title: s.title,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    cohortName: s.cohort?.name ?? null,
    recurrenceGroupId: s.recurrenceGroupId,
  }));
}
