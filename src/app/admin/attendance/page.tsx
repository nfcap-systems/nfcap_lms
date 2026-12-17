import { requireAdmin } from '@/lib/actions/guard';
import { getAttendanceRoster } from '@/lib/data/attendance';
import { getCohortOptions } from '@/lib/data/cohorts';
import { getAllCourses } from '@/lib/data/courses';
import { AttendanceView } from './AttendanceView';

export default async function AdminAttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ cohort?: string; course?: string; lesson?: string }>;
}) {
  await requireAdmin();
  const { cohort, course, lesson } = await searchParams;
  const [cohorts, courses] = await Promise.all([getCohortOptions(), getAllCourses()]);
  const roster = cohort && course ? await getAttendanceRoster(cohort, course) : null;

  return (
    <AttendanceView
      cohorts={cohorts}
      courses={courses.map((c) => ({ id: c.id, title: c.title }))}
      cohortId={cohort}
      courseId={course}
      lessonId={lesson}
      roster={roster}
    />
  );
}
