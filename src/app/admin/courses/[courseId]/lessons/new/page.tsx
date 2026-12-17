import { redirect } from 'next/navigation';

/** Old URL, kept so bookmarks keep working: lessons are created inside the editor now. */
export default async function NewLessonPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<{ section?: string }>;
}) {
  const [{ courseId }, { section }] = await Promise.all([params, searchParams]);
  const query = section ? `?section=${encodeURIComponent(section)}&newLesson=1` : '';
  redirect(`/admin/courses/${courseId}/edit${query}`);
}
