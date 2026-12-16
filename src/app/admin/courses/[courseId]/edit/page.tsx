import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/admin-ui/breadcrumb';
import { Icon } from '@/components/icons';
import { Badge } from '@/components/ui';
import { PublishButton } from '@/components/admin/PublishButton';
import { CurriculumBuilderView } from '@/components/admin/CurriculumBuilderView';
import { getAssessmentCriteria, getCourseBySlug } from '@/lib/data/courses';
import { getAllBankQuestions } from '@/lib/data/quiz-bank';
import { getUpcomingCourseSessions } from '@/lib/data/calendar';
import { getCohortOptions } from '@/lib/data/cohorts';

export default async function CurriculumBuilderPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<{ section?: string }>;
}) {
  const [{ courseId }, { section }] = await Promise.all([params, searchParams]);
  const [course, criteria, bankQuestions, sessions, cohortOptions] = await Promise.all([
    getCourseBySlug(courseId),
    getAssessmentCriteria(courseId),
    getAllBankQuestions(),
    getUpcomingCourseSessions(courseId),
    getCohortOptions(),
  ]);

  if (!course) notFound();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-col gap-3">
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link href="/admin/courses">Courses</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem className="min-w-0">
                <BreadcrumbLink asChild>
                  <Link
                    href={`/admin/courses/${course.id}`}
                    className="max-w-[40ch] truncate"
                    title={course.title}
                  >
                    {course.title}
                  </Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>Edit</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">{course.category}</Badge>
            {course.access === 'restricted' && (
              <Badge tone="neutral">
                <Icon name="lock" className="size-3" />
                Restricted
              </Badge>
            )}
            <Badge tone={course.published ? 'success' : 'neutral'}>
              {course.published ? 'Published' : 'Draft'}
            </Badge>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link
            href={`/learner/courses/${course.id}?preview=1`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary btn-sm"
          >
            <Icon name="arrow-right" className="size-4" />
            Preview as Learner
          </Link>
          <PublishButton course={course} />
        </div>
      </div>
      <CurriculumBuilderView
        course={course}
        criteria={criteria}
        bankQuestions={bankQuestions}
        sessions={sessions}
        cohortOptions={cohortOptions}
        initialSectionId={section}
      />
    </div>
  );
}
