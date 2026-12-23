import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { getAllCourses, type AdminCourse } from '@/lib/data/courses';
import { getLearnerRoster } from '@/lib/data/learners';
import { getPendingReviewCount } from '@/lib/data/progress';
import { prisma } from '@/lib/prisma';

/** Numbers and course titles only — no id, name or email ever reaches the model. Counts learner
 * accounts only, like the dashboard, so staff preview enrollments don't inflate them. */
export async function getAdminTotals(courses: AdminCourse[]) {
  const [roster, enrollments, reviewsWaiting] = await Promise.all([
    getLearnerRoster(),
    prisma.enrollment.findMany({
      select: {
        learnerId: true,
        course: { select: { slug: true } },
        certificate: { select: { id: true } },
      },
    }),
    getPendingReviewCount(),
  ]);
  const learners = new Set(roster.map((l) => l.id));
  const rows = enrollments.filter((e) => learners.has(e.learnerId));
  return {
    learnersEnrolled: new Set(rows.map((e) => e.learnerId)).size,
    enrolledPerCourse: courses.map((c) => ({
      course: c.title,
      learners: rows.filter((e) => e.course.slug === c.id).length,
    })),
    evidenceReviewsWaiting: reviewsWaiting,
    publishedCourses: courses.filter((c) => c.published).length,
    draftCourses: courses.filter((c) => !c.published).length,
    certificatesIssued: rows.filter((e) => e.certificate).length,
  };
}

/** Admin panel only; the route hands it out after checking the session role. */
export const makeTotalsTool = () =>
  createTool({
    id: 'getTotals',
    description:
      'Current totals: learners enrolled (overall and per course), evidence reviews waiting, published and draft courses, certificates issued. Counts only.',
    inputSchema: z.object({}),
    execute: async () => {
      try {
        return await getAdminTotals(await getAllCourses());
      } catch (e) {
        console.error('[ai] totals failed', e);
        return { error: 'lookup failed' };
      }
    },
  });
