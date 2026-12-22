import { notFound } from 'next/navigation';
import { EditorTopBar } from '@/components/admin/course-editor/EditorTopBar';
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
  searchParams: Promise<{ section?: string; lesson?: string; newLesson?: string }>;
}) {
  const [{ courseId }, { section, lesson, newLesson }] = await Promise.all([params, searchParams]);
  const [course, criteria, bankQuestions, sessions, cohortOptions] = await Promise.all([
    getCourseBySlug(courseId, { withAnswers: true }),
    getAssessmentCriteria(courseId),
    getAllBankQuestions(),
    getUpcomingCourseSessions(courseId),
    getCohortOptions(),
  ]);

  if (!course) notFound();

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-background">
      <div className="h-12 shrink-0 border-b">
        <EditorTopBar course={course} />
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4 lg:overflow-hidden lg:p-0">
        <CurriculumBuilderView
          course={course}
          criteria={criteria}
          bankQuestions={bankQuestions}
          sessions={sessions}
          cohortOptions={cohortOptions}
          initialSectionId={section}
          initialLessonId={lesson}
          newLesson={newLesson === '1'}
        />
      </div>
    </div>
  );
}
