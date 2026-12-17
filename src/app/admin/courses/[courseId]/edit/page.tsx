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
    getCourseBySlug(courseId),
    getAssessmentCriteria(courseId),
    getAllBankQuestions(),
    getUpcomingCourseSessions(courseId),
    getCohortOptions(),
  ]);

  if (!course) notFound();

  return (
    <div className="-mt-6 flex flex-col gap-2">
      <EditorTopBar course={course} />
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
  );
}
