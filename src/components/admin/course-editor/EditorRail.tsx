'use client';

import { useState } from 'react';
import {
  Calendar,
  ChevronRight,
  ClipboardCheck,
  Copy,
  FileText,
  Folder,
  List,
  MoreVertical,
  Pencil,
  Plus,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/admin-ui/dropdown-menu';
import { cn } from '@/lib/cn';
import { thumbnailBackground } from '@/lib/course-thumbnails';
import type { Course, Lesson, Section } from '@/lib/types';

export type RailSelection =
  | { type: 'general' }
  | { type: 'section'; sectionId: string }
  | { type: 'lesson'; lessonId: string }
  | { type: 'assessment' }
  | { type: 'criteria' }
  | { type: 'sessions' };

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

const iconButton =
  'grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground lg:size-7';

/** Outline icon: the item's own thumbnail when it has one, else the default icon. */
function Thumb({ value, icon: Fallback }: { value: string | null | undefined; icon: LucideIcon }) {
  const background = thumbnailBackground(value);
  return background ? (
    <span className="size-5 shrink-0 rounded" style={{ background }} aria-hidden />
  ) : (
    <Fallback className="size-4 shrink-0" />
  );
}

function PanelRow({
  active,
  onClick,
  icon: RowIcon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: LucideIcon;
  label: string;
}) {
  return (
    <div className="border-b py-2 first:pt-0 last:border-b-0">
      <button
        type="button"
        onClick={onClick}
        aria-current={active || undefined}
        className={cn(
          'flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left text-sm font-medium lg:min-h-9',
          active ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted',
        )}
      >
        <RowIcon className="size-4 shrink-0" />
        {label}
        <ChevronRight className="ml-auto size-4 shrink-0 opacity-60" />
      </button>
    </div>
  );
}

/** docs/superpowers/specs/2026-12-16-course-editor-design.md, goal 2 (left rail). */
export function EditorRail({
  course,
  selection,
  onSelect,
  onAddSection,
  onEditSection,
  onDeleteSection,
  onOpenLesson,
  onAddLesson,
  onDuplicateLesson,
  onDeleteLesson,
}: {
  course: Course;
  selection: RailSelection;
  onSelect: (selection: RailSelection) => void;
  onAddSection: () => void;
  onEditSection: (sectionId: string) => void;
  onDeleteSection: (section: Section) => void;
  onOpenLesson: (lessonId: string) => void;
  onAddLesson: (sectionId: string) => void;
  onDuplicateLesson: (lesson: Lesson) => void;
  onDeleteLesson: (lesson: Lesson) => void;
}) {
  // Closed by default, except the section holding the lesson you opened the editor on.
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        course.sections
          .filter((s) =>
            selection.type === 'section'
              ? s.id === selection.sectionId
              : selection.type === 'lesson' && s.lessons.some((l) => l.id === selection.lessonId),
          )
          .map((s) => s.id),
      ),
  );
  function toggle(sectionId: string) {
    const next = new Set(open);
    if (!next.delete(sectionId)) next.add(sectionId);
    setOpen(next);
  }

  return (
    <nav aria-label="Course contents" className="flex flex-col">
      <PanelRow
        active={selection.type === 'general'}
        onClick={() => onSelect({ type: 'general' })}
        icon={FileText}
        label="General Information"
      />

      <div className="border-b py-3">
        <div className="flex items-center justify-between pb-2 pl-2">
          <div>
            <h2 className="text-base font-semibold">Course outline</h2>
            <p className="text-xs text-muted-foreground">
              {plural(course.sections.length, 'section')} ·{' '}
              {plural(
                course.sections.reduce((n, sec) => n + sec.lessons.length, 0),
                'lesson',
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onAddSection}
            className={cn(iconButton, 'bg-primary/10 text-primary hover:bg-primary/20')}
            aria-label="Add section"
          >
            <Plus className="size-4" />
          </button>
        </div>
        {course.sections.length === 0 && (
          <p className="px-2 py-1 text-xs text-muted-foreground">No sections yet.</p>
        )}
        <div className="flex flex-col gap-3">
          {course.sections.map((section) => (
            <div key={section.id}>
              <div
                className={cn(
                  'group flex items-center gap-0.5 rounded-md',
                  selection.type === 'section' && selection.sectionId === section.id
                    ? 'bg-primary/10 text-primary'
                    : 'hover:bg-muted',
                )}
              >
                <button
                  type="button"
                  onClick={() => toggle(section.id)}
                  className={iconButton}
                  aria-expanded={open.has(section.id)}
                  aria-label={`${open.has(section.id) ? 'Collapse' : 'Expand'} ${section.title}`}
                >
                  <ChevronRight
                    className={cn(
                      'size-4 transition-transform',
                      open.has(section.id) && 'rotate-90',
                    )}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => toggle(section.id)}
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-2 pr-2 text-left text-sm font-semibold lg:min-h-9"
                  title={section.title}
                >
                  <Folder className="size-4 shrink-0" />
                  <span className="truncate">{section.title}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onEditSection(section.id)}
                  className={cn(
                    iconButton,
                    'lg:opacity-0 lg:group-has-[:focus-visible]:opacity-100 lg:group-hover:opacity-100',
                    open.has(section.id) && 'lg:opacity-100',
                  )}
                  aria-label={`Rename ${section.title}`}
                >
                  <Pencil className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteSection(section)}
                  className={cn(
                    iconButton,
                    'text-destructive lg:opacity-0 lg:group-has-[:focus-visible]:opacity-100 lg:group-hover:opacity-100',
                    open.has(section.id) && 'lg:opacity-100',
                  )}
                  aria-label={`Delete ${section.title}`}
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>

              <ol
                hidden={!open.has(section.id)}
                className="mt-1 ml-5 flex flex-col gap-0.5 border-l pl-2 [&[hidden]]:hidden"
              >
                {section.lessons.map((lesson) => {
                  const active = selection.type === 'lesson' && selection.lessonId === lesson.id;
                  return (
                    <li
                      key={lesson.id}
                      className={cn(
                        'flex items-center rounded-md border-l-2',
                        active
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-transparent hover:bg-muted',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => onOpenLesson(lesson.id)}
                        aria-current={active || undefined}
                        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 py-1.5 pl-2 text-left text-[13px] font-medium"
                      >
                        <Thumb value={lesson.thumbnail} icon={FileText} />
                        <span className="min-w-0 flex-1 truncate" title={lesson.title}>
                          {lesson.title || 'Untitled lesson'}
                        </span>
                      </button>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          className={cn(iconButton, 'mr-0.5')}
                          aria-label={`Options for ${lesson.title || 'Untitled lesson'}`}
                        >
                          <MoreVertical className="size-4" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => onDuplicateLesson(lesson)}>
                            <Copy className="size-4" />
                            Duplicate
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => onDeleteLesson(lesson)}
                          >
                            <Trash2 className="size-4" />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </li>
                  );
                })}
                <li>
                  <button
                    type="button"
                    onClick={() => onAddLesson(section.id)}
                    className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-[13px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground lg:min-h-9"
                  >
                    <Plus className="size-4" />
                    Add lesson
                    <span className="sr-only"> to {section.title}</span>
                  </button>
                </li>
              </ol>
            </div>
          ))}
        </div>
      </div>

      <PanelRow
        active={selection.type === 'criteria'}
        onClick={() => onSelect({ type: 'criteria' })}
        icon={List}
        label="Assessment Criteria"
      />
      <PanelRow
        active={selection.type === 'sessions'}
        onClick={() => onSelect({ type: 'sessions' })}
        icon={Calendar}
        label="Sessions"
      />
      <PanelRow
        active={selection.type === 'assessment'}
        onClick={() => onSelect({ type: 'assessment' })}
        icon={ClipboardCheck}
        label="Knowledge Assessment"
      />
    </nav>
  );
}
