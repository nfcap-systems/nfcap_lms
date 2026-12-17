import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { PageLoading } from '@/components/ui';
import { prisma } from '@/lib/prisma';
import { getAuthUser, getRole } from '@/lib/supabase/server';

/** One gate for the course page, lesson player, quiz, evidence and attempts: a draft course is
 * admin-only. Writes are refused separately in getOrCreateEnrollment. */
async function DraftGate({
  params,
  children,
}: {
  params: Promise<{ courseId: string }>;
  children: React.ReactNode;
}) {
  const { courseId } = await params;
  const [course, user] = await Promise.all([
    prisma.course.findUnique({ where: { slug: courseId }, select: { isPublished: true } }),
    getAuthUser(),
  ]);
  if (course && !course.isPublished && getRole(user) !== 'ADMIN') notFound();
  return children;
}

export default function CourseLayout({
  params,
  children,
}: {
  params: Promise<{ courseId: string }>;
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<PageLoading />}>
      <DraftGate params={params}>{children}</DraftGate>
    </Suspense>
  );
}
