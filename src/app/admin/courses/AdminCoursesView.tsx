'use client';

import { thumbnailBackground } from '@/lib/course-thumbnails';
import * as React from 'react';
import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { setCoursePublished } from '@/lib/actions/courses';
import { courseLessonCount } from '@/lib/types';
import type { AdminCourse } from '@/lib/data/courses';
import { Icon } from '@/components/icons';
import { NewCourseDialog } from '@/components/admin-shell/quick-create/NewCourseDialog';
import { DataTableCard, DataTable, DataTableCardHeader, DataTableFilters } from '@/components/ui';
import { DropdownMenuItem } from '@/components/admin-ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/admin-ui/select';
import { downloadCsvFile } from '@/lib/download';

const listThumbnail = (value: string | null | undefined) =>
  thumbnailBackground(value) ?? thumbnailBackground('g:slate');

type StatusFilter = 'all' | 'published' | 'unpublished';
type AccessFilter = 'all' | 'open' | 'restricted';

export function AdminCoursesView({ courses }: { courses: AdminCourse[] }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [addOpen, setAddOpen] = React.useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [accessFilter, setAccessFilter] = useState<AccessFilter>('all');
  const [view, setView] = useState<'list' | 'grid'>('list');

  const sorted = useMemo(
    () => [...courses].sort((a, b) => a.pathwayOrder - b.pathwayOrder),
    [courses],
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return sorted.filter((c) => {
      if (statusFilter === 'published' && !c.published) return false;
      if (statusFilter === 'unpublished' && c.published) return false;
      if (accessFilter === 'open' && c.access === 'restricted') return false;
      if (accessFilter === 'restricted' && c.access !== 'restricted') return false;
      if (!query) return true;
      return c.title.toLowerCase().includes(query) || c.category.toLowerCase().includes(query);
    });
  }, [sorted, search, statusFilter, accessFilter]);

  function togglePublished(course: AdminCourse) {
    startTransition(async () => {
      try {
        const result = await setCoursePublished(course.id, !course.published);
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        toast.success(course.published ? 'Course unpublished' : 'Course published');
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Could not update the course.');
      }
    });
  }

  function exportCsv() {
    const header = ['Course', 'Pathway', 'Access', 'Status', 'Sections', 'Lessons'];
    const rows = filtered.map((c) => [
      c.title,
      c.category,
      c.access === 'restricted' ? 'Restricted' : 'Open',
      c.published ? 'Published' : 'Draft',
      String(c.sections.length),
      String(courseLessonCount(c)),
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    downloadCsvFile(`courses-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="pagehdr">
        <div>
          <h1>Courses</h1>
          <p>
            {courses.length} course{courses.length === 1 ? '' : 's'} across the apprenticeship
            program. Open a course to manage its sections, lessons, and knowledge assessment in the
            Curriculum Builder.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flex: 'none' }}>
          <button type="button" className="dtbtn" onClick={exportCsv}>
            <Icon name="download" className="h-3.5 w-3.5" />
            Export
          </button>
          <button type="button" className="btn-primary btn-sm" onClick={() => setAddOpen(true)}>
            + Add course
          </button>
        </div>
      </div>

      <DataTableCard>
        <DataTableCardHeader
          title="All courses"
          description="Publish state, access, and curriculum size for every course."
          actions={
            <>
              <div className="dtsearch">
                <Icon name="search" className="h-3.5 w-3.5" />
                <input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                  }}
                  placeholder="Search courses..."
                  aria-label="Search courses"
                />
              </div>
            </>
          }
        />

        <DataTableFilters>
          <div className="dt-filter-group">
            <div className="dt-filter">
              <span className="lbl">Status:</span>
              <Select
                value={statusFilter}
                onValueChange={(v) => {
                  setStatusFilter(v as StatusFilter);
                }}
              >
                <SelectTrigger aria-label="Filter by status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="published">Published</SelectItem>
                  <SelectItem value="unpublished">Draft</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="dt-filter">
              <span className="lbl">Access:</span>
              <Select
                value={accessFilter}
                onValueChange={(v) => {
                  setAccessFilter(v as AccessFilter);
                }}
              >
                <SelectTrigger aria-label="Filter by access">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="open">Open</SelectItem>
                  <SelectItem value="restricted">Restricted</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="viewtoggle">
            <button
              type="button"
              className={view === 'list' ? 'on' : undefined}
              aria-label="List view"
              aria-pressed={view === 'list'}
              onClick={() => setView('list')}
            >
              <Icon name="list" className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              className={view === 'grid' ? 'on' : undefined}
              aria-label="Grid view"
              aria-pressed={view === 'grid'}
              onClick={() => setView('grid')}
            >
              <Icon name="grid" className="h-3.5 w-3.5" />
            </button>
          </div>
        </DataTableFilters>

        {view === 'grid' ? (
          filtered.length === 0 ? (
            <div
              style={{
                padding: '40px 20px',
                textAlign: 'center',
                fontSize: 13.5,
                color: 'var(--ink-muted)',
              }}
            >
              No courses match this filter.
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                gap: 16,
                padding: 16,
              }}
            >
              {filtered.map((course) => (
                <button
                  type="button"
                  key={course.id}
                  className="panel"
                  style={{ textAlign: 'left' }}
                  onClick={() => router.push(`/admin/courses/${course.id}`)}
                >
                  <div
                    className="mb-3 h-20 rounded-lg"
                    style={{ background: listThumbnail(course.thumbnail) }}
                  />
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      marginBottom: 8,
                    }}
                  >
                    <span style={{ fontWeight: 700, fontSize: 14.5 }}>{course.title}</span>
                    <span className={course.published ? 'badge-complete' : 'badge-neutral'}>
                      {course.published ? 'Published' : 'Draft'}
                    </span>
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', lineHeight: 1.6 }}>
                    {course.category}
                    {course.access === 'restricted' ? ' · Restricted' : ''}
                    <br />
                    {course.sections.length} section{course.sections.length === 1 ? '' : 's'} ·{' '}
                    {courseLessonCount(course)} lessons
                  </div>
                </button>
              ))}
            </div>
          )
        ) : (
          <DataTable
            rows={filtered}
            rowKey={(c) => c.id}
            selectable
            rowProps={(course) => ({
              className: 'clickable-row',
              onClick: (e) => {
                // Ignore the checkbox, the kebab and its portaled menu (React events bubble through portals).
                const el = e.target as HTMLElement;
                if (!e.currentTarget.contains(el) || el.closest('button, [role="checkbox"]'))
                  return;
                router.push(`/admin/courses/${course.id}`);
              },
            })}
            empty="No courses match this filter."
            columns={[
              {
                header: 'Course',
                cell: (course) => (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span
                      aria-hidden
                      className="h-9 w-14 shrink-0 rounded-md"
                      style={{ background: listThumbnail(course.thumbnail) }}
                    />
                    {course.access === 'restricted' && (
                      <Icon
                        name="lock"
                        className="h-4 w-4"
                        style={{ color: 'var(--ink-muted)', flexShrink: 0 }}
                      />
                    )}
                    <div>
                      <div style={{ fontWeight: 600 }}>{course.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                        {course.access === 'restricted'
                          ? 'Restricted — requires funding approval or admin grant'
                          : course.category}
                      </div>
                    </div>
                  </div>
                ),
              },
              {
                header: 'Status',
                cell: (course) => (
                  <span className={course.published ? 'badge-complete' : 'badge-neutral'}>
                    {course.published ? 'Published' : 'Draft'}
                  </span>
                ),
              },
              { header: 'Sections', cell: (course) => course.sections.length },
              { header: 'Lessons', cell: (course) => courseLessonCount(course) },
            ]}
            rowActionsLabel={(course) => `Actions for ${course.title}`}
            rowActions={(course) => (
              <>
                <DropdownMenuItem onSelect={() => router.push(`/admin/courses/${course.id}/edit`)}>
                  <Icon name="edit" className="h-4 w-4" />
                  Edit curriculum
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => togglePublished(course)}>
                  <Icon name={course.published ? 'x' : 'check'} className="h-4 w-4" />
                  {course.published ? 'Unpublish' : 'Publish'}
                </DropdownMenuItem>
              </>
            )}
          />
        )}
      </DataTableCard>

      <NewCourseDialog open={addOpen} onOpenChange={setAddOpen} />
    </div>
  );
}
