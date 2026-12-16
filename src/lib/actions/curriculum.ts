'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/prisma';
import {
  LessonType as PrismaLessonType,
  ContentBlockType as PrismaContentBlockType,
} from '@/generated/prisma/enums';
import { requireAdmin } from './guard';
import type { ContentBlockType, LessonType } from '@/lib/types';

async function revalidateCourse(courseSlug: string) {
  // Sections, lessons and blocks have no updatedAt; the editor's "Edited <date>" reads the course's.
  await prisma.course.updateMany({ where: { slug: courseSlug }, data: { updatedAt: new Date() } });
  revalidatePath(`/admin/courses/${courseSlug}`);
  revalidatePath(`/admin/courses/${courseSlug}/edit`);
  revalidatePath(`/learner/courses/${courseSlug}`);
}

async function courseSlugForLesson(lessonId: string): Promise<string> {
  const lesson = await prisma.lesson.findUniqueOrThrow({
    where: { id: lessonId },
    select: { section: { select: { course: { select: { slug: true } } } } },
  });
  return lesson.section.course.slug;
}

async function courseSlugForBlock(blockId: string): Promise<string> {
  const block = await prisma.contentBlock.findUniqueOrThrow({
    where: { id: blockId },
    select: { lesson: { select: { section: { select: { course: { select: { slug: true } } } } } } },
  });
  return block.lesson.section.course.slug;
}

const blockTypeToPrisma: Record<ContentBlockType, PrismaContentBlockType> = {
  text: PrismaContentBlockType.TEXT,
  'bullet-list': PrismaContentBlockType.BULLET_LIST,
  'numbered-list': PrismaContentBlockType.NUMBERED_LIST,
  'header-1': PrismaContentBlockType.HEADER_1,
  'header-2': PrismaContentBlockType.HEADER_2,
  'header-3': PrismaContentBlockType.HEADER_3,
  image: PrismaContentBlockType.IMAGE,
  video: PrismaContentBlockType.VIDEO,
};

export async function addSection(courseSlug: string, title: string): Promise<void> {
  await requireAdmin();
  const course = await prisma.course.findUniqueOrThrow({
    where: { slug: courseSlug },
    select: { id: true },
  });
  const maxOrder = await prisma.section.aggregate({
    where: { courseId: course.id },
    _max: { order: true },
  });
  await prisma.section.create({
    data: { courseId: course.id, title, order: (maxOrder._max.order ?? -1) + 1 },
  });
  await revalidateCourse(courseSlug);
}

export async function updateSection(
  courseSlug: string,
  sectionId: string,
  title: string,
): Promise<void> {
  await requireAdmin();
  await prisma.section.update({ where: { id: sectionId }, data: { title } });
  await revalidateCourse(courseSlug);
}

export async function deleteSection(courseSlug: string, sectionId: string): Promise<void> {
  await requireAdmin();
  await prisma.section.delete({ where: { id: sectionId } });
  await revalidateCourse(courseSlug);
}

export type NewBlockInput = {
  type: ContentBlockType;
  content: string;
  items?: string[];
  url?: string;
};

export type NewLessonInput = {
  title: string;
  type: LessonType;
  durationMinutes: number;
  handsOnMinutes: number;
  blocks: NewBlockInput[];
};

export async function addLesson(
  courseSlug: string,
  sectionId: string,
  lesson: NewLessonInput,
): Promise<void> {
  await requireAdmin();
  const maxOrder = await prisma.lesson.aggregate({
    where: { sectionId },
    _max: { order: true },
  });
  await prisma.lesson.create({
    data: {
      sectionId,
      title: lesson.title,
      type: PrismaLessonType[lesson.type.toUpperCase() as Uppercase<LessonType>],
      durationMinutes: lesson.durationMinutes,
      handsOnMinutes: lesson.handsOnMinutes,
      order: (maxOrder._max.order ?? -1) + 1,
      blocks: {
        create: lesson.blocks.map((block, index) => ({
          type: blockTypeToPrisma[block.type],
          content: block.content,
          items: block.items ?? [],
          url: block.url,
          order: index,
        })),
      },
    },
  });
  await revalidateCourse(courseSlug);
}

export type UpdateLessonInput = {
  title: string;
  type: LessonType;
  durationMinutes: number;
  handsOnMinutes: number;
};

export async function updateLesson(
  courseSlug: string,
  lessonId: string,
  lesson: UpdateLessonInput,
): Promise<void> {
  await requireAdmin();
  await prisma.lesson.update({
    where: { id: lessonId },
    data: {
      title: lesson.title,
      type: PrismaLessonType[lesson.type.toUpperCase() as Uppercase<LessonType>],
      durationMinutes: lesson.durationMinutes,
      handsOnMinutes: lesson.handsOnMinutes,
    },
  });
  await revalidateCourse(courseSlug);
}

export async function deleteLesson(courseSlug: string, lessonId: string): Promise<void> {
  await requireAdmin();
  await prisma.lesson.delete({ where: { id: lessonId } });
  await revalidateCourse(courseSlug);
}

export async function duplicateLesson(
  courseSlug: string,
  lessonId: string,
): Promise<{ id: string }> {
  await requireAdmin();
  const source = await prisma.lesson.findFirstOrThrow({
    where: { id: lessonId, section: { course: { slug: courseSlug } } },
    include: { blocks: true },
  });
  const [, copy] = await prisma.$transaction([
    prisma.lesson.updateMany({
      where: { sectionId: source.sectionId, order: { gt: source.order } },
      data: { order: { increment: 1 } },
    }),
    prisma.lesson.create({
      data: {
        sectionId: source.sectionId,
        title: `${source.title} (copy)`,
        type: source.type,
        durationMinutes: source.durationMinutes,
        handsOnMinutes: source.handsOnMinutes,
        order: source.order + 1,
        blocks: {
          create: source.blocks.map(({ type, content, items, url, order }) => ({
            type,
            content,
            items,
            url,
            order,
          })),
        },
      },
      select: { id: true },
    }),
  ]);
  await revalidateCourse(courseSlug);
  return { id: copy.id };
}

export async function addContentBlock(lessonId: string, block: NewBlockInput): Promise<void> {
  await requireAdmin();
  const [courseSlug, maxOrder] = await Promise.all([
    courseSlugForLesson(lessonId),
    prisma.contentBlock.aggregate({ where: { lessonId }, _max: { order: true } }),
  ]);
  await prisma.contentBlock.create({
    data: {
      lessonId,
      type: blockTypeToPrisma[block.type],
      content: block.content,
      items: block.items ?? [],
      url: block.url,
      order: (maxOrder._max.order ?? -1) + 1,
    },
  });
  await revalidateCourse(courseSlug);
}

export type UpdateBlockInput = {
  type: ContentBlockType;
  content: string;
  items?: string[];
  url?: string;
};

export async function updateContentBlock(blockId: string, block: UpdateBlockInput): Promise<void> {
  await requireAdmin();
  const courseSlug = await courseSlugForBlock(blockId);
  await prisma.contentBlock.update({
    where: { id: blockId },
    data: {
      type: blockTypeToPrisma[block.type],
      content: block.content,
      items: block.items ?? [],
      url: block.url,
    },
  });
  await revalidateCourse(courseSlug);
}

export async function deleteContentBlock(blockId: string): Promise<void> {
  await requireAdmin();
  const courseSlug = await courseSlugForBlock(blockId);
  await prisma.contentBlock.delete({ where: { id: blockId } });
  await revalidateCourse(courseSlug);
}

export async function moveContentBlock(
  lessonId: string,
  blockId: string,
  direction: 'up' | 'down',
): Promise<void> {
  await requireAdmin();
  const blocks = await prisma.contentBlock.findMany({
    where: { lessonId },
    orderBy: { order: 'asc' },
  });
  const index = blocks.findIndex((b) => b.id === blockId);
  if (index === -1) throw new Error(`Block "${blockId}" not found on lesson "${lessonId}".`);

  const neighborIndex = direction === 'up' ? index - 1 : index + 1;
  if (neighborIndex < 0 || neighborIndex >= blocks.length) return;

  const current = blocks[index];
  const neighbor = blocks[neighborIndex];
  await prisma.$transaction([
    prisma.contentBlock.update({ where: { id: current.id }, data: { order: neighbor.order } }),
    prisma.contentBlock.update({ where: { id: neighbor.id }, data: { order: current.order } }),
  ]);
  await revalidateCourse(await courseSlugForLesson(lessonId));
}

// Quiz questions are shared bank items (docs/build/LAYER1_DATA_MODEL_DESIGN.md's Quiz Bank
// cross-course sharing decision, 2026-11-24) — AssessmentQuestion is the join recording which
// questions are attached to which course's Assessment, and in what order for that course. The
// three functions below keep their original (courseSlug, ...) signatures so CurriculumBuilderView
// needed no changes, but their behavior now accounts for sharing: deleting detaches rather than
// destroying a question still used elsewhere, and editing revalidates every course that uses it,
// not just the one the call came from.

async function attachedCourseSlugs(questionId: string): Promise<string[]> {
  const links = await prisma.assessmentQuestion.findMany({
    where: { questionId },
    select: { assessment: { select: { course: { select: { slug: true } } } } },
  });
  return links.map((l) => l.assessment.course.slug);
}

export type NewQuestionInput = {
  prompt: string;
  options: string[];
  correctIndex: number;
};

/** Creates a brand-new bank question and attaches it to this course — today's "add" behavior,
 * just via the join now. Use attachExistingQuestion to reuse a question that already exists. */
export async function addQuestion(courseSlug: string, question: NewQuestionInput): Promise<void> {
  await requireAdmin();
  const course = await prisma.course.findUniqueOrThrow({
    where: { slug: courseSlug },
    select: { assessment: { select: { id: true } } },
  });
  if (!course.assessment)
    throw new Error(`Course "${courseSlug}" has no assessment to add a question to.`);
  const assessmentId = course.assessment.id;

  const maxOrder = await prisma.assessmentQuestion.aggregate({
    where: { assessmentId },
    _max: { order: true },
  });
  await prisma.$transaction(async (tx) => {
    const created = await tx.quizQuestion.create({
      data: {
        prompt: question.prompt,
        options: question.options,
        correctIndex: question.correctIndex,
      },
    });
    await tx.assessmentQuestion.create({
      data: { assessmentId, questionId: created.id, order: (maxOrder._max.order ?? -1) + 1 },
    });
  });
  await revalidateCourse(courseSlug);
}

/** Attaches a question that already exists in the bank to another course — the actual "reuse
 * across courses" action. Idempotent: attaching twice is a no-op, not a duplicate-key error. */
export async function attachExistingQuestion(
  courseSlug: string,
  questionId: string,
): Promise<void> {
  await requireAdmin();
  const course = await prisma.course.findUniqueOrThrow({
    where: { slug: courseSlug },
    select: { assessment: { select: { id: true } } },
  });
  if (!course.assessment)
    throw new Error(`Course "${courseSlug}" has no assessment to attach a question to.`);
  const assessmentId = course.assessment.id;

  const maxOrder = await prisma.assessmentQuestion.aggregate({
    where: { assessmentId },
    _max: { order: true },
  });
  await prisma.assessmentQuestion.upsert({
    where: { assessmentId_questionId: { assessmentId, questionId } },
    update: {},
    create: { assessmentId, questionId, order: (maxOrder._max.order ?? -1) + 1 },
  });
  await revalidateCourse(courseSlug);
}

export type AssessmentSettingsInput = {
  passThreshold: number;
  maxAttempts: number | null;
  questionsPerAttempt: number | null;
  randomizeOrder: boolean;
};

/** Quiz Engine Depth (Phase 6 #8) — the four `Assessment` fields `createCourse` never sets past
 * its `passThreshold: 0.75` default. Admin-editable here so a course's quiz can actually draw a
 * random subset / randomize order / cap attempts instead of being stuck at the schema defaults
 * forever. */
export async function updateAssessmentSettings(
  courseSlug: string,
  settings: AssessmentSettingsInput,
): Promise<void> {
  await requireAdmin();
  const course = await prisma.course.findUniqueOrThrow({
    where: { slug: courseSlug },
    select: { assessment: { select: { id: true } } },
  });
  if (!course.assessment) throw new Error(`Course "${courseSlug}" has no assessment to configure.`);
  await prisma.assessment.update({
    where: { id: course.assessment.id },
    data: settings,
  });
  await revalidateCourse(courseSlug);
}

export type UpdateQuestionInput = {
  prompt: string;
  options: string[];
  correctIndex: number;
};

/** Edits the shared question itself — no course context needed (a draft with zero attachments is
 * editable too), every course using it gets revalidated regardless of which screen the edit came
 * from. */
export async function updateQuestion(
  questionId: string,
  question: UpdateQuestionInput,
): Promise<void> {
  await requireAdmin();
  await prisma.quizQuestion.update({
    where: { id: questionId },
    data: {
      prompt: question.prompt,
      options: question.options,
      correctIndex: question.correctIndex,
    },
  });
  for (const slug of await attachedCourseSlugs(questionId)) await revalidateCourse(slug);
}

/** Creates a question in the bank attached to nothing — a draft, visible in Quiz Bank's Drafts
 * view, attachable to any course later via attachExistingQuestion. */
export async function createDraftQuestion(question: NewQuestionInput): Promise<void> {
  await requireAdmin();
  await prisma.quizQuestion.create({
    data: {
      prompt: question.prompt,
      options: question.options,
      correctIndex: question.correctIndex,
    },
  });
  revalidatePath('/admin/quiz-bank');
}

/** Detaches a question from this one course only. The question always survives as an unattached
 * bank item afterward — Quiz Bank's unified list shows unattached questions as a normal, visible
 * state ("Unattached" filter), not an orphan to silently clean up. Use deleteQuestionEverywhere to
 * actually destroy a question. */
export async function deleteQuestion(courseSlug: string, questionId: string): Promise<void> {
  await requireAdmin();
  const course = await prisma.course.findUniqueOrThrow({
    where: { slug: courseSlug },
    select: { assessment: { select: { id: true } } },
  });
  if (!course.assessment) return;

  await prisma.assessmentQuestion.deleteMany({
    where: { assessmentId: course.assessment.id, questionId },
  });
  await revalidateCourse(courseSlug);
}

/** Deletes a question from the bank entirely, regardless of how many courses use it — Quiz Bank's
 * explicit "Delete everywhere", distinct from the per-course detach above. Cascades every
 * AssessmentQuestion row via the schema's onDelete: Cascade. */
export async function deleteQuestionEverywhere(questionId: string): Promise<void> {
  await requireAdmin();
  const slugs = await attachedCourseSlugs(questionId);
  await prisma.quizQuestion.delete({ where: { id: questionId } });
  for (const slug of slugs) await revalidateCourse(slug);
}

export type NewCriterionInput = {
  title: string;
  guidance: string;
  photoRequired: boolean;
  mandatoryForCertification: boolean;
};

export async function addCriterion(
  courseSlug: string,
  criterion: NewCriterionInput,
): Promise<void> {
  await requireAdmin();
  const course = await prisma.course.findUniqueOrThrow({
    where: { slug: courseSlug },
    select: { id: true },
  });
  const maxOrder = await prisma.assessmentCriterion.aggregate({
    where: { courseId: course.id },
    _max: { order: true },
  });
  await prisma.assessmentCriterion.create({
    data: {
      courseId: course.id,
      title: criterion.title,
      guidance: criterion.guidance,
      photoRequired: criterion.photoRequired,
      mandatoryForCertification: criterion.mandatoryForCertification,
      order: (maxOrder._max.order ?? -1) + 1,
    },
  });
  await revalidateCourse(courseSlug);
}

export type UpdateCriterionInput = {
  title: string;
  guidance: string;
  photoRequired: boolean;
  mandatoryForCertification: boolean;
};

export async function updateCriterion(
  courseSlug: string,
  criterionId: string,
  criterion: UpdateCriterionInput,
): Promise<void> {
  await requireAdmin();
  await prisma.assessmentCriterion.update({
    where: { id: criterionId },
    data: {
      title: criterion.title,
      guidance: criterion.guidance,
      photoRequired: criterion.photoRequired,
      mandatoryForCertification: criterion.mandatoryForCertification,
    },
  });
  await revalidateCourse(courseSlug);
}

export async function deleteCriterion(courseSlug: string, criterionId: string): Promise<void> {
  await requireAdmin();
  await prisma.assessmentCriterion.delete({ where: { id: criterionId } });
  await revalidateCourse(courseSlug);
}

export async function moveCriterion(
  courseSlug: string,
  criterionId: string,
  direction: 'up' | 'down',
): Promise<void> {
  await requireAdmin();
  const course = await prisma.course.findUniqueOrThrow({
    where: { slug: courseSlug },
    select: { id: true },
  });
  const criteria = await prisma.assessmentCriterion.findMany({
    where: { courseId: course.id },
    orderBy: { order: 'asc' },
  });
  const index = criteria.findIndex((c) => c.id === criterionId);
  if (index === -1)
    throw new Error(`Criterion "${criterionId}" not found on course "${courseSlug}".`);

  const neighborIndex = direction === 'up' ? index - 1 : index + 1;
  if (neighborIndex < 0 || neighborIndex >= criteria.length) return;

  const current = criteria[index];
  const neighbor = criteria[neighborIndex];
  await prisma.$transaction([
    prisma.assessmentCriterion.update({
      where: { id: current.id },
      data: { order: neighbor.order },
    }),
    prisma.assessmentCriterion.update({
      where: { id: neighbor.id },
      data: { order: current.order },
    }),
  ]);
  await revalidateCourse(courseSlug);
}
