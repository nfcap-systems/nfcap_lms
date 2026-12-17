'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { CourseAccess as PrismaCourseAccess } from '@/generated/prisma/enums';
import { requireAdmin } from './guard';
import type { CourseAccess } from '@/lib/types';

function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'course'
  );
}

function revalidateCourseLists() {
  revalidatePath('/admin/courses');
  revalidatePath('/learner/explore');
  revalidatePath('/learner/my-learning');
  revalidatePath('/learner');
}

export type NewCourseInput = {
  title: string;
  description: string;
  /** Optional for now — the Add course dialog doesn't ask for it. */
  category?: string;
  /** Omit to use the default pathway; the New course dialog only asks when more than one exists. */
  pathwayId?: string;
  access: CourseAccess;
};

export type PathwayOption = { id: string; name: string; isDefault: boolean };

export async function getPathwayOptions(): Promise<PathwayOption[]> {
  await requireAdmin();
  return prisma.pathway.findMany({
    select: { id: true, name: true, isDefault: true },
    orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
  });
}

/** Appends a wholly new course to the end of the pathway (Curriculum Builder scope note,
 * docs/product/PRODUCT_CONTEXT.md Section 8 — one per-course authoring tool, no course reordering). */
export async function createCourse(input: NewCourseInput): Promise<{ slug: string }> {
  await requireAdmin();

  const baseSlug = slugify(input.title);
  let slug = baseSlug;
  let n = 2;
  while (await prisma.course.findUnique({ where: { slug }, select: { id: true } })) {
    slug = `${baseSlug}-${n++}`;
  }

  const pathway = input.pathwayId
    ? await prisma.pathway.findUnique({ where: { id: input.pathwayId }, select: { id: true } })
    : await prisma.pathway.findFirst({ where: { isDefault: true }, select: { id: true } });
  if (!pathway) throw new Error('That pathway no longer exists.');

  const maxOrder = await prisma.course.aggregate({ _max: { pathwayOrder: true } });
  const pathwayOrder = (maxOrder._max.pathwayOrder ?? 0) + 1;

  const course = await prisma.course.create({
    data: {
      slug,
      title: input.title,
      description: input.description,
      category: input.category?.trim() || 'General',
      pathwayId: pathway.id,
      access:
        input.access === 'restricted' ? PrismaCourseAccess.RESTRICTED : PrismaCourseAccess.OPEN,
      pathwayOrder,
      evidencePrompt: `Submit evidence of your applied work for ${input.title}.`,
      assessment: { create: { passThreshold: 0.75 } },
    },
  });

  revalidateCourseLists();
  return { slug: course.slug };
}

/** Unpublishing hides a course from learner discovery only — it must never revoke access for
 * learners already enrolled (see src/lib/data/courses.ts getAllCourses vs getPublishedCourses). */
export async function setCoursePublished(slug: string, published: boolean): Promise<void> {
  await requireAdmin();
  await prisma.course.update({ where: { slug }, data: { isPublished: published } });
  revalidateCourseLists();
}

/** Open ↔ Restricted for a single course (Pathway tab). Restricted = locked to a learner until
 * the previous course in `pathwayOrder` is completed (see PathwayCourseCard.tsx's lock logic). */
export async function setCourseAccess(slug: string, access: CourseAccess): Promise<void> {
  await requireAdmin();
  await prisma.course.update({
    where: { slug },
    data: {
      access: access === 'restricted' ? PrismaCourseAccess.RESTRICTED : PrismaCourseAccess.OPEN,
    },
  });
  revalidateCourseLists();
}

/** Persists a full reorder of the pathway (Pathway tab drag-and-drop). `orderedSlugs` is every
 * course slug in its new top-to-bottom order; positions are assigned 1..n in a single transaction
 * so `pathwayOrder` never has gaps or duplicates. */
export async function reorderPathway(orderedSlugs: string[]): Promise<void> {
  await requireAdmin();
  await prisma.$transaction(
    orderedSlugs.map((slug, index) =>
      prisma.course.update({ where: { slug }, data: { pathwayOrder: index + 1 } }),
    ),
  );
  revalidateCourseLists();
}
