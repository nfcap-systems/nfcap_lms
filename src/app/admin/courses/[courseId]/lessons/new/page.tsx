import { notFound } from 'next/navigation';
import { LessonEditorPage } from '@/components/admin/CurriculumBuilderView';
import { getCourseBySlug } from '@/lib/data/courses';

export default async function NewLessonPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<{ section?: string }>;
}) {
  const [{ courseId }, { section }] = await Promise.all([params, searchParams]);
  const course = await getCourseBySlug(courseId);
  const target = course?.sections.find((s) => s.id === section);
  if (!course || !target) notFound();

  return (
    <LessonEditorPage
      key={target.id}
      state={{ mode: 'add', sectionId: target.id, sectionTitle: target.title }}
      courseSlug={course.id}
    />
  );
}
