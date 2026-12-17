'use client';

import { useRouter } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { Button } from '@/components/ui';
import { Icon } from '@/components/icons';
import { courseImage } from '@/lib/course-thumbnails';
import { courseLessonCount } from '@/lib/types';
import type { AdminCourse } from '@/lib/data/courses';
import type { CourseProgress } from '@/lib/data/progress';

/**
 * LRN03-MyLearning's "Continue Learning" card — image + badges + title + progress/Continue row,
 * plus a footer naming a real next course to advance to (or the Catalog, if there isn't one).
 * Shared across any screen that surfaces an in-progress course (My Learning, Home).
 */
export function ContinueLearningCard({
  course,
  progress,
  photoSrc,
  advanceCourse,
}: {
  course: AdminCourse;
  progress: CourseProgress | undefined;
  photoSrc: string;
  /** Next real course to advance to once this one's done — omit rather than fabricate one. */
  advanceCourse?: AdminCourse;
}) {
  const router = useRouter();
  const total = courseLessonCount(course);
  const done = progress?.completedLessonIds.length ?? 0;
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <div className="cl-card">
      <div className="cl-card-top">
        <Image
          {...courseImage(course, photoSrc)}
          alt=""
          width={180}
          height={128}
          className="cl-card-thumb"
        />
        <div className="cl-card-body">
          <div className="cl-card-badges">
            <span className="catalog-pill">
              <Icon name="clipboard" className="h-3 w-3" />
              {total} Lesson{total === 1 ? '' : 's'}
            </span>
            <span className="catalog-tag">
              <span className="ic">
                <Icon name="book" className="h-2.5 w-2.5" />
              </span>
              Course
            </span>
          </div>
          <div className="cl-card-title">{course.title}</div>
          <div className="cl-card-progress-row">
            <span className="lbl">Progress: {percent}%</span>
            <div className="bar-wrap">
              <div className="bar">
                <div className="fill" style={{ width: `${percent}%` }} />
              </div>
            </div>
            <Button size="sm" onClick={() => router.push(`/learner/courses/${course.id}`)}>
              Continue
            </Button>
          </div>
        </div>
      </div>
      <div className="cl-card-foot">
        <Icon name="user" className="h-3 w-3" />
        {advanceCourse ? (
          <>
            Advance your learning with{' '}
            <Link prefetch={false} href={`/learner/courses/${advanceCourse.id}`}>
              {advanceCourse.title}
              <Icon name="arrow-right" className="h-3 w-3" />
            </Link>
          </>
        ) : (
          <Link prefetch={false} href="/learner/explore">
            Explore more courses in the Catalog
            <Icon name="arrow-right" className="h-3 w-3" />
          </Link>
        )}
      </div>
    </div>
  );
}
