import { redirect } from 'next/navigation';

/** Old URL, kept so bookmarks keep working: lessons are edited inside the editor now. */
export default async function EditLessonPage({
  params,
}: {
  params: Promise<{ courseId: string; lessonId: string }>;
}) {
  const { courseId, lessonId } = await params;
  redirect(`/admin/courses/${courseId}/edit?lesson=${encodeURIComponent(lessonId)}`);
}
