'use client';

import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { Badge, Button } from '@/components/ui';
import { Icon } from '@/components/icons';
import { courseImage } from '@/lib/course-thumbnails';
import type { CourseProgress } from '@/lib/data/progress';
import { courseDurationMinutes, courseLessonCount, type Course } from '@/lib/types';

// Only 3 real trade photos exist for this retrofit (pulled from the design canvas); cycle
// through them rather than inventing per-course imagery.
const CATALOG_PHOTOS = [
  '/images/learner/safety-tools.jpg',
  '/images/learner/flooring-fundamentals.jpg',
  '/images/learner/tile-installation.jpg',
];

/** Same card shell as My Learning's ContinueLearningCard (`.cl-card`), for the Explore catalog. */
export function ExploreCourseCard({
  course,
  progress,
  unlocked = false,
  photoIndex = 0,
}: {
  course: Course;
  progress?: CourseProgress;
  /** RESTRICTED course with a CourseUnlock for this learner — self-enrollable like an OPEN one. */
  unlocked?: boolean;
  photoIndex?: number;
}) {
  const router = useRouter();
  const enrolled = Boolean(progress?.enrolled);
  const canSelfEnroll = course.access === 'open' || unlocked;
  const lessonCount = courseLessonCount(course);
  const done = progress?.completedLessonIds.length ?? 0;
  const percent = lessonCount > 0 ? Math.round((done / lessonCount) * 100) : 0;
  const hours = Math.round((courseDurationMinutes(course) / 60) * 10) / 10;

  return (
    <div className="cl-card">
      <div className="cl-card-top">
        <Image
          {...courseImage(course, CATALOG_PHOTOS[photoIndex % CATALOG_PHOTOS.length])}
          alt=""
          width={180}
          height={128}
          className="cl-card-thumb"
        />
        <div className="cl-card-body">
          <div className="cl-card-badges">
            <span className="catalog-pill">{course.category}</span>
            {course.access === 'restricted' ? (
              <Badge tone="restricted" className="ml-auto">
                <Icon name="lock" className="size-3" />
                Restricted
              </Badge>
            ) : (
              <Badge tone="info" className="ml-auto">
                Open
              </Badge>
            )}
          </div>
          <div className="cl-card-title">{course.title}</div>
          <p className="line-clamp-2 text-xs leading-relaxed text-[var(--ink-muted)]">
            {course.description}
          </p>
          {enrolled && (
            <div className="cl-card-progress-row">
              <span className="lbl">
                {done} of {lessonCount} lessons
              </span>
              <div className="bar-wrap">
                <div className="bar">
                  <div className="fill" style={{ width: `${percent}%` }} />
                </div>
              </div>
              <span className="lbl">{percent}%</span>
            </div>
          )}
        </div>
      </div>
      <div className="cl-card-foot justify-between">
        <span className="inline-flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <Icon name="book" className="size-3.5" />
            {lessonCount} lessons
          </span>
          <span className="inline-flex items-center gap-1">
            <Icon name="clock" className="size-3.5" />
            {hours}h
          </span>
        </span>
        {enrolled && canSelfEnroll ? (
          <Button size="sm" onClick={() => router.push(`/learner/courses/${course.id}`)}>
            Continue
            <Icon name="arrow-right" className="size-4" />
          </Button>
        ) : canSelfEnroll ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => router.push(`/learner/courses/${course.id}`)}
          >
            View course
          </Button>
        ) : (
          <Button size="sm" variant="outline" disabled>
            <Icon name="lock" className="size-4" />
            Assigned by NFCAP
          </Button>
        )}
      </div>
    </div>
  );
}
