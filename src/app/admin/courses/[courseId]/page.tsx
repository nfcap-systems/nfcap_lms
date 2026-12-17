import { notFound } from 'next/navigation';
import { CourseOverviewPanel } from '@/components/admin/CourseOverviewPanel';
import { getCourseBySlug } from '@/lib/data/courses';

export default async function AdminCourseOverviewPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  const { courseId } = await params;
  const course = await getCourseBySlug(courseId);
  if (!course) notFound();
  return <CourseOverviewPanel course={course} />;
}
