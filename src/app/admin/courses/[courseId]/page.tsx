import { notFound } from 'next/navigation';
import { CourseDiscussion } from '@/components/admin/CourseDiscussion';
import { CourseOverviewPanel } from '@/components/admin/CourseOverviewPanel';
import { listCourseThreads } from '@/lib/actions/discussion';
import { getCourseBySlug } from '@/lib/data/courses';

export default async function AdminCourseOverviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<{ tab?: string; view?: string; unanswered?: string }>;
}) {
  const { courseId } = await params;
  const { tab, view, unanswered } = await searchParams;
  const course = await getCourseBySlug(courseId);
  if (!course) notFound();
  if (tab !== 'discussion') return <CourseOverviewPanel course={course} />;

  const res = await listCourseThreads(courseId);
  return (
    <CourseOverviewPanel
      course={course}
      tab="discussion"
      discussion={
        res.ok ? (
          <CourseDiscussion
            courseId={courseId}
            threads={res.threads}
            view={view === 'lesson' ? 'lesson' : 'recent'}
            unanswered={unanswered === '1'}
          />
        ) : (
          <p className="text-sm text-red-700">{res.error}</p>
        )
      }
    />
  );
}
