'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import { Badge, Button } from '@/components/ui';
import { Icon } from '@/components/icons';
import { cn } from '@/lib/cn';
import { markLessonComplete, recordLessonTime } from '@/lib/actions/progress';
import { flattenLessons } from '@/lib/types';
import type { Course } from '@/lib/types';
import { formatTimeSpent } from '@/lib/format-time-spent';
import { LessonContent } from './LessonContent';
import { LessonFilesList, LessonFilesPanel } from './LessonFilesList';
import { LessonDiscussionPanel } from './LessonDiscussionPanel';
import { LessonAssistant } from './LessonAssistant';
import { lessonTypeLabel } from './lesson-type';

/** LRN04-Player — a discrete screen per lesson (`/learner/courses/[courseId]/learn/[lessonId]`).
 * The board's own sidebar lists Quiz as the last row after every lesson, so it's appended here
 * too rather than left as a lesson-only list. */
export function LessonPlayerView({
  course,
  lessonId,
  completedLessonIds,
  quizPassed,
  lessonTimeSpent,
  isStaff = false,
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
  /** Staff see Hide/Unhide on discussion posts. */
  isStaff?: boolean;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // null = untouched: open on desktop, hidden on narrow screens (CSS `lp-m-closed`).
  const [panelPref, setPanelPref] = useState<boolean | null>(null);
  const panelOpen = panelPref !== false;
  const setPanelOpen = setPanelPref;
  const [tab, setTab] = useState<'Content' | 'Discussion' | 'File'>('Content');
  const currentSectionId = flattenLessons(course).find((f) => f.lesson.id === lessonId)?.sectionId;
  const [openSections, setOpenSections] = useState(
    () => new Set(currentSectionId ? [currentSectionId] : []),
  );
  const toggleSection = (id: string) =>
    setOpenSections((p) => {
      const n = new Set(p);
      if (!n.delete(id)) n.add(id);
      return n;
    });

  const flat = flattenLessons(course);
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
  // Live counter shown in the header: seconds credited since this lesson opened, added to the
  // saved total captured at open (later prop refreshes are ignored so ticks aren't double-counted).
  const [liveTicks, setLiveTicks] = useState(0);
  const [savedAtOpen, setSavedAtOpen] = useState({
    lessonId,
    seconds: lessonTimeSpent?.classroomSeconds ?? 0,
  });
  if (savedAtOpen.lessonId !== lessonId) {
    setSavedAtOpen({ lessonId, seconds: lessonTimeSpent?.classroomSeconds ?? 0 });
    setLiveTicks(0);
  }
  // When the timer paused (last activity + threshold), or null while active; drives the idle overlay.
  const [idleSince, setIdleSince] = useState<number | null>(null);
  // Once idle, the learner has to click Resume; stray mouse moves or keys no longer clear it.
  const idle = useRef(false);
  // A completed lesson stops counting: no ticks, no saved time, no idle overlay.
  const completeRef = useRef(isComplete);
  useEffect(() => {
    completeRef.current = isComplete;
  }, [isComplete]);
  const resume = () => {
    idle.current = false;
    lastActivityAt.current = Date.now();
    setIdleSince(null);
  };
  useEffect(() => {
    idle.current = false;
    lastActivityAt.current = Date.now();
    const markActive = () => {
      if (idle.current) return;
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
      if (document.visibilityState !== 'visible' || idle.current || completeRef.current) return;
      // a playing video counts as activity: someone watching full-screen sends no mouse/keyboard events.
      const videoPlaying = Array.from(document.querySelectorAll('video')).some(
        (v) => !v.paused && !v.ended,
      );
      if (!videoPlaying && Date.now() - lastActivityAt.current >= IDLE_THRESHOLD_MS) {
        idle.current = true;
        setIdleSince(lastActivityAt.current + IDLE_THRESHOLD_MS);
        return;
      }
      unflushed += 1;
      setLiveTicks((t) => t + 1);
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
  const classroomActualSeconds = savedAtOpen.seconds + liveTicks;
  const classroomTargetSeconds = active.lesson.durationMinutes * 60;
  const handsOnActualSeconds = lessonTimeSpent?.handsOnSeconds ?? 0;
  const handsOnTargetSeconds = active.lesson.handsOnMinutes * 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  const clock = (sec: number) =>
    sec >= 3600
      ? `${Math.floor(sec / 3600)}:${pad(Math.floor((sec % 3600) / 60))}:${pad(sec % 60)}`
      : `${pad(Math.floor(sec / 60))}:${pad(sec % 60)}`;
  const estMin = Math.round(classroomTargetSeconds / 60);
  const estLabel =
    estMin >= 60 ? `${Math.floor(estMin / 60)}:${pad(estMin % 60)} hrs` : `${estMin} min`;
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

  const prev = flat[activeIndex - 1];
  const next = flat[activeIndex + 1];
  const go = (id: string) => router.push(`/learner/courses/${course.id}/learn/${id}`);
  const video =
    active.lesson.type === 'video' && active.lesson.blocks[0]?.url ? active.lesson.blocks[0] : null;

  return (
    <div className="lp-root" data-system="learner">
      <div className="lp-card">
        <div className="lp-main">
          <div className="lp-top">
            <Link
              prefetch={false}
              href={`/learner/courses/${course.id}`}
              className="lp-sq"
              aria-label="Back to course"
            >
              <Icon name="chevron-right" className="h-4 w-4 rotate-180" />
            </Link>
            <span className="lp-top-title">{course.title}</span>
            <div className="lp-top-time">
              <div
                className="lp-focus"
                title="Counts automatically while this page is open and you're active. It pauses when you switch tabs or stop moving for a minute."
              >
                <Icon name="clock" className="lp-clock h-6 w-6" />
                <span className="lp-focus-col">
                  <b>{clock(classroomActualSeconds)}</b>
                  <small>Time spent</small>
                </span>
                <span className="lp-focus-div" />
                <span className="lp-focus-col">
                  <b className="lp-est">{estLabel}</b>
                  <small>Est. duration</small>
                </span>
              </div>
              {hasHandsOn && (
                <div
                  className="lp-focus lp-locked"
                  tabIndex={0}
                  aria-describedby="lp-practice-note"
                >
                  <span
                    className={cn('lp-ring', handsOnActualSeconds <= 0 && 'lp-ring-empty')}
                    style={{
                      ['--p' as string]: `${Math.min(100, (handsOnActualSeconds / handsOnTargetSeconds) * 100)}%`,
                    }}
                  />
                  <span className="lp-focus-col">
                    <b>
                      {formatTimeSpent(handsOnActualSeconds)} /{' '}
                      {formatTimeSpent(handsOnTargetSeconds)}
                    </b>
                    <small>In-person · instructor</small>
                  </span>
                  <span aria-hidden>🔒</span>
                  <span role="tooltip" id="lp-practice-note" className="lp-note">
                    Practical work is done in person. Your instructor records it after each session
                    — nothing to do here.
                  </span>
                </div>
              )}
            </div>
            {(!panelOpen || panelPref === null) && (
              <button
                type="button"
                className={cn('lp-reopen', panelPref === null && 'lp-m-only')}
                onClick={() => setPanelOpen(true)}
              >
                Contents
              </button>
            )}
          </div>

          <div className="lp-scroll">
            <div className="lp-col">
              <div className="lp-eyebrow">
                Lesson {activeIndex + 1} of {flat.length} · {lessonTypeLabel[active.lesson.type]}
                {active.lesson.durationMinutes > 0 && <> · {active.lesson.durationMinutes} min</>}
              </div>
              {video ? (
                <>
                  <h1 className="lp-h1">
                    {active.lesson.code && <span className="lp-code">{active.lesson.code}</span>}
                    {active.lesson.title}
                  </h1>
                  <video controls className="lp-video" src={video.url} />
                  {video.content && <p className="lp-desc">{video.content}</p>}
                  {active.lesson.blocks.length > 1 && (
                    <div className="mt-5">
                      <LessonContent
                        lesson={{ ...active.lesson, blocks: active.lesson.blocks.slice(1) }}
                        hideTitle
                      />
                    </div>
                  )}
                </>
              ) : (
                <LessonContent lesson={active.lesson} />
              )}
              <LessonFilesList files={active.lesson.files} />
            </div>
          </div>

          {error && (
            <p className="lp-error" role="alert">
              {error}
            </p>
          )}

          <div className="lp-foot">
            <span className="lp-issue">Have an issue with this content?</span>
            <div className="lp-actions">
              <Button
                variant="outline"
                size="sm"
                disabled={!prev}
                onClick={() => prev && go(prev.lesson.id)}
              >
                Back
              </Button>
              {isComplete ? (
                <Badge tone="success">
                  <Icon name="check" className="h-3 w-3" />
                  Completed
                </Badge>
              ) : (
                <Button size="sm" variant="outline" onClick={handleMarkComplete}>
                  <Icon name="check" className="h-4 w-4" />
                  Mark complete
                </Button>
              )}
              {next ? (
                <Button size="sm" onClick={() => go(next.lesson.id)}>
                  Next lesson
                </Button>
              ) : (
                isComplete &&
                allLessonsComplete && (
                  <Button
                    size="sm"
                    onClick={() => router.push(`/learner/courses/${course.id}/quiz`)}
                  >
                    Start Quiz
                  </Button>
                )
              )}
            </div>
          </div>
        </div>

        {idleSince !== null && (
          <IdleOverlay
            since={idleSince}
            timeLabel={classroomActualSeconds}
            estLabel={estLabel}
            clock={clock}
            onResume={resume}
          />
        )}

        {panelOpen && (
          <aside className={cn('lp-panel', panelPref === null && 'lp-m-closed')}>
            <button
              type="button"
              className="lp-x"
              onClick={() => setPanelOpen(false)}
              aria-label="Close contents"
            >
              <Icon name="x" className="h-3.5 w-3.5" />
            </button>
            <div className="lp-tabs" role="tablist">
              {(['Content', 'Discussion', 'File'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  className={cn(tab === t && 'on')}
                  onClick={() => setTab(t)}
                >
                  {t}
                </button>
              ))}
            </div>

            {tab === 'Content' ? (
              <div className="lp-list">
                {course.sections.map((section) => {
                  const done = section.lessons.filter((l) =>
                    completedLessonIds.includes(l.id),
                  ).length;
                  const state =
                    done === section.lessons.length && done > 0
                      ? 'done'
                      : done > 0
                        ? 'prog'
                        : 'none';
                  const open = openSections.has(section.id);
                  return (
                    <div key={section.id}>
                      <button
                        type="button"
                        className={cn('lp-row', open && 'open')}
                        onClick={() => toggleSection(section.id)}
                        aria-expanded={open}
                      >
                        <Icon name="chevron-down" className="lp-chev" />
                        <StatusRing state={state} />
                        <span className="lp-tx">{section.title}</span>
                      </button>
                      {open &&
                        section.lessons.map((l) => (
                          <button
                            key={l.id}
                            type="button"
                            className={cn('lp-kid', l.id === lessonId && 'cur')}
                            onClick={() => go(l.id)}
                          >
                            {completedLessonIds.includes(l.id) && (
                              <Icon name="check" className="lp-ck" />
                            )}
                            {l.title}
                          </button>
                        ))}
                    </div>
                  );
                })}
                <button
                  type="button"
                  className="lp-row"
                  onClick={() => router.push(`/learner/courses/${course.id}/quiz`)}
                >
                  <Icon name="clipboard" className="lp-ico" />
                  <StatusRing state={quizPassed ? 'done' : 'none'} />
                  <span className="lp-tx">Quiz</span>
                </button>
              </div>
            ) : tab === 'File' ? (
              <LessonFilesPanel files={active.lesson.files} />
            ) : (
              <LessonDiscussionPanel key={lessonId} lessonId={lessonId} isStaff={isStaff} />
            )}
          </aside>
        )}
      </div>
      {/* The widget is position:fixed above the whole player, so the idle overlay (inside the card) never reaches it; lock it the same way. */}
      <div className="lp-ai" inert={idleSince !== null} style={{ display: 'contents' }}>
        <LessonAssistant key={lessonId} courseId={course.id} lessonId={lessonId} />
      </div>
    </div>
  );
}

// Own component so the per-second idle counter doesn't re-render the whole player.
function IdleOverlay({
  since,
  timeLabel,
  estLabel,
  clock,
  onResume,
}: {
  since: number;
  timeLabel: number;
  estLabel: string;
  clock: (sec: number) => string;
  onResume: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="lp-idle" role="status" aria-live="polite">
      <div className="lp-idle-pill">
        <Icon name="clock" className="lp-clock h-10 w-10" />
        <span className="lp-idle-col">
          <b>{clock(timeLabel)}</b>
          <small>Time spent</small>
        </span>
        <span className="lp-idle-div" />
        <span className="lp-idle-col">
          <b className="lp-idle-est">{estLabel}</b>
          <small>Est. duration</small>
        </span>
        <span className="lp-idle-div" />
        <span className="lp-idle-col lp-idle-paused">
          <b>You&apos;re idle</b>
          <small>Timer paused · idle {clock(Math.max(0, Math.floor((now - since) / 1000)))}</small>
        </span>
      </div>
      <Button autoFocus onClick={onResume}>
        Resume
      </Button>
      <p className="lp-idle-hint">Click Resume to restart the timer</p>
    </div>
  );
}

function StatusRing({ state }: { state: 'done' | 'prog' | 'none' }) {
  if (state === 'done')
    return (
      <svg width="20" height="20" viewBox="0 0 20 20" aria-label="Complete">
        <circle cx="10" cy="10" r="10" fill="var(--status-complete)" />
        <path
          d="M5.8 10.4l2.8 2.8 5.6-5.8"
          stroke="#fff"
          strokeWidth="1.8"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-label={state === 'prog' ? 'In progress' : 'Not started'}
    >
      <circle cx="10" cy="10" r="8.25" stroke="#d3d7dc" strokeWidth="1.5" />
      {state === 'prog' && (
        <path
          d="M10 1.75A8.25 8.25 0 0 1 18.25 10"
          stroke="var(--status-complete)"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}
