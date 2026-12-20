import Link from 'next/link';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/admin-ui/breadcrumb';
import { PublishButton } from '@/components/admin/PublishButton';
import { Icon, type IconName } from '@/components/icons';
import { Badge } from '@/components/ui';
import type { AdminCourse } from '@/lib/data/courses';
import { thumbnailBackground } from '@/lib/course-thumbnails';
import { courseLessonCount } from '@/lib/types';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function Detail({ icon, children }: { icon: IconName; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 text-sm">
      <Icon name={icon} className="size-4 shrink-0 text-muted-foreground" />
      {children}
    </li>
  );
}

/** Read-only home of a course; editing lives at ./edit.
 * docs/superpowers/specs/2026-12-16-course-editor-design.md */
export function CourseOverviewPanel({
  course,
  tab = 'details',
  discussion,
}: {
  course: AdminCourse;
  tab?: 'details' | 'discussion';
  /** Rendered in place of the details when tab is discussion. */
  discussion?: React.ReactNode;
}) {
  const lessons = courseLessonCount(course);
  const minutes = course.sections
    .flatMap((s) => s.lessons)
    .reduce((sum, l) => sum + l.durationMinutes + l.handsOnMinutes, 0);
  const duration =
    minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
  const thumbnail = thumbnailBackground(course.thumbnail);
  const editHref = `/admin/courses/${course.id}/edit`;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      <div className="flex min-w-0 flex-col gap-6">
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <Link href="/admin/courses">Courses</Link>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem className="min-w-0">
              <BreadcrumbPage className="max-w-[40ch] truncate" title={course.title}>
                {course.title}
              </BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        {thumbnail && <div className="h-40 rounded-xl border" style={{ background: thumbnail }} />}

        <div className="flex flex-col items-start gap-3 border-b pb-6">
          <Badge tone={course.published ? 'success' : 'neutral'}>
            {course.published ? 'Published' : 'Draft'}
          </Badge>
          <h1 className="text-2xl font-semibold break-words">{course.title}</h1>
          <div className="flex flex-wrap gap-2">
            <Badge tone="neutral">{course.category}</Badge>
            <Badge tone="neutral">{course.access === 'restricted' ? 'Restricted' : 'Open'}</Badge>
          </div>
        </div>

        {course.description.length > 280 ? (
          <details className="group text-sm leading-relaxed">
            <summary className="cursor-pointer list-none">
              <span className="line-clamp-3 whitespace-pre-line group-open:line-clamp-none">
                {course.description}
              </span>
              <span className="mt-1 inline-block font-medium text-primary group-open:hidden">
                Read more
              </span>
              <span className="mt-1 hidden font-medium text-primary group-open:inline-block">
                Show less
              </span>
            </summary>
          </details>
        ) : (
          <p className="text-sm leading-relaxed whitespace-pre-line">
            {course.description || (
              <span className="text-muted-foreground">No description yet.</span>
            )}
          </p>
        )}

        <nav className="flex gap-6 border-b text-sm font-medium" aria-label="Course sections">
          {(
            [
              ['details', 'Details Content', `/admin/courses/${course.id}`],
              ['discussion', 'Discussion', `/admin/courses/${course.id}?tab=discussion`],
            ] as const
          ).map(([id, label, href]) => (
            <Link
              key={id}
              href={href}
              aria-current={tab === id ? 'page' : undefined}
              className={`-mb-px border-b-2 pb-2 ${tab === id ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
            >
              {label}
            </Link>
          ))}
        </nav>

        {tab === 'discussion' ? (
          discussion
        ) : (
          <>
            <section className="flex flex-col gap-4">
              <h2 className="sr-only">Details Content</h2>
              <ul className="grid gap-3 sm:grid-cols-2">
                <Detail icon="layers">
                  {plural(course.sections.length, 'section')} &amp; {plural(lessons, 'lesson')}
                </Detail>
                <Detail icon="award">Certificate of Completion</Detail>
                <Detail icon="clock">{duration} estimated</Detail>
              </ul>
            </section>

            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-semibold">Page content</h2>
                  <p className="text-xs text-muted-foreground">
                    {plural(course.sections.length, 'section')}, {plural(lessons, 'lesson')}
                  </p>
                </div>
                <Link href={editHref} className="btn-secondary btn-sm">
                  <Icon name="plus" className="size-4" />
                  Add section
                </Link>
              </div>
              {course.sections.length === 0 && (
                <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                  No sections yet.
                </p>
              )}
              {course.sections.map((section) => (
                <details key={section.id} className="group rounded-lg border">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-4 py-2 text-sm">
                    <Icon
                      name="chevron-right"
                      className="size-4 shrink-0 transition-transform group-open:rotate-90"
                    />
                    <span className="min-w-0 flex-1 font-medium break-words">{section.title}</span>
                    <span className="text-xs text-muted-foreground">
                      {plural(section.lessons.length, 'lesson')}
                    </span>
                  </summary>
                  <ol className="border-t px-4 py-2">
                    {section.lessons.length === 0 && (
                      <li className="py-2 text-sm text-muted-foreground">No lessons yet.</li>
                    )}
                    {section.lessons.map((lesson, i) => (
                      <li key={lesson.id} className="flex gap-3 py-2 text-sm">
                        <span className="w-6 shrink-0 text-muted-foreground">{i + 1}.</span>
                        <span className="min-w-0 flex-1 break-words">{lesson.title}</span>
                        <span className="text-xs text-muted-foreground">
                          {lesson.durationMinutes + lesson.handsOnMinutes} min
                        </span>
                      </li>
                    ))}
                  </ol>
                </details>
              ))}
            </section>
          </>
        )}
      </div>

      <aside className="order-first flex flex-col gap-3 rounded-xl border p-4 lg:sticky lg:top-6 lg:order-none">
        <Link href={editHref} className="btn-primary btn-sm justify-center">
          <Icon name="edit" className="size-4" />
          Edit
        </Link>
        <Link
          href={`/learner/courses/${course.id}?preview=1`}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-secondary btn-sm justify-center"
        >
          Preview
        </Link>
        <PublishButton course={course} />
        <p className="text-center text-xs text-muted-foreground">
          {course.published ? 'Learners can see this course.' : 'Only admins can see this course.'}
        </p>
      </aside>
    </div>
  );
}
