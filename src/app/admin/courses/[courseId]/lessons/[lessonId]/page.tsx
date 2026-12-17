import { notFound } from 'next/navigation';
import { LessonEditorPage } from '@/components/admin/CurriculumBuilderView';
import { getCourseBySlug } from '@/lib/data/courses';

export default async function EditLessonPage({
  params,
}: {
  params: Promise<{ courseId: string; lessonId: string }>;
}) {
  const { courseId, lessonId } = await params;
  const course = await getCourseBySlug(courseId);
  const section = course?.sections.find((s) => s.lessons.some((l) => l.id === lessonId));
  const lesson = section?.lessons.find((l) => l.id === lessonId);
  if (!course || !section || !lesson) notFound();

  return (
    <LessonEditorPage
      key={lesson.id}
      state={{ mode: 'edit', sectionId: section.id, lesson }}
      courseSlug={course.id}
    />
  );
}
