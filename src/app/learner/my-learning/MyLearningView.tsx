'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { Badge, Button } from '@/components/ui';
import { Icon } from '@/components/icons';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/admin-ui/dropdown-menu';
import { LockedCourseDialog, LOCKED_COURSE_COPY } from '@/components/learner/LockedCourseDialog';
import { EmptyState } from '@/components/learner/EmptyState';
import { ContinueLearningCard } from '@/components/learner/ContinueLearningCard';
import { courseLessonCount } from '@/lib/types';
import { getCourseStatus, courseStatusLabel, courseStatusTone } from '@/lib/course-status';
import type { AdminCourse } from '@/lib/data/courses';
import type { CourseProgress } from '@/lib/data/progress';
import type { Credential } from '@/lib/data/credentials';

// Only 3 real trade photos exist for this retrofit (pulled from the design canvas); cycle
// through them for module cards rather than inventing per-course imagery.
const MODULE_PHOTOS = [
  '/images/learner/safety-tools.jpg',
  '/images/learner/flooring-fundamentals.jpg',
  '/images/learner/tile-installation.jpg',
];

type StatusFilter = 'all' | 'not-started' | 'in-progress' | 'completed';

const STATUS_FILTERS: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'All Status' },
  { key: 'not-started', label: 'Not Started' },
  { key: 'in-progress', label: 'In Progress' },
  { key: 'completed', label: 'Completed' },
];

// Coarser than CourseStatusKey (which has 7 states for the detailed badge) — the status filter
// pills only need the 3 buckets the reference board shows.
function statusBucket(course: AdminCourse, progress: CourseProgress | undefined): StatusFilter {
  if (progress?.certificateId) return 'completed';
  return getCourseStatus(course, progress) === 'not-started' ? 'not-started' : 'in-progress';
}

export function MyLearningView({
  pathway,
  progressMap,
  unlockedCourseSlugs,
  credentials,
}: {
  pathway: AdminCourse[];
  progressMap: Record<string, CourseProgress>;
  unlockedCourseSlugs: string[];
  credentials: Credential[];
}) {
  const router = useRouter();
  const [lockedCourse, setLockedCourse] = useState<AdminCourse | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [sortByTitle, setSortByTitle] = useState(false);

  function isLocked(course: AdminCourse) {
    return course.access === 'restricted' && !unlockedCourseSlugs.includes(course.id);
  }

  // Unlocked, in-progress courses only — a locked course can't have real progress to continue.
  const continueCourses = pathway.filter(
    (c) => !isLocked(c) && statusBucket(c, progressMap[c.id]) === 'in-progress',
  );

  const filteredCourses = pathway
    .filter((c) => statusFilter === 'all' || statusBucket(c, progressMap[c.id]) === statusFilter)
    .filter((c) => c.title.toLowerCase().includes(search.toLowerCase()))
    .slice()
    .sort((a, b) => (sortByTitle ? a.title.localeCompare(b.title) : a.pathwayOrder - b.pathwayOrder));

  if (pathway.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        <div style={{ marginTop: 8 }}>
          <EmptyState
            illustration="/images/empty/my-learning.svg"
            padding="88px 24px"
            title="No courses in your pathway yet"
            description="Once your WIOA funding is approved, your assigned pathway unlocks here automatically. You can also browse the open catalog and enroll in a self-paced course today — no funding decision required."
            actions={
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <Button onClick={() => router.push('/learner/explore')}>
                  Browse Course Catalog
                </Button>
                <Button variant="secondary" onClick={() => router.push('/learner/funding')}>
                  Check funding status
                </Button>
              </div>
            }
          />
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            background: '#eff6ff',
            border: '1px solid #dbeafe',
            borderRadius: 'var(--nfcap-radius-lg)',
            padding: '16px 20px',
          }}
        >
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: 'var(--nfcap-radius-md)',
              background: '#dbeafe',
              color: 'var(--nfcap-accent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Icon name="alert-circle" className="h-4 w-4" />
          </div>
          <div style={{ fontSize: 13, color: 'var(--ink)', lineHeight: 1.5 }}>
            Already submitted funding outreach? Status updates appear on{' '}
            <Link
              prefetch={false}
              href="/learner/funding"
              style={{ color: 'var(--nfcap-accent)', fontWeight: 600, textDecoration: 'underline' }}
            >
              Funding Status
            </Link>{' '}
            as your coordinator reviews your case.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {continueCourses.length > 0 && (
            <div className="flex flex-col gap-3">
              <div className="lrn-sechead">
                <h2>Continue Learning</h2>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {continueCourses.map((course, index) => {
                  // The footer names a different, real course to advance to next — the next
                  // module in pathway order, not a fabricated recommendation.
                  const sortedPathway = [...pathway].sort(
                    (a, b) => a.pathwayOrder - b.pathwayOrder,
                  );
                  const advanceCourse =
                    sortedPathway[sortedPathway.findIndex((c) => c.id === course.id) + 1];

                  return (
                    <ContinueLearningCard
                      key={course.id}
                      course={course}
                      progress={progressMap[course.id]}
                      photoSrc={MODULE_PHOTOS[index % MODULE_PHOTOS.length]}
                      advanceCourse={advanceCourse}
                    />
                  );
                })}
              </div>
            </div>
          )}

          <div className="lrn-sechead">
            <h2>
              All Materials{' '}
              <span style={{ fontWeight: 400, color: 'var(--ink-muted)' }}>
                ({filteredCourses.length})
              </span>
            </h2>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div className="toolbar">
              {STATUS_FILTERS.map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  className={statusFilter === key ? 'chip on' : 'chip'}
                  onClick={() => setStatusFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div className="dtsearch">
                <Icon name="search" className="h-3.5 w-3.5" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search..."
                />
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="dt-filter">
                    <Icon name="chevron-down" className="h-3.5 w-3.5" />
                    Sort by: {sortByTitle ? 'Title' : 'Order'}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setSortByTitle(false)}>
                    Pathway order
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setSortByTitle(true)}>
                    Title (A–Z)
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <div className="viewtoggle">
                <button
                  type="button"
                  className={view === 'grid' ? 'on' : ''}
                  aria-label="Grid view"
                  onClick={() => setView('grid')}
                >
                  <Icon name="grid" className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  className={view === 'list' ? 'on' : ''}
                  aria-label="List view"
                  onClick={() => setView('list')}
                >
                  <Icon name="list" className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {filteredCourses.length === 0 ? (
            <p style={{ fontSize: 13.5, color: 'var(--ink-muted)' }}>
              No materials match these filters.
            </p>
          ) : view === 'grid' ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {filteredCourses.map((course, index) => {
                const progress = progressMap[course.id];
                const locked = isLocked(course);
                const status = getCourseStatus(course, progress);

                if (locked) {
                  return (
                    <button
                      key={course.id}
                      type="button"
                      className="lrn-mcard"
                      style={{ opacity: 0.65 }}
                      onClick={() => setLockedCourse(course)}
                    >
                      <div
                        className="thumb"
                        style={{
                          background: 'var(--nfcap-border)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: 'var(--ink-faint)',
                        }}
                      >
                        <Icon name="lock" className="h-6 w-6" />
                      </div>
                      <div className="lrn-mcard-body">
                        <div className="t">{course.title}</div>
                        <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                          {LOCKED_COURSE_COPY}
                        </div>
                        <Badge tone="neutral" style={{ width: 'fit-content' }}>
                          <Icon name="lock" className="h-3 w-3" />
                          Locked
                        </Badge>
                      </div>
                    </button>
                  );
                }

                return (
                  <button
                    key={course.id}
                    type="button"
                    className="lrn-mcard"
                    onClick={() => router.push(`/learner/courses/${course.id}`)}
                  >
                    <Image
                      src={MODULE_PHOTOS[index % MODULE_PHOTOS.length]}
                      alt=""
                      width={300}
                      height={112}
                      className="thumb"
                    />
                    <div className="lrn-mcard-body">
                      <div className="t">{course.title}</div>
                      <Badge tone={courseStatusTone[status]} style={{ width: 'fit-content' }}>
                        {courseStatusLabel[status]}
                      </Badge>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="cert-row-list">
              {filteredCourses.map((course, index) => {
                const progress = progressMap[course.id];
                const locked = isLocked(course);
                const status = getCourseStatus(course, progress);

                return (
                  <button
                    key={course.id}
                    type="button"
                    className="cert-row"
                    style={{
                      width: '100%',
                      background: 'none',
                      border: 'none',
                      borderBottom: '1px solid var(--nfcap-border)',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                    onClick={() =>
                      locked ? setLockedCourse(course) : router.push(`/learner/courses/${course.id}`)
                    }
                  >
                    <Image
                      src={MODULE_PHOTOS[index % MODULE_PHOTOS.length]}
                      alt=""
                      width={44}
                      height={44}
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 'var(--nfcap-radius-md)',
                        objectFit: 'cover',
                        flexShrink: 0,
                        opacity: locked ? 0.6 : 1,
                      }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--ink)' }}>
                        {course.title}
                      </div>
                    </div>
                    {locked ? (
                      <Badge tone="neutral" style={{ width: 'fit-content' }}>
                        <Icon name="lock" className="h-3 w-3" />
                        Locked
                      </Badge>
                    ) : (
                      <Badge tone={courseStatusTone[status]} style={{ width: 'fit-content' }}>
                        {courseStatusLabel[status]}
                      </Badge>
                    )}
                    <Icon
                      name="chevron-right"
                      className="h-4 w-4"
                      style={{ color: 'var(--ink-faint)', flexShrink: 0 }}
                    />
                  </button>
                );
              })}
            </div>
          )}

      <LockedCourseDialog course={lockedCourse} onClose={() => setLockedCourse(null)} />
    </div>
  );
}
