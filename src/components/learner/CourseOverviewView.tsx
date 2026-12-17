'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { courseImage, thumbnailBackground } from '@/lib/course-thumbnails';
import { toast } from 'sonner';
import { showActionError } from '@/lib/toast';
import { Badge, Button } from '@/components/ui';
import { Icon } from '@/components/icons';
import { enroll } from '@/lib/actions/progress';
import {
  courseDurationMinutes,
  courseLessonCount,
  flattenLessons,
  isSectionUnlocked,
  sectionUnlockProgress,
} from '@/lib/types';
import type { Course } from '@/lib/types';
import type { CourseProgress } from '@/lib/data/progress';
import { formatTimeSpent } from '@/lib/format-time-spent';
import { RestrictedCourseNotice } from './RestrictedCourseNotice';
import { ThisWeekPanel } from './ThisWeekPanel';
import type { WeekPlan } from '@/lib/data/weekly-schedule';

const HERO_PHOTOS = [
  '/images/learner/safety-tools.jpg',
  '/images/learner/flooring-fundamentals.jpg',
  '/images/learner/tile-installation.jpg',
];

type NextStep =
  | { kind: 'lesson'; lessonId: string; label: string }
  | { kind: 'quiz'; label: string }
  | { kind: 'evidence'; label: string };

/** LRN03-CourseOverview — the landing screen for an enrolled course, replacing the old combined
 * CourseLearningView. Every "go to this course" link app-wide already points at the bare
 * `/learner/courses/[courseId]` URL, so this becomes the one place that decides what's next
 * (lesson / quiz / evidence) rather than a route of its own per concern colliding with this one. */
export function CourseOverviewView({
  course,
  progress,
  unlocked,
  moduleNumber,
  moduleTotal,
  previewMode = false,
  weeklySchedule,
}: {
  course: Course;
  progress: CourseProgress | undefined;
  unlocked: boolean;
  moduleNumber: number;
  moduleTotal: number;
  /** Undefined when the course has no `LessonScheduleBlock` data at all — ThisWeekPanel renders
   * nothing in that case. `currentWeekNumber` is null for a self-paced (no cohort) learner. */
  weeklySchedule?: {
    weeks: WeekPlan[];
    currentWeekNumber: number | null;
    todayWeekdayIndex: number;
  };
  /** Admin's "Preview as Learner" (src/app/admin/courses/[courseId]/page.tsx), role-gated in the
   * page above this component — bypasses the restricted-course gate below (the one case the plain
   * learner link always failed on, since the admin's own account never holds a CourseUnlock) and
   * disables the one remaining write action here, the Enroll button. Lessons/quiz already render
   * inert in this mode with no extra code: `canOpen`/the quiz row's disabled check both key off
   * `enrolled`, which is already false for an admin who was never actually enrolled. */
  previewMode?: boolean;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  // surface-muted (the badge default) is the hero band's own colour, so chips need a darker tint.
  const heroChip = { background: 'color-mix(in srgb, var(--ink) 9%, transparent)' };
  const [descExpanded, setDescExpanded] = useState(false);
  const [showAllSections, setShowAllSections] = useState(false);

  const enrolled = Boolean(progress?.enrolled);
  const completedLessonIds = progress?.completedLessonIds ?? [];
  const SECTION_PREVIEW = 5;
  const sectionsDone = course.sections.filter(
    (s) => s.lessons.length > 0 && s.lessons.every((l) => completedLessonIds.includes(l.id)),
  ).length;
  const sectionsPct = course.sections.length
    ? Math.round((sectionsDone / course.sections.length) * 100)
    : 0;
  const flat = flattenLessons(course);
  const total = courseLessonCount(course);
  const done = completedLessonIds.length;
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;
  const allLessonsComplete = enrolled && total > 0 && done === total;
  const quizPassed = Boolean(progress?.quizAttempt?.passed);
  const evidence = progress?.evidence;
  const hero = HERO_PHOTOS[course.pathwayOrder % HERO_PHOTOS.length];

  // Default: only the section holding the next incomplete lesson starts
  // expanded, everything else collapsed -- a reasonable default for a 10-section/43-lesson course
  // rendering as one flat list ("looking bad", per the kickoff design doc).
  const [expandedSections, setExpandedSections] = useState<Set<string>>(() => {
    const defaults = new Set<string>();
    const nextLesson = flat.find((f) => !completedLessonIds.includes(f.lesson.id));
    if (nextLesson) defaults.add(nextLesson.sectionId);
    return defaults;
  });
  function toggleSection(sectionId: string) {
    setExpandedSections((prev) => {
      const next = new Set(prev);
      if (next.has(sectionId)) next.delete(sectionId);
      else next.add(sectionId);
      return next;
    });
  }

  function handleEnroll() {
    startTransition(async () => {
      const result = await enroll(course.id);
      if (result.ok) {
        toast.success(`Enrolled in ${course.title}`);
        router.refresh();
      } else {
        showActionError(result.error);
      }
    });
  }

  // Gated on the course's access rule alone, same as `getOrCreateEnrollment`
  // (src/lib/actions/progress.ts) — NOT on `enrolled`, since a learner can hold a stale Enrollment
  // row from before this restriction existed (or from an admin demo flow) and must still be locked
  // out here, or they reach the lesson/quiz/evidence routes only to have every write there throw.
  if (course.access === 'restricted' && !unlocked && !previewMode) {
    return <RestrictedCourseNotice courseTitle={course.title} />;
  }

  let nextStep: NextStep | null = null;
  if (enrolled) {
    const nextLesson = flat.find((f) => !completedLessonIds.includes(f.lesson.id));
    if (nextLesson) {
      nextStep = { kind: 'lesson', lessonId: nextLesson.lesson.id, label: nextLesson.lesson.title };
    } else if (!quizPassed) {
      nextStep = { kind: 'quiz', label: 'Module Quiz' };
    } else if (!evidence || evidence.status === 'rejected') {
      nextStep = { kind: 'evidence', label: 'Practical Evidence' };
    }
  }

  function goToNextStep() {
    if (!nextStep) return;
    if (nextStep.kind === 'lesson')
      router.push(`/learner/courses/${course.id}/learn/${nextStep.lessonId}`);
    else if (nextStep.kind === 'quiz') router.push(`/learner/courses/${course.id}/quiz`);
    else router.push(`/learner/courses/${course.id}/evidence`);
  }

  // Shared by the "Your progress" weekly-status pill and ThisWeekPanel below, so the current
  // week's logged time is computed once rather than twice.
  const currentWeekNumber = weeklySchedule?.currentWeekNumber ?? null;
  const currentWeekSection = currentWeekNumber ? course.sections[currentWeekNumber - 1] : undefined;
  const lessonTimeByLessonId = progress?.lessonTimeByLessonId ?? {};
  const currentWeekActual = currentWeekSection
    ? currentWeekSection.lessons.reduce(
        (sum, lesson) => {
          const time = lessonTimeByLessonId[lesson.id];
          return time
            ? {
                classroomSeconds: sum.classroomSeconds + time.classroomSeconds,
                handsOnSeconds: sum.handsOnSeconds + time.handsOnSeconds,
              }
            : sum;
        },
        { classroomSeconds: 0, handsOnSeconds: 0 },
      )
    : { classroomSeconds: 0, handsOnSeconds: 0 };
  const hours = Math.round((courseDurationMinutes(course) / 60) * 10) / 10;

  const primaryCta = !enrolled
    ? {
        label: previewMode ? 'Preview only' : 'Get Started',
        onClick: previewMode ? undefined : handleEnroll,
        disabled: previewMode,
      }
    : nextStep
      ? { label: 'Continue', onClick: goToNextStep, disabled: false }
      : { label: 'Course complete', onClick: undefined, disabled: true };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        maxWidth: 1040,
        margin: '0 auto',
        width: '100%',
      }}
    >
      {previewMode && (
        <div
          className="flex-wrap"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            background: '#eff6ff',
            border: '1px solid #bfdbfe',
            borderRadius: 'var(--nfcap-radius-lg)',
            padding: '10px 16px',
            marginBottom: 16,
            fontSize: 13,
            color: '#1e3a8a',
          }}
        >
          <Icon name="alert-circle" className="h-4 w-4" style={{ flexShrink: 0 }} />
          <span>
            <b>Previewing as Learner</b> — read-only, nothing you do here is saved.
          </span>
          <Link
            prefetch={false}
            href={`/admin/courses/${course.id}`}
            style={{ marginLeft: 'auto', fontSize: 12.5, fontWeight: 600, whiteSpace: 'nowrap' }}
          >
            Exit preview ✕
          </Link>
        </div>
      )}

      {/* Breadcrumb + hero share one continuous tinted band: the band itself is a full-bleed
          layer behind both, while the breadcrumb/hero content stays in normal flow so its width
          always matches the page body exactly below. */}
      <div
        className="course-hero-wrap"
        style={{ position: 'relative', marginBottom: 28, padding: '16px 0 20px' }}
      >
        <div className="course-hero-bg" style={{ background: 'var(--surface-muted)' }} />

        <div
          style={{
            position: 'relative',
            fontSize: 13,
            color: 'var(--ink-muted)',
            marginBottom: 14,
          }}
        >
          <Link prefetch={false} href="/learner/my-learning" className="hover:underline">
            My Learning
          </Link>
          <span style={{ margin: '0 6px', opacity: 0.6 }}>/</span>
          <span style={{ fontWeight: 600, color: 'var(--ink)' }}>{course.title}</span>
        </div>

        <div
          className="grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
          style={{
            position: 'relative',
            display: 'grid',
            gap: 16,
            alignItems: 'center',
          }}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                marginBottom: 14,
                fontSize: 12.5,
                color: 'var(--ink-muted)',
              }}
            >
              <Icon name="book" className="h-3.5 w-3.5" />
              {course.category}
              {course.code && <span style={{ opacity: 0.6 }}> · {course.code}</span>}
            </div>
            <h1
              className="text-2xl sm:text-[36px]"
              style={{
                margin: 0,
                fontWeight: 700,
                fontFamily: 'var(--font-display)',
                color: 'var(--ink)',
                lineHeight: 1.15,
              }}
            >
              {course.title}
            </h1>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 18 }}>
              <Badge tone="neutral" style={heroChip}>
                {hours}h total
              </Badge>
              <Badge tone="neutral" style={heroChip}>
                {total} lessons
              </Badge>
              <Badge tone="neutral" style={heroChip}>
                Module {moduleNumber} of {moduleTotal}
              </Badge>
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 28 }}>
              <Button onClick={primaryCta.onClick} disabled={primaryCta.disabled}>
                {primaryCta.label}
                {!enrolled && !previewMode && <Icon name="arrow-right" className="h-4 w-4" />}
              </Button>
            </div>
          </div>
          <div style={{ width: '100%' }}>
            <div
              style={{
                position: 'relative',
                aspectRatio: '16 / 9',
                borderRadius: 'var(--nfcap-radius-lg)',
                overflow: 'hidden',
                boxShadow: 'var(--nfcap-shadow-sm)',
              }}
            >
              <Image {...courseImage(course, hero, { objectFit: 'cover' })} alt="" fill />
            </div>
          </div>
        </div>
      </div>

      <div
        className="grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
        style={{ display: 'grid', gap: 32, alignItems: 'start' }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
          <p
            style={{
              margin: 0,
              fontSize: 14.5,
              lineHeight: 1.6,
              color: 'var(--ink)',
              display: descExpanded ? 'block' : '-webkit-box',
              WebkitLineClamp: descExpanded ? undefined : 2,
              WebkitBoxOrient: 'vertical',
              overflow: descExpanded ? 'visible' : 'hidden',
            }}
          >
            {course.description}{' '}
            <button
              type="button"
              onClick={() => setDescExpanded((v) => !v)}
              style={{
                display: 'inline',
                background: 'none',
                border: 'none',
                padding: 0,
                color: 'var(--nfcap-accent)',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {descExpanded ? 'Show less' : 'Read more'}
            </button>
          </p>

          {/* Certificate of completion */}
          <div
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--nfcap-border)',
              borderRadius: 'var(--nfcap-radius-lg)',
              boxShadow: 'var(--nfcap-shadow-sm)',
              padding: 20,
              display: 'flex',
              alignItems: 'center',
              gap: 16,
            }}
          >
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: '50%',
                background: 'var(--status-complete-bg)',
                color: 'var(--status-complete)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Icon name="award" className="h-5 w-5" />
            </div>
            <div>
              <div style={{ fontWeight: 600, fontSize: 15, color: 'var(--ink)' }}>
                Obtain a Certificate of Completion
              </div>
              <div style={{ fontSize: 13, color: 'var(--ink-muted)', marginTop: 4 }}>
                Finish every lesson, pass the quiz, and submit practical evidence to earn your
                certificate for this module.
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 20,
              padding: 24,
              background: 'var(--surface)',
              border: '1px solid var(--nfcap-border)',
              borderRadius: 'var(--nfcap-radius-lg)',
              boxShadow: 'var(--nfcap-shadow-sm)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 12,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  background: 'color-mix(in srgb, var(--nfcap-accent) 12%, transparent)',
                  color: 'var(--nfcap-accent)',
                }}
              >
                <Icon name="book" className="h-5 w-5" />
              </span>
              <div>
                <div style={{ fontWeight: 700, fontSize: 17, color: 'var(--ink)' }}>
                  Course Curriculum
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                  Follow the structured learning path to complete this course
                </div>
              </div>
            </div>

            <div>
              <div
                style={{
                  height: 8,
                  borderRadius: 99,
                  background: 'var(--surface-muted)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${sectionsPct}%`,
                    background: 'var(--nfcap-accent)',
                    borderRadius: 99,
                  }}
                />
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginTop: 6,
                  fontSize: 12.5,
                  color: 'var(--ink-muted)',
                }}
              >
                <span>
                  {sectionsDone} of {course.sections.length} {weeklySchedule ? 'weeks' : 'sections'}{' '}
                  complete
                </span>
                <span>{sectionsPct}%</span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {course.sections.map((section, sectionIndex) => {
                if (!showAllSections && sectionIndex >= SECTION_PREVIEW) return null;
                const lessonTimeByLessonId = progress?.lessonTimeByLessonId ?? {};
                const sectionUnlocked = isSectionUnlocked(
                  course,
                  lessonTimeByLessonId,
                  sectionIndex,
                  completedLessonIds,
                );
                const previousSection = course.sections[sectionIndex - 1];
                const sectionDone = section.lessons.filter((l) =>
                  completedLessonIds.includes(l.id),
                ).length;
                const expanded = expandedSections.has(section.id);
                let lockedProgressText: string | null = null;
                if (!sectionUnlocked) {
                  const prog = sectionUnlockProgress(course, lessonTimeByLessonId, sectionIndex);
                  const classroomShort =
                    prog.classroomPlannedMinutes * 60 - prog.classroomActualSeconds;
                  const handsOnShort = prog.handsOnPlannedMinutes * 60 - prog.handsOnActualSeconds;
                  if (classroomShort > 0) {
                    lockedProgressText = `${formatTimeSpent(prog.classroomActualSeconds)} / ${formatTimeSpent(prog.classroomPlannedMinutes * 60)} classroom · ${formatTimeSpent(classroomShort)} left`;
                  } else if (handsOnShort > 0) {
                    lockedProgressText = `${formatTimeSpent(prog.handsOnActualSeconds)} / ${formatTimeSpent(prog.handsOnPlannedMinutes * 60)} hands-on · ${formatTimeSpent(handsOnShort)} left`;
                  }
                }
                return (
                  <div
                    key={section.id}
                    style={{
                      background:
                        expanded && sectionUnlocked
                          ? 'color-mix(in srgb, var(--nfcap-accent) 5%, var(--surface))'
                          : 'var(--surface)',
                      border: `1px solid ${expanded && sectionUnlocked ? 'color-mix(in srgb, var(--nfcap-accent) 30%, transparent)' : 'var(--nfcap-border)'}`,
                      borderRadius: 'var(--nfcap-radius-lg)',
                      boxShadow: 'var(--nfcap-shadow-sm)',
                      overflow: 'hidden',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSection(section.id)}
                      className="course-row"
                      style={{
                        display: 'flex',
                        width: '100%',
                        flexDirection: 'column',
                        gap: 4,
                        padding: '14px 18px',
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <span
                        style={{ display: 'flex', width: '100%', alignItems: 'center', gap: 12 }}
                      >
                        <span
                          style={{
                            width: 30,
                            height: 30,
                            borderRadius: '50%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                            ...(!sectionUnlocked
                              ? { color: 'var(--ink-muted)' }
                              : sectionDone === section.lessons.length && sectionDone > 0
                                ? { background: '#22b573', color: '#fff' }
                                : {
                                    border: '2.5px solid var(--nfcap-accent)',
                                    color: 'var(--nfcap-accent)',
                                  }),
                          }}
                        >
                          <Icon
                            name={
                              !sectionUnlocked
                                ? 'lock'
                                : sectionDone === section.lessons.length && sectionDone > 0
                                  ? 'check'
                                  : 'play'
                            }
                            className="h-3.5 w-3.5"
                          />
                        </span>
                        <span
                          style={{
                            width: 1,
                            alignSelf: 'stretch',
                            background: 'var(--nfcap-border)',
                          }}
                        />
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span
                            style={{
                              display: 'block',
                              fontSize: 11.5,
                              fontWeight: 600,
                              letterSpacing: '0.04em',
                              textTransform: 'uppercase',
                              color: 'var(--ink-muted)',
                            }}
                          >
                            {weeklySchedule
                              ? `Week ${sectionIndex + 1}`
                              : `Section ${sectionIndex + 1}`}
                            {section.code && ` · ${section.code}`}
                          </span>
                          <span
                            style={{
                              display: 'block',
                              marginTop: 2,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              fontWeight: 600,
                              fontSize: 14.5,
                              color: 'var(--ink)',
                            }}
                          >
                            {section.title}
                          </span>
                          {!sectionUnlocked && (
                            <span
                              style={{
                                display: 'inline-block',
                                marginTop: 6,
                                padding: '3px 10px',
                                borderRadius: 99,
                                background: 'color-mix(in srgb, var(--ink) 7%, transparent)',
                                fontSize: 12,
                                color: 'var(--ink-muted)',
                                fontWeight: 600,
                              }}
                            >
                              {lockedProgressText ?? `Unlocks after "${previousSection?.title}"`}
                            </span>
                          )}
                        </span>
                        {!sectionUnlocked ? (
                          <span className="badge-neutral" style={{ flexShrink: 0 }}>
                            <Icon name="lock" className="h-3 w-3" /> Locked
                          </span>
                        ) : sectionDone === section.lessons.length && sectionDone > 0 ? (
                          <span className="badge-complete" style={{ flexShrink: 0 }}>
                            <Icon name="check" className="h-3 w-3" /> Done
                          </span>
                        ) : (
                          <span className="badge-accent" style={{ flexShrink: 0 }}>
                            {sectionDone}/{section.lessons.length} chapters
                          </span>
                        )}
                        <Icon
                          name={expanded ? 'chevron-up' : 'chevron-down'}
                          className="h-3.5 w-3.5"
                          style={{ color: 'var(--ink-muted)', flexShrink: 0 }}
                        />
                      </span>
                    </button>
                    {expanded &&
                      section.lessons.map((lesson) => {
                        const complete = completedLessonIds.includes(lesson.id);
                        const canOpen = enrolled && sectionUnlocked;
                        return (
                          <button
                            key={lesson.id}
                            className={sectionUnlocked ? 'course-row' : undefined}
                            type="button"
                            disabled={!canOpen}
                            onClick={() =>
                              router.push(`/learner/courses/${course.id}/learn/${lesson.id}`)
                            }
                            style={{
                              display: 'flex',
                              width: '100%',
                              alignItems: 'center',
                              gap: 12,
                              padding: '12px 18px 12px 60px',
                              fontSize: 13.5,
                              background: 'none',
                              border: 'none',
                              borderTopWidth: 1,
                              borderTopStyle: 'solid',
                              borderTopColor: 'var(--nfcap-border)',
                              textAlign: 'left',
                              cursor: canOpen ? 'pointer' : 'default',
                              color: 'var(--ink)',
                            }}
                          >
                            {sectionUnlocked && (
                              <span
                                style={{
                                  width: 28,
                                  height: 28,
                                  borderRadius: '50%',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                  background: complete
                                    ? 'var(--status-complete-bg)'
                                    : 'var(--surface-muted)',
                                  color: complete ? 'var(--status-complete)' : 'var(--ink-muted)',
                                }}
                              >
                                <Icon name={complete ? 'check' : 'play'} className="h-3.5 w-3.5" />
                              </span>
                            )}
                            <ItemThumb value={lesson.thumbnail} size={32} />
                            <span
                              style={{
                                flex: 1,
                                color: sectionUnlocked
                                  ? complete
                                    ? 'var(--ink)'
                                    : 'var(--ink-muted)'
                                  : 'var(--ink-faint)',
                              }}
                            >
                              {lesson.code && (
                                <span style={{ marginRight: 6, color: 'var(--ink-muted)' }}>
                                  {lesson.code}
                                </span>
                              )}
                              {lesson.title}
                            </span>
                            <span
                              style={{
                                color: sectionUnlocked ? 'var(--ink-muted)' : 'var(--ink-faint)',
                              }}
                            >
                              {lesson.durationMinutes} min
                            </span>
                          </button>
                        );
                      })}
                  </div>
                );
              })}
              {course.sections.length > SECTION_PREVIEW && (
                <button
                  type="button"
                  onClick={() => setShowAllSections((v) => !v)}
                  style={{
                    display: 'flex',
                    width: '100%',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    padding: '4px 20px',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 13,
                    fontWeight: 600,
                    color: 'var(--nfcap-accent)',
                  }}
                >
                  {showAllSections
                    ? 'See less'
                    : `See ${course.sections.length - SECTION_PREVIEW} more`}
                  <Icon
                    name={showAllSections ? 'chevron-up' : 'chevron-down'}
                    className="h-3.5 w-3.5"
                  />
                </button>
              )}
              <button
                type="button"
                disabled={!enrolled || !allLessonsComplete}
                onClick={() => router.push(`/learner/courses/${course.id}/quiz`)}
                style={{
                  display: 'flex',
                  width: '100%',
                  alignItems: 'center',
                  gap: 12,
                  padding: '14px 18px',
                  fontSize: 13.5,
                  background: 'color-mix(in srgb, var(--nfcap-accent) 8%, var(--surface))',
                  border: '1px solid color-mix(in srgb, var(--nfcap-accent) 18%, transparent)',
                  borderRadius: 'var(--nfcap-radius-lg)',
                  textAlign: 'left',
                  cursor: enrolled && allLessonsComplete ? 'pointer' : 'default',
                  color: 'var(--ink)',
                }}
              >
                <span
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    background: quizPassed ? 'var(--status-complete-bg)' : 'var(--surface-muted)',
                    color: quizPassed ? 'var(--status-complete)' : 'var(--ink-muted)',
                  }}
                >
                  <Icon
                    name={quizPassed ? 'check' : allLessonsComplete ? 'clipboard' : 'lock'}
                    className="h-3.5 w-3.5"
                  />
                </span>
                <span style={{ flex: 1 }}>
                  <span style={{ display: 'block', fontWeight: 600, color: 'var(--ink)' }}>
                    Quiz
                  </span>
                  <span style={{ display: 'block', fontSize: 12, color: 'var(--ink-muted)' }}>
                    Test your knowledge after completing the lessons
                  </span>
                </span>
                <span style={{ color: 'var(--ink-muted)', fontSize: 12.5 }}>
                  {course.assessment.questions.length} questions
                </span>
                <Icon
                  name="chevron-right"
                  className="h-3.5 w-3.5"
                  style={{ color: 'var(--ink-muted)' }}
                />
              </button>
            </div>
          </div>
        </div>

        <div
          className="lg:sticky lg:top-[84px]"
          style={{ display: 'flex', flexDirection: 'column', gap: 20 }}
        >
          {/* Details content */}
          <div
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--nfcap-border)',
              borderRadius: 'var(--nfcap-radius-lg)',
              boxShadow: 'var(--nfcap-shadow-sm)',
              padding: 22,
            }}
          >
            <div style={{ fontWeight: 600, fontSize: 15, color: 'var(--ink)', marginBottom: 14 }}>
              Details content
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <DetailRow icon="clock" text={`${hours} hours estimated`} />
              <DetailRow icon="clipboard" text={course.category} />
              <DetailRow icon="book" text="English" />
              <DetailRow icon="award" text="Certificate of completion" />
              <DetailRow icon="calendar" text="Self-paced — no due date" />
            </div>
            {/* Mentor stays "Not yet assigned" — no mentor-assignment model exists in
                prisma/schema.prisma (docs/build/LRN01_HOME_DRIFT.md point 1). */}
            <div
              style={{
                marginTop: 18,
                paddingTop: 18,
                borderTop: '1px solid var(--nfcap-border)',
              }}
            >
              <div style={{ fontWeight: 600, fontSize: 15, color: 'var(--ink)', marginBottom: 14 }}>
                Mentor
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: '50%',
                    background: 'var(--surface-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--ink-muted)',
                    flexShrink: 0,
                  }}
                >
                  <Icon name="user" className="h-4.5 w-4.5" />
                </div>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>
                    Your mentor
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>Not yet assigned</div>
                </div>
              </div>
            </div>
          </div>

          {enrolled && weeklySchedule && (
            <ThisWeekPanel
              weeks={weeklySchedule.weeks}
              currentWeekNumber={currentWeekNumber}
              todayWeekdayIndex={weeklySchedule.todayWeekdayIndex}
              actual={currentWeekActual}
              courseId={course.id}
              overallPercent={percent}
            />
          )}

          {/* Self-paced ThisWeekPanel has no overall-% ring (cohort-only design), and courses with
              no LessonScheduleBlock data get no ThisWeekPanel at all — both need this fallback. */}
          {enrolled && (!weeklySchedule || currentWeekNumber === null) && (
            <div
              style={{
                background: 'var(--surface)',
                border: '1px solid var(--nfcap-border)',
                borderRadius: 'var(--nfcap-radius-lg)',
                boxShadow: 'var(--nfcap-shadow-sm)',
                padding: 22,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 600, fontSize: 15, color: 'var(--ink)' }}>
                  Your progress
                </span>
                <span style={{ fontWeight: 600, fontSize: 15, color: 'var(--ink)' }}>
                  {percent}%
                </span>
              </div>
              <div
                style={{
                  height: 6,
                  background: 'var(--nfcap-border)',
                  borderRadius: 'var(--radius-full)',
                  overflow: 'hidden',
                  marginTop: 8,
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${percent}%`,
                    background: 'var(--nfcap-accent)',
                  }}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function DetailRow({ icon, text }: { icon: Parameters<typeof Icon>[0]['name']; text: string }) {
  return (
    <div
      style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, color: 'var(--ink)' }}
    >
      <Icon name={icon} className="h-4 w-4" style={{ color: 'var(--ink-muted)', flexShrink: 0 }} />
      {text}
    </div>
  );
}

/** A section's or lesson's own thumbnail, if the admin set one. */
function ItemThumb({ value, size }: { value: string | null | undefined; size: number }) {
  const background = thumbnailBackground(value);
  if (!background) return null;
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, borderRadius: 8, flexShrink: 0, background }}
    />
  );
}
