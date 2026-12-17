import Link from 'next/link';
import { ArrowLeft, BookOpen, Eye } from 'lucide-react';
import { PublishButton } from '@/components/admin/PublishButton';
import { Badge } from '@/components/ui';
import type { AdminCourse } from '@/lib/data/courses';

/** docs/superpowers/specs/2026-12-16-course-editor-design.md, goal 2. */
export function EditorTopBar({ course }: { course: AdminCourse }) {
  return (
    <header className="flex h-full items-center gap-x-3 pr-4">
      <div className="flex h-full w-72 shrink-0 items-center gap-2 border-r bg-sidebar px-3">
        <Link
          href={`/admin/courses/${course.id}`}
          aria-label="Back to course overview"
          className="grid size-11 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground lg:size-8"
        >
          <ArrowLeft className="size-4" />
        </Link>
        <span className="grid size-7 place-items-center rounded-lg bg-primary text-primary-foreground">
          <BookOpen className="size-4" />
        </span>
        <span className="font-semibold">Lesson Builder</span>
      </div>
      <span className="text-xs text-muted-foreground">
        Edited{' '}
        {course.updatedAt.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          timeZone: 'UTC',
        })}
      </span>
      <span id="editor-save-state" aria-live="polite" className="text-xs text-muted-foreground" />
      <div className="flex min-w-0 flex-1 basis-48 items-center justify-center gap-2">
        <h1 className="truncate text-sm font-semibold" title={course.title}>
          {course.title}
        </h1>
        <Badge tone={course.published ? 'success' : 'neutral'}>
          {course.published ? 'Published' : 'Draft'}
        </Badge>
      </div>
      <Link
        href={`/learner/courses/${course.id}?preview=1`}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-secondary btn-sm lg:!py-1"
      >
        <Eye className="size-4" />
        Preview
      </Link>
      <PublishButton course={course} className="lg:h-7 lg:!py-0" />
    </header>
  );
}
