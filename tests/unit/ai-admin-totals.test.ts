import { describe, expect, it, vi } from 'vitest';
import type { AdminCourse } from '@/lib/data/courses';

const row = (learnerId: string, slug: string, certificate: object | null = null) => ({
  learnerId,
  course: { slug },
  certificate,
});
vi.mock('@/lib/data/courses', () => ({ getAllCourses: vi.fn() }));
vi.mock('@/lib/data/learners', () => ({
  getLearnerRoster: async () => [{ id: 'u1' }, { id: 'u2' }],
}));
vi.mock('@/lib/data/progress', () => ({ getPendingReviewCount: async () => 3 }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    enrollment: {
      findMany: async () => [
        row('u1', 'a', { id: 'c' }),
        row('u1', 'b'),
        row('u2', 'a'),
        row('staff', 'a', { id: 'x' }),
      ],
    },
  },
}));

import { getAdminTotals } from '@/lib/ai/admin-totals';

describe('getAdminTotals', () => {
  it('counts learners once, ignores staff enrollments and returns no ids', async () => {
    const courses = [
      { id: 'a', title: 'A', published: true },
      { id: 'b', title: 'B', published: false },
    ] as AdminCourse[];
    const totals = await getAdminTotals(courses);
    expect(totals).toEqual({
      learnersEnrolled: 2,
      enrolledPerCourse: [
        { course: 'A', learners: 2 },
        { course: 'B', learners: 1 },
      ],
      evidenceReviewsWaiting: 3,
      publishedCourses: 1,
      draftCourses: 1,
      certificatesIssued: 1,
    });
    expect(JSON.stringify(totals)).not.toMatch(/u1|u2|staff/);
  });
});
