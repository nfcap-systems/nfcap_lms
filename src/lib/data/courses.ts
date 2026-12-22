import { cache } from 'react';
import { prisma } from '@/lib/prisma';
import type { CourseWhereInput } from '@/generated/prisma/models';
import type {
  AssessmentCriterion,
  Course,
  ContentBlock,
  ContentBlockType,
  Lesson,
  LessonType,
} from '@/lib/types';

export type AdminCourse = Course & { published: boolean; updatedAt: Date };

const courseInclude = {
  sections: {
    orderBy: { order: 'asc' as const },
    include: {
      lessons: {
        orderBy: { order: 'asc' as const },
        include: {
          blocks: { orderBy: { order: 'asc' as const } },
          files: { orderBy: { order: 'asc' as const } },
        },
      },
    },
  },
  // Questions are shared bank items now (AssessmentQuestion is the join) — see
  // docs/build/LAYER1_DATA_MODEL_DESIGN.md's Quiz Bank cross-course sharing decision.
  assessment: {
    include: { questions: { orderBy: { order: 'asc' as const }, include: { question: true } } },
  },
};

const contentBlockTypeMap: Record<string, ContentBlockType> = {
  TEXT: 'text',
  BULLET_LIST: 'bullet-list',
  NUMBERED_LIST: 'numbered-list',
  HEADER_1: 'header-1',
  HEADER_2: 'header-2',
  HEADER_3: 'header-3',
  IMAGE: 'image',
  VIDEO: 'video',
};

async function findCourses(where?: CourseWhereInput) {
  return prisma.course.findMany({
    where,
    orderBy: { pathwayOrder: 'asc' },
    include: courseInclude,
  });
}

type DbCourse = Awaited<ReturnType<typeof findCourses>>[number];

// `Course.id` is the route/lookup key everywhere in the app (URLs, progress-store keys) — it's
// mapped to the DB's readable `slug`, not the internal cuid, so routes stay human-readable
// (/learner/courses/safety-tools) and the not-yet-migrated progress-store's mock keys still line
// up. Section/lesson ids stay as real DB ids since nothing routes by them.
function mapCourse(db: DbCourse, withAnswers = false): AdminCourse {
  return {
    id: db.slug,
    code: db.code,
    title: db.title,
    description: db.description,
    category: db.category,
    access: db.access === 'RESTRICTED' ? 'restricted' : 'open',
    pathwayOrder: db.pathwayOrder,
    evidencePrompt: db.evidencePrompt,
    thumbnail: db.thumbnail,
    published: db.isPublished,
    updatedAt: db.updatedAt,
    sections: db.sections.map((section) => ({
      id: section.id,
      code: section.code,
      title: section.title,
      lessons: section.lessons.map((lesson): Lesson => ({
        id: lesson.id,
        code: lesson.code,
        title: lesson.title,
        type: lesson.type.toLowerCase() as LessonType,
        durationMinutes: lesson.durationMinutes,
        handsOnMinutes: lesson.handsOnMinutes,
        thumbnail: lesson.thumbnail,
        files: lesson.files.map((f) => ({ id: f.id, name: f.name, size: f.size })),
        blocks: lesson.blocks.map((block): ContentBlock => ({
          id: block.id,
          type: contentBlockTypeMap[block.type],
          content: block.content,
          items: block.items,
          url: block.url ?? undefined,
          order: block.order,
        })),
      })),
    })),
    assessment: {
      id: db.assessment?.id ?? '',
      passThreshold: db.assessment?.passThreshold ?? 0.75,
      maxAttempts: db.assessment?.maxAttempts ?? null,
      questions: (db.assessment?.questions ?? []).map((link) => ({
        id: link.question.id,
        prompt: link.question.prompt,
        options: link.question.options,
        ...(withAnswers && { correctIndex: link.question.correctIndex }),
      })),
    },
  };
}

export type CoursePathwayEntry = { id: string; title: string };

/** Course id (slug, the same lookup key `getAllCourses` uses) + title only, in pathway order —
 * for Partner Staff's trainee-detail course-progress panel (PTN02-LearnerDetail), which needs
 * nothing else. Deliberately bypasses `courseInclude` (CLAUDE.md performance conventions — don't
 * add new call sites to it, fetch the narrowest shape that works). */
export async function getCoursePathwayList(): Promise<CoursePathwayEntry[]> {
  const courses = await prisma.course.findMany({
    orderBy: { pathwayOrder: 'asc' },
    select: { slug: true, title: true },
  });
  return courses.map((c) => ({ id: c.slug, title: c.title }));
}

/** All courses regardless of publish state — for admin, and for any learner-facing lookup where
 * a course a learner is already enrolled in must stay reachable even if Admin unpublished it. */
// cache(): one full-curriculum fetch per request, shared with getPublishedCourses below — pages that
// call both (Home, Explore) used to load every lesson/block/question twice.
export const getAllCourses = cache(async (): Promise<AdminCourse[]> => {
  const courses = await findCourses();
  return courses.map((course) => mapCourse(course));
});

/** For Home, My Learning, Explore and Certificates: same shape, but lesson `blocks`/`files` and quiz `questions`
 * come back EMPTY and their tables are never read. Don't use it anywhere that renders them. */
export const getCourseSummaries = cache(async (): Promise<AdminCourse[]> => {
  const courses = await prisma.course.findMany({
    orderBy: { pathwayOrder: 'asc' },
    include: {
      sections: {
        orderBy: { order: 'asc' },
        include: { lessons: { orderBy: { order: 'asc' } } },
      },
    },
  });
  return courses.map((course) =>
    mapCourse({
      ...course,
      sections: course.sections.map((s) => ({
        ...s,
        lessons: s.lessons.map((l) => ({ ...l, blocks: [], files: [] })),
      })),
      assessment: null,
    }),
  );
});

/** Learner discovery only (Explore, Home's pathway shelf) — hides unpublished courses. Never use
 * this for an enrollment/progress/detail lookup (see getAllCourses' doc comment). */
export async function getPublishedCourses(): Promise<AdminCourse[]> {
  return (await getAllCourses()).filter((c) => c.published);
}

/** `withAnswers` is for the admin curriculum editor only. */
export async function getCourseBySlug(
  slug: string,
  { withAnswers = false } = {},
): Promise<AdminCourse | undefined> {
  const course = await prisma.course.findUnique({ where: { slug }, include: courseInclude });
  return course ? mapCourse(course, withAnswers) : undefined;
}

/** A course's assessment criteria, in display order — for Admin authoring (feature #4) and
 * per-criterion review (feature #7), neither built yet. Deliberately bypasses `courseInclude`
 * (CLAUDE.md performance conventions — don't add new call sites to it, fetch the narrowest shape
 * that works); nothing else needs this on every course fetch yet. */
export async function getAssessmentCriteria(courseSlug: string): Promise<AssessmentCriterion[]> {
  const criteria = await prisma.assessmentCriterion.findMany({
    where: { course: { slug: courseSlug } },
    orderBy: { order: 'asc' },
    select: {
      id: true,
      title: true,
      guidance: true,
      photoRequired: true,
      mandatoryForCertification: true,
    },
  });
  return criteria;
}

/** Criteria count per course slug — lets Admin's learner-detail view (feature #7) decide whether
 * a course's evidence goes through the per-criterion review screen or the old whole-submission
 * approve/reject path (courses with zero criteria, none exist today but the model allows it).
 * One query, grouped in memory — same "no per-entity query in a loop" convention as
 * getProgressByLearner. */
export async function getCriteriaCountsByCourseSlug(): Promise<Record<string, number>> {
  const rows = await prisma.assessmentCriterion.findMany({
    select: { course: { select: { slug: true } } },
  });
  const counts: Record<string, number> = {};
  for (const row of rows) {
    counts[row.course.slug] = (counts[row.course.slug] ?? 0) + 1;
  }
  return counts;
}
