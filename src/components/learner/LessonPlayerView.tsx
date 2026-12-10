'use client';

import { useEffect, useRef, useState, useTransition, type CSSProperties } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import { Badge, Button } from '@/components/ui';
import { Icon } from '@/components/icons';
import { cn } from '@/lib/cn';
import { markLessonComplete, recordHandsOnMinutes, recordLessonTime } from '@/lib/actions/progress';
import { courseDurationMinutes, flattenLessons } from '@/lib/types';
import type { Course } from '@/lib/types';
import { formatTimeSpent } from '@/lib/format-time-spent';
import { LessonContent } from './LessonContent';

const HANDS_ON_STEP_MINUTES = 5;
const HANDS_ON_MAX_MINUTES = 480;

function stepperButtonStyle(side: 'left' | 'right'): CSSProperties {
  return {
    width: 26,
    height: 26,
    border: '1px solid var(--nfcap-border)',
    background: 'var(--surface)',
    color: 'var(--ink)',
    fontSize: 14,
    cursor: 'pointer',
    borderRadius: side === 'left' ? '6px 0 0 6px' : '0 6px 6px 0',
  };
}

const stepperValueStyle: CSSProperties = {
  width: 40,
  height: 26,
  borderTop: '1px solid var(--nfcap-border)',
  borderBottom: '1px solid var(--nfcap-border)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: 12.5,
  fontWeight: 600,
  fontVariantNumeric: 'tabular-nums',
};

/** LRN04-Player — a discrete screen per lesson (`/learner/courses/[courseId]/learn/[lessonId]`).
 * The board's own sidebar lists Quiz as the last row after every lesson, so it's appended here
 * too rather than left as a lesson-only list. */
export function LessonPlayerView({
  course,
  lessonId,
  completedLessonIds,
  quizPassed,
  lessonTimeSpent,
}: {
  course: Course;
  lessonId: string;
  completedLessonIds: string[];
  quizPassed: boolean;
  /** Course-level total, same figure CourseOverviewView/MyLearningView show — not specific to
   * this one lesson. */
  courseTimeSpentSeconds: number;
  /** This lesson's own actual time, classroom (heartbeat) and hands-on (manual entry) split. */
  lessonTimeSpent?: { classroomSeconds: number; handsOnSeconds: number };
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [handsOnMinutesValue, setHandsOnMinutesValue] = useState(0);
  const [loggingHandsOn, setLoggingHandsOn] = useState(false);
  // Resets the stepper when the lesson changes, during render rather than in an effect —
  // react-hooks/set-state-in-effect flags a synchronous setState at the top of an effect body;
  // this is React's documented pattern for "adjust state when a prop changes" instead
  // (https://react.dev/learn/you-might-not-need-an-effect).
  const [prevLessonId, setPrevLessonId] = useState(lessonId);
  if (lessonId !== prevLessonId) {
    setPrevLessonId(lessonId);
    setHandsOnMinutesValue(0);
  }

  const flat = flattenLessons(course);
  const lessonsTargetMinutes = courseDurationMinutes(course);
  const activeIndex = flat.findIndex((f) => f.lesson.id === lessonId);
  const active = flat[activeIndex];
  const isComplete = active ? completedLessonIds.includes(active.lesson.id) : false;
  const allLessonsComplete =
    flat.length > 0 && flat.every((f) => completedLessonIds.includes(f.lesson.id));

  // shortcut: credits a flat 1s per tick when the tab is visible and the learner has been
  // active within the last 60s, not exact elapsed time since the previous tick — a tab that
  // goes hidden or idle mid-tick loses that partial second. Good enough for engagement
  // analytics; switch to Page Visibility start/stop timestamps if exact totals become a
  // requirement. Pauses silently while idle; the classroom rail below reflects the saved total
  // once the next heartbeat/refresh lands, not this tick-by-tick counter.
  const lastActivityAt = useRef(0);
  useEffect(() => {
    lastActivityAt.current = Date.now();
    const markActive = () => {
      lastActivityAt.current = Date.now();
    };
    const events = ['mousemove', 'keydown', 'scroll', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, markActive));

    const HEARTBEAT_SECONDS = 30;
    const IDLE_THRESHOLD_MS = 60_000;
    let unflushed = 0;
    const flush = () => {
      if (unflushed === 0) return;
      recordLessonTime(course.id, lessonId, unflushed).catch(() => {});
      unflushed = 0;
    };
    const interval = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastActivityAt.current >= IDLE_THRESHOLD_MS) return;
      unflushed += 1;
      if (unflushed >= HEARTBEAT_SECONDS) flush();
    }, 1000);
    // leaving the lesson (tab hidden/closed, or this component unmounting because the learner
    // navigated to a different lesson) must flush whatever's piled up, not just the 30s timer —
    // otherwise up to 29s of real watch time is silently dropped on every navigation.
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', flush);
    return () => {
      flush();
      clearInterval(interval);
      events.forEach((e) => window.removeEventListener(e, markActive));
      document.removeEventListener('visibilitychange', flush);
      window.removeEventListener('pagehide', flush);
    };
  }, [course.id, lessonId]);

  if (!active) return null;

  const hasHandsOn = active.lesson.handsOnMinutes > 0;
  const classroomActualSeconds = lessonTimeSpent?.classroomSeconds ?? 0;
  const classroomTargetSeconds = active.lesson.durationMinutes * 60;
  const classroomPct =
    classroomTargetSeconds > 0
      ? Math.min(100, (classroomActualSeconds / classroomTargetSeconds) * 100)
      : 0;
  const handsOnActualSeconds = lessonTimeSpent?.handsOnSeconds ?? 0;
  const handsOnTargetSeconds = active.lesson.handsOnMinutes * 60;
  const handsOnPct =
    handsOnTargetSeconds > 0 ? Math.min(100, (handsOnActualSeconds / handsOnTargetSeconds) * 100) : 0;

  function handleMarkComplete() {
    setError(null);
    startTransition(async () => {
      const result = await markLessonComplete(course.id, active.lesson.id);
      if (result.ok) {
        toast.success('Lesson marked complete');
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  function handleLogHandsOn() {
    setError(null);
    setLoggingHandsOn(true);
    startTransition(async () => {
      const result = await recordHandsOnMinutes(course.id, active.lesson.id, handsOnMinutesValue);
      setLoggingHandsOn(false);
      if (result.ok) {
        toast.success('Hands-on time logged');
        setHandsOnMinutesValue(0);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  const prev = flat[activeIndex - 1];
  const next = flat[activeIndex + 1];

  return (
    <div className="flex flex-col items-stretch gap-6 lg:flex-row lg:items-start lg:gap-6">
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
          <Link prefetch={false} href={`/learner/courses/${course.id}`} style={{ color: 'var(--ink-muted)' }}>
            {course.title}
          </Link>{' '}
          <span style={{ margin: '0 6px' }}>›</span> Lesson {activeIndex + 1} of {flat.length}
        </div>

        {/* LRN04-Player puts a video lesson's player first, then its title/description in a
            separate card below — the opposite order from LessonContent's generic reading layout
            (badge+title, then blocks), which still applies as-is to non-video lesson types. */}
        {active.lesson.type === 'video' && active.lesson.blocks[0]?.url ? (
          <>
            <div
              style={{
                position: 'relative',
                borderRadius: 'var(--nfcap-radius-lg)',
                overflow: 'hidden',
                aspectRatio: '16 / 9',
                boxShadow: 'var(--nfcap-shadow-md)',
              }}
            >
              <video
                controls
                className="h-full w-full"
                style={{ display: 'block', background: '#000' }}
                src={active.lesson.blocks[0].url}
              />
            </div>
            <div
              style={{
                background: 'var(--surface)',
                border: '1px solid var(--nfcap-border)',
                borderRadius: 'var(--nfcap-radius-lg)',
                padding: 24,
              }}
            >
              <div style={{ fontSize: 19, fontWeight: 600, marginBottom: 8, color: 'var(--ink)' }}>
                {active.lesson.code && (
                  <span style={{ marginRight: 8, fontWeight: 400, color: 'var(--ink-muted)' }}>
                    {active.lesson.code}
                  </span>
                )}
                {active.lesson.title}
              </div>
              {active.lesson.blocks[0].content && (
                <div style={{ fontSize: 14, color: 'var(--ink-muted)', lineHeight: 1.6 }}>
                  {active.lesson.blocks[0].content}
                </div>
              )}
            </div>
          </>
        ) : (
          <LessonContent lesson={active.lesson} />
        )}

        <div>
          <div
            style={{
              display: 'flex',
              height: 10,
              borderRadius: 999,
              overflow: 'hidden',
              background: 'var(--nfcap-border)',
              width: '100%',
            }}
          >
            <div
              style={{ height: '100%', background: 'var(--nfcap-accent)', width: `${classroomPct}%` }}
            />
            {hasHandsOn && (
              <div style={{ height: '100%', background: '#b4852b', width: `${handsOnPct}%` }} />
            )}
          </div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 8,
              marginTop: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--ink-muted)' }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--nfcap-accent)', flexShrink: 0 }} />
              Classroom{' '}
              <b style={{ color: 'var(--ink)', fontWeight: 600 }}>
                {formatTimeSpent(classroomActualSeconds)}
              </b>{' '}
              of {formatTimeSpent(classroomTargetSeconds)}
            </div>
            {hasHandsOn && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--ink-muted)' }}>
                <span style={{ width: 8, height: 8, borderRadius: 2, background: '#b4852b', flexShrink: 0 }} />
                Hands-on{' '}
                <b style={{ color: 'var(--ink)', fontWeight: 600 }}>
                  {formatTimeSpent(handsOnActualSeconds)}
                </b>{' '}
                of {formatTimeSpent(handsOnTargetSeconds)}
              </div>
            )}
          </div>

          {hasHandsOn && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                marginTop: 12,
                fontSize: 12.5,
                color: 'var(--ink-muted)',
                flexWrap: 'wrap',
              }}
            >
              Log hands-on time
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <button
                  type="button"
                  onClick={() => setHandsOnMinutesValue((v) => Math.max(0, v - HANDS_ON_STEP_MINUTES))}
                  style={stepperButtonStyle('left')}
                >
                  –
                </button>
                <div style={stepperValueStyle}>{handsOnMinutesValue}</div>
                <button
                  type="button"
                  onClick={() =>
                    setHandsOnMinutesValue((v) => Math.min(HANDS_ON_MAX_MINUTES, v + HANDS_ON_STEP_MINUTES))
                  }
                  style={stepperButtonStyle('right')}
                >
                  +
                </button>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={handsOnMinutesValue === 0 || loggingHandsOn}
                onClick={handleLogHandsOn}
              >
                Apply
              </Button>
            </div>
          )}
        </div>

        {error && (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--status-problem)' }} role="alert">
            {error}
          </p>
        )}

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            borderTop: '1px solid var(--nfcap-border)',
            paddingTop: 20,
          }}
        >
          <Button
            variant="outline"
            size="sm"
            disabled={!prev}
            onClick={() =>
              prev && router.push(`/learner/courses/${course.id}/learn/${prev.lesson.id}`)
            }
          >
            Previous lesson
          </Button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {isComplete ? (
              <Badge tone="success">
                <Icon name="check" className="h-3 w-3" />
                Completed
              </Badge>
            ) : (
              <Button size="sm" onClick={handleMarkComplete}>
                <Icon name="check" className="h-4 w-4" />
                Mark as Complete
              </Button>
            )}

            {next ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => router.push(`/learner/courses/${course.id}/learn/${next.lesson.id}`)}
              >
                Next lesson
                <Icon name="arrow-right" className="h-4 w-4" />
              </Button>
            ) : (
              isComplete &&
              allLessonsComplete && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => router.push(`/learner/courses/${course.id}/quiz`)}
                >
                  Start Quiz
                  <Icon name="arrow-right" className="h-4 w-4" />
                </Button>
              )
            )}
          </div>
        </div>
      </div>

      <div
        className="w-full lg:sticky lg:top-[84px] lg:w-[300px] lg:shrink-0"
        style={{
          background: 'var(--surface)',
          border: '1px solid var(--nfcap-border)',
          borderRadius: 'var(--nfcap-radius-lg)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: '16px 18px',
            borderBottom: '1px solid var(--nfcap-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <span style={{ fontWeight: 600, fontSize: 14, color: 'var(--ink)' }}>Lessons</span>
          {lessonsTargetMinutes > 0 && (
            <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
              {lessonsTargetMinutes} min target
            </span>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', padding: 8 }}>
          {flat.map((f) => {
            const complete = completedLessonIds.includes(f.lesson.id);
            const isActive = f.lesson.id === lessonId;
            return (
              <button
                key={f.lesson.id}
                type="button"
                onClick={() => router.push(`/learner/courses/${course.id}/learn/${f.lesson.id}`)}
                className={cn('lrn-player-row', isActive && 'on')}
              >
                {complete ? (
                  <Icon
                    name="check"
                    className="h-3.5 w-3.5"
                    style={{ color: 'var(--status-complete)' }}
                  />
                ) : (
                  <span style={{ fontSize: 12, width: 14, textAlign: 'center' }}>
                    {f.index + 1}
                  </span>
                )}
                <span style={{ flex: 1, textAlign: 'left' }}>{f.lesson.title}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => router.push(`/learner/courses/${course.id}/quiz`)}
            className="lrn-player-row"
          >
            {quizPassed ? (
              <Icon
                name="check"
                className="h-3.5 w-3.5"
                style={{ color: 'var(--status-complete)' }}
              />
            ) : (
              <Icon name="clipboard" className="h-3.5 w-3.5" />
            )}
            <span style={{ flex: 1, textAlign: 'left' }}>Quiz</span>
          </button>
        </div>
      </div>
    </div>
  );
}
