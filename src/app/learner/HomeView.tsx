'use client';

import { Suspense, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { courseImage } from '@/lib/course-thumbnails';
import Link from 'next/link';
import { toast } from 'sonner';
import { Button, Badge } from '@/components/ui';
import { Icon } from '@/components/icons';
import { EmptyState } from '@/components/learner/EmptyState';
import { AnnouncementBanner } from '@/components/AnnouncementBanner';
import { getCertificatePdfBase64 } from '@/lib/actions/credentials';
import { downloadBase64File } from '@/lib/download';
import { courseLessonCount, courseDurationMinutes, flattenLessons } from '@/lib/types';
import type { AdminCourse } from '@/lib/data/courses';
import type { CourseProgress } from '@/lib/data/progress';
import type { Credential } from '@/lib/data/credentials';
import type { Announcement } from '@/lib/data/announcements';
import type { CohortDeadlineForLearner } from '@/lib/data/cohorts';
import { acknowledgeCohortDeadline } from '@/lib/actions/cohorts';
import { ContinueLearningCard } from '@/components/learner/ContinueLearningCard';
import { WioaHomeBanners, WioaStatusPanel, WioaStatusPanelSkeleton } from './WioaHomeSlots';
import type { WioaHomeData } from './wioa-home-data';

// Only 3 real trade photos exist for this retrofit (pulled from the design canvas); cycle
// through them for module cards rather than inventing per-course imagery.
const MODULE_PHOTOS = [
  '/images/learner/safety-tools.jpg',
  '/images/learner/flooring-fundamentals.jpg',
  '/images/learner/tile-installation.jpg',
];

function timeOfDayGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

// Pinned to 'en-US' — see admin/cohorts/CohortsView.tsx's formatDate: the environment's default
// locale can differ between server and browser, causing a real SSR/hydration mismatch.
function formatCohortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function HomeView({
  allCourses,
  pathway,
  progressMap,
  unlockedCourseSlugs,
  credentials,
  wioaDataPromise,
  announcements,
  cohortDeadlines,
  firstName,
}: {
  allCourses: AdminCourse[];
  pathway: AdminCourse[];
  progressMap: Record<string, CourseProgress>;
  unlockedCourseSlugs: string[];
  credentials: Credential[];
  /** Unresolved — deliberately not awaited by `src/app/learner/page.tsx`, so the fast data above
   * can paint immediately while `WioaHomeBanners`/`WioaStatusPanel` below suspend on this
   * independently via React's `use()`. See `src/app/learner/wioa-home-data.ts`. */
  wioaDataPromise: Promise<WioaHomeData | null>;
  announcements: Announcement[];
  cohortDeadlines: CohortDeadlineForLearner[];
  firstName: string;
}) {
  const router = useRouter();
  const [downloadingCertId, setDownloadingCertId] = useState<string | null>(null);
  const [, startDownload] = useTransition();
  const [ackPendingId, setAckPendingId] = useState<string | null>(null);
  const [, startAck] = useTransition();

  function acknowledgeDeadline(deadlineId: string) {
    setAckPendingId(deadlineId);
    startAck(async () => {
      try {
        await acknowledgeCohortDeadline(deadlineId);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Could not acknowledge this deadline.');
      } finally {
        setAckPendingId(null);
      }
    });
  }

  function downloadCertificatePdf(rawId: string) {
    setDownloadingCertId(rawId);
    startDownload(async () => {
      try {
        const { base64, filename } = await getCertificatePdfBase64(rawId);
        downloadBase64File(base64, filename, 'application/pdf');
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Could not download the certificate.');
      } finally {
        setDownloadingCertId(null);
      }
    });
  }

  const enrolledCourses = allCourses
    .filter((c) => c.published && progressMap[c.id]?.enrolled)
    .sort((a, b) => a.pathwayOrder - b.pathwayOrder);

  // Same rule as CourseOverviewView's gate on `/learner/courses/[courseId]`: a restricted course
  // the learner isn't unlocked for must not surface as an actionable card here, even if a stale
  // Enrollment row makes it pass the `enrolled` filter above — otherwise Home offers a "Continue"
  // CTA that the course page itself refuses.
  const accessibleEnrolledCourses = enrolledCourses.filter(
    (c) => c.access !== 'restricted' || unlockedCourseSlugs.includes(c.id),
  );

  // Every enrolled course's next incomplete lesson, in pathway order — the first becomes the
  // Continue-Learning hero, the second (if any) the "Up next" row below it.
  const upcomingItems = accessibleEnrolledCourses
    .map((course) => {
      const flat = flattenLessons(course);
      const completedLessonIds = progressMap[course.id]?.completedLessonIds ?? [];
      const nextLesson = flat.find((f) => !completedLessonIds.includes(f.lesson.id));
      return nextLesson
        ? { course, nextLesson, remaining: flat.length - completedLessonIds.length }
        : null;
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
  const nextUp = upcomingItems[0] ?? null;
  const upNext = upcomingItems[1] ?? null;

  const completedModules = pathway.filter((c) => !!progressMap[c.id]?.certificateId).length;
  const pathwayPercent =
    pathway.length > 0 ? Math.round((completedModules / pathway.length) * 100) : 0;
  const quizScores = enrolledCourses
    .map((c) => progressMap[c.id]?.quizAttempt?.scorePercent)
    .filter((v): v is number => typeof v === 'number');
  const avgQuizScore =
    quizScores.length > 0
      ? Math.round(quizScores.reduce((a, b) => a + b, 0) / quizScores.length)
      : null;

  // Greeting-row stat rings (ui-ux-pro-max: a proportion reads faster as a filled ring than a
  // fraction/percent string) — only for the two ratio-based stats. Certificates earned is a
  // count, not a ratio, so it keeps a plain icon badge instead of a ring with no real "fill"
  // meaning (see temp_ss/mockups/lrn01-home-stat-tiles-compare.html, Option A).
  const STAT_RING_RADIUS = 16;
  const STAT_RING_CIRCUMFERENCE = 2 * Math.PI * STAT_RING_RADIUS;
  function statRing(percent: number) {
    const clamped = Math.max(0, Math.min(100, percent));
    const offset = STAT_RING_CIRCUMFERENCE * (1 - clamped / 100);
    return (
      <svg width="30" height="30" viewBox="0 0 40 40" aria-hidden="true">
        <circle
          cx="20"
          cy="20"
          r={STAT_RING_RADIUS}
          fill="none"
          stroke="var(--nfcap-border)"
          strokeWidth="5"
        />
        <circle
          cx="20"
          cy="20"
          r={STAT_RING_RADIUS}
          fill="none"
          stroke="var(--nfcap-accent)"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={STAT_RING_CIRCUMFERENCE}
          strokeDashoffset={offset}
          transform="rotate(-90 20 20)"
        />
      </svg>
    );
  }

  // "Needs a practical evidence submission": finished every lesson and passed the quiz, but
  // hasn't submitted evidence yet, or a prior submission was rejected.
  const evidenceTaskCourse = accessibleEnrolledCourses.find((course) => {
    const progress = progressMap[course.id];
    if (!progress) return false;
    if (progress.evidence?.status === 'rejected') return true;
    const total = courseLessonCount(course);
    const allLessonsDone = total > 0 && progress.completedLessonIds.length === total;
    return allLessonsDone && progress.quizAttempt?.passed && !progress.evidence;
  });

  // Pending-review queue (board's "To be reviewed" panel) — real pending EvidenceSubmissions
  // only. There is no "pending quiz review" concept in the schema (quizzes are auto-graded), so
  // unlike the board's own example row, that item type is left out rather than invented.
  const reviewItems = accessibleEnrolledCourses.filter(
    (course) => progressMap[course.id]?.evidence?.status === 'pending',
  );

  // Course Catalog discovery shelf — published courses this learner isn't enrolled in yet.
  const discoveryCourses = pathway.filter((c) => !progressMap[c.id]?.enrolled).slice(0, 3);

  // "Most viewed contents" — share of this learner's total logged time (LessonTimeSpent +
  // Admin-marked hands-on minutes) per course, same data the weekly-hours feature tracks. Shown
  // as % of total time, not % course completion.
  const mostViewed = enrolledCourses
    .map((course) => {
      const progress = progressMap[course.id];
      const seconds = (progress?.timeSpentSeconds ?? 0) + (progress?.handsOnSecondsSpent ?? 0);
      return { course, seconds };
    })
    .filter((c) => c.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds);
  const mostViewedTotalSeconds = mostViewed.reduce((sum, c) => sum + c.seconds, 0);
  const topViewed = mostViewed.slice(0, 2);
  const otherViewedSeconds = mostViewed.slice(2).reduce((sum, c) => sum + c.seconds, 0);

  // Portfolio-evidence preview (board shows individual Met evidence pieces, not certificates) —
  // flatten each credential's per-criterion captures; legacy (pre-per-criterion) credentials fall
  // back to their one description, same pattern PortfolioView already uses.
  const evidencePieces = credentials
    .flatMap((credential) =>
      credential.criteria.length > 0
        ? credential.criteria.map((criterion) => ({
            key: criterion.criterionAssessmentId,
            title: criterion.title,
            courseTitle: credential.course.title,
          }))
        : [
            {
              key: credential.certificateId,
              title: credential.evidence.description,
              courseTitle: credential.course.title,
            },
          ],
    )
    .slice(-3)
    .reverse();

  const sidebarCertificates = credentials.slice(-3).reverse();

  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={null}>
        <WioaHomeBanners promise={wioaDataPromise} />
      </Suspense>

      <div className="greet-row">
        <div>
          {/* suppressHydrationWarning: see the matching comment in
              src/app/admin/DashboardView.tsx — server vs. browser local-hour differences can
              flip this text across SSR/hydration and throw React error #418, which forces a
              full client re-render of the page. The text itself is cosmetic and safe to let
              differ for one render. */}
          <p className="greet-h1" suppressHydrationWarning>
            {timeOfDayGreeting()}, {firstName} <span aria-hidden="true">👋</span>
          </p>
          <p className="greet-sub">
            Welcome back — keep going on your {pathway[0]?.category ?? 'training'}.
          </p>
        </div>
        <div className="stat-row">
          <div className="stat-tile">
            {statRing(pathwayPercent)}
            <div>
              <div className="n">
                {completedModules} / {pathway.length}
              </div>
              <div className="l">Modules completed</div>
            </div>
          </div>
          <div className="stat-tile">
            <span className="ic achievement">
              <Icon name="award" className="h-4 w-4" />
            </span>
            <div>
              <div className="n">{credentials.length}</div>
              <div className="l">Certificates earned</div>
            </div>
          </div>
          <div className="stat-tile">
            {statRing(avgQuizScore ?? 0)}
            <div>
              <div className="n">{avgQuizScore !== null ? `${avgQuizScore}%` : '—'}</div>
              <div className="l">Avg. quiz score</div>
            </div>
          </div>
        </div>
      </div>

      <div className="body-grid">
        <div className="flex flex-col gap-7">
          <AnnouncementBanner announcements={announcements} />

          {nextUp && (
            <div>
              <div className="sec-head">
                <div className="left">
                  <Icon name="play" className="h-3.5 w-3.5" />
                  <span>Continue</span>
                </div>
                <Link prefetch={false} href="/learner/my-learning">
                  View all
                </Link>
              </div>
              {(() => {
                const sortedPathway = [...pathway].sort((a, b) => a.pathwayOrder - b.pathwayOrder);
                const advanceCourse =
                  sortedPathway[sortedPathway.findIndex((c) => c.id === nextUp.course.id) + 1];
                return (
                  <ContinueLearningCard
                    course={nextUp.course}
                    progress={progressMap[nextUp.course.id]}
                    photoSrc="/images/learner/tile-installation.jpg"
                    advanceCourse={advanceCourse}
                  />
                );
              })()}

              {upNext && (
                <>
                  <p className="lrn-upnext-label" style={{ marginTop: 16 }}>
                    Up next
                  </p>
                  <div className="continue-list" style={{ marginBottom: 0 }}>
                    <div className="continue-row">
                      <Image
                        {...courseImage(upNext.course, MODULE_PHOTOS[0])}
                        alt=""
                        width={52}
                        height={38}
                        className="continue-thumb"
                      />
                      <div>
                        <div className="continue-tag">
                          <span className="ic">
                            <Icon name="book" className="h-2.5 w-2.5" />
                          </span>
                          Course
                        </div>
                        <p className="continue-lesson">{upNext.nextLesson.lesson.title}</p>
                      </div>
                      <div className="continue-cell">
                        <span className="lbl">Content</span>
                        <span className="val">{upNext.remaining} lessons</span>
                      </div>
                      <div className="continue-cell">
                        <span className="lbl">Completion</span>
                        <span className="val">not started</span>
                      </div>
                      <button
                        type="button"
                        className="continue-btn"
                        onClick={() => router.push(`/learner/courses/${upNext.course.id}`)}
                      >
                        Start
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {!nextUp && (
            <div>
              <EmptyState
                illustration="/images/empty/my-learning.svg"
                title={
                  enrolledCourses.length > 0
                    ? "You've completed every enrolled course."
                    : "You're not enrolled in any training yet."
                }
                description="Browse the Course Catalog to find your next apprenticeship module."
                actions={
                  <Button onClick={() => router.push('/learner/explore')}>
                    Browse Course Catalog
                  </Button>
                }
              />
            </div>
          )}

          {pathway.length > 0 && (
            <div>
              <div className="sec-head">
                <div className="left">
                  <Icon name="compass" className="h-3.5 w-3.5" />
                  <span>Course Catalog</span>
                </div>
                <Link prefetch={false} href="/learner/explore">
                  View all
                </Link>
              </div>
              {discoveryCourses.length === 0 && (
                <div
                  style={{
                    background: 'var(--surface)',
                    border: '1px solid var(--nfcap-border)',
                    borderRadius: 'var(--nfcap-radius-lg)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      height: 100,
                      background: 'var(--surface-muted)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- decorative unDraw SVG; next/image needs dangerouslyAllowSVG for local svg optimization, not worth it for a static illustration */}
                    <img
                      src="/images/empty/my-learning.svg"
                      alt=""
                      width={120}
                      height={72}
                      style={{ height: 72, width: 'auto' }}
                    />
                  </div>
                  <div
                    style={{
                      padding: '12px 14px',
                      fontSize: 13,
                      color: 'var(--ink-muted)',
                      textAlign: 'center',
                    }}
                  >
                    You&apos;re enrolled in every available course — check back later for new
                    additions.
                  </div>
                </div>
              )}
              {discoveryCourses.length > 0 && (
                <div className="catalog-grid" style={{ marginBottom: 0 }}>
                  {discoveryCourses.map((course, index) => {
                    const unlocked = unlockedCourseSlugs.includes(course.id);
                    const canSelfEnroll = course.access === 'open' || unlocked;
                    const hours = Math.round((courseDurationMinutes(course) / 60) * 10) / 10;
                    return (
                      <div className="catalog-card" key={course.id}>
                        <div className="catalog-thumb-wrap">
                          <Image
                            {...courseImage(course, MODULE_PHOTOS[index % MODULE_PHOTOS.length])}
                            alt=""
                            width={400}
                            height={128}
                          />
                          <span className="catalog-lvl">{courseLessonCount(course)} lessons</span>
                        </div>
                        <div className="catalog-body">
                          <div className="catalog-tag">
                            <span className="ic">
                              <Icon name="book" className="h-2.5 w-2.5" />
                            </span>
                            Course
                          </div>
                          <div className="catalog-title">{course.title}</div>
                          <div className="catalog-pills">
                            <span className="catalog-pill">{hours}h</span>
                          </div>
                          <div className="catalog-foot">
                            <span className="catalog-status">Not Started</span>
                            {canSelfEnroll ? (
                              <button
                                type="button"
                                className="catalog-enroll"
                                onClick={() => router.push(`/learner/courses/${course.id}`)}
                              >
                                Enroll
                              </button>
                            ) : (
                              <button type="button" className="catalog-enroll" disabled>
                                Assigned by NFCAP
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {mostViewedTotalSeconds > 0 && (
            <div>
              <div className="sec-head">
                <div className="left">
                  <Icon name="clock" className="h-3.5 w-3.5" />
                  <span>Most viewed contents</span>
                </div>
              </div>
              <div
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--nfcap-border)',
                  borderRadius: 'var(--nfcap-radius-lg)',
                  overflow: 'hidden',
                }}
              >
                {topViewed.map(({ course, seconds }) => {
                  const percent = Math.round((seconds / mostViewedTotalSeconds) * 100);
                  const hours = Math.round(seconds / 3600);
                  return (
                    <button
                      key={course.id}
                      type="button"
                      onClick={() => router.push(`/learner/courses/${course.id}`)}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 16,
                        padding: '14px 16px',
                        border: 'none',
                        borderBottom: '1px solid var(--nfcap-border)',
                        background: 'none',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        <span
                          className="lrn-icon-tile"
                          style={{
                            background: '#eff6ff',
                            color: 'var(--nfcap-accent)',
                            width: 28,
                            height: 28,
                          }}
                        >
                          <Icon name="book" className="h-3.5 w-3.5" />
                        </span>
                        <span
                          style={{
                            fontSize: 13.5,
                            fontWeight: 600,
                            color: 'var(--ink)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {course.title}
                        </span>
                        <Badge tone="neutral" style={{ flexShrink: 0 }}>
                          Course
                        </Badge>
                      </div>
                      <span
                        style={{
                          flexShrink: 0,
                          fontSize: 12.5,
                          fontWeight: 600,
                          color: '#166534',
                          background: '#f0fdf4',
                          border: '1px solid #bbf7d0',
                          borderRadius: 999,
                          padding: '4px 12px',
                        }}
                      >
                        {percent}% ({hours} hrs)
                      </span>
                    </button>
                  );
                })}
                {otherViewedSeconds > 0 && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '14px 16px',
                    }}
                  >
                    <span style={{ fontSize: 13.5, color: 'var(--ink-muted)' }}>Other courses</span>
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink-muted)' }}>
                      {Math.round((otherViewedSeconds / mostViewedTotalSeconds) * 100)}% (
                      {Math.round(otherViewedSeconds / 3600)} hrs)
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {evidencePieces.length > 0 && (
            <div>
              <div className="sec-head">
                <div className="left">
                  <Icon name="briefcase" className="h-3.5 w-3.5" />
                  <span>Portfolio</span>
                </div>
                <Link prefetch={false} href="/learner/portfolio">
                  View all
                </Link>
              </div>
              <div className="lrn-pcard-grid">
                {evidencePieces.map((piece, index) => (
                  <div className="lrn-pcard" key={piece.key}>
                    <Image
                      src={MODULE_PHOTOS[index % MODULE_PHOTOS.length]}
                      alt=""
                      width={44}
                      height={44}
                      className="thumb"
                    />
                    <div className="pcard-body">
                      <div className="t">{piece.title}</div>
                      <div className="chips">
                        <span className="chip">{piece.courseTitle}</span>
                        <span className="chip verified">
                          <Icon name="check" className="h-2.5 w-2.5" />
                          Met
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Sidebar */}
        <aside className="status-col">
          {nextUp && (
            <div className="lrn-side-panel">
              <div className="lrn-side-title">
                <h3>Upcoming</h3>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div
                  className="lrn-icon-tile"
                  style={{ background: '#eff6ff', color: 'var(--nfcap-accent)' }}
                >
                  <Icon name="book" className="h-4 w-4" />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>
                    {nextUp.nextLesson.lesson.title}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                    {nextUp.remaining} lesson{nextUp.remaining === 1 ? '' : 's'} left in this course
                  </div>
                </div>
                <Icon
                  name="chevron-right"
                  className="h-4 w-4"
                  style={{ color: 'var(--ink-faint)', flexShrink: 0 }}
                />
              </div>
            </div>
          )}

          {cohortDeadlines.length > 0 &&
            (() => {
              const cohortName = cohortDeadlines[0].cohortName;
              const cohortStartDate = cohortDeadlines[0].cohortStartDate;
              const cohortEndDate = cohortDeadlines[0].cohortEndDate;
              // The one still-pending orientation deadline gets its own action card; everything
              // else (including an already-acknowledged orientation) falls into the plain list
              // below — there's nothing left to act on for it.
              const pendingOrientation = cohortDeadlines.find(
                (d) => d.kind === 'ORIENTATION' && !d.acknowledged,
              );
              const otherDeadlines = cohortDeadlines.filter((d) => d.id !== pendingOrientation?.id);

              return (
                <div className="lrn-side-panel">
                  <div className="lrn-side-title">
                    <h3>Your Cohort</h3>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 12,
                        fontWeight: 600,
                        padding: '4px 10px',
                        borderRadius: 999,
                        background: 'var(--status-complete-bg)',
                        color: 'var(--status-complete)',
                      }}
                    >
                      <span
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: '50%',
                          background: 'var(--status-complete)',
                        }}
                      />
                      Assigned
                    </span>
                  </div>

                  <div
                    style={{
                      background: 'var(--surface-muted, #f9fafb)',
                      borderRadius: 10,
                      padding: '12px 14px',
                    }}
                  >
                    <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--ink)' }}>
                      {cohortName}
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 6 }}>
                      Starts {formatCohortDate(cohortStartDate)}
                      {cohortEndDate ? ` · Ends ${formatCohortDate(cohortEndDate)}` : ''}
                    </div>
                    {pendingOrientation && (
                      <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 4 }}>
                        Orientation deadline: {formatCohortDate(pendingOrientation.dueDate)}
                      </div>
                    )}
                  </div>

                  {pendingOrientation && (
                    <div
                      style={{
                        background: '#fffbeb',
                        border: '1px solid #fde68a',
                        borderRadius: 10,
                        padding: '12px 14px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                        <div
                          style={{
                            width: 24,
                            height: 24,
                            borderRadius: '50%',
                            background: '#b45309',
                            color: '#fff',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <Icon name="alert-circle" className="h-3.5 w-3.5" />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--ink)' }}>
                            Complete your orientation
                          </div>
                          <div
                            style={{
                              fontSize: 12.5,
                              color: 'var(--ink-muted)',
                              marginTop: 3,
                              lineHeight: 1.45,
                            }}
                          >
                            Review and acknowledge the cohort orientation information.
                          </div>
                        </div>
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: 12,
                          color: 'var(--ink-muted)',
                          margin: '10px 0 10px',
                        }}
                      >
                        <Icon name="clock" className="h-3.5 w-3.5" />
                        Due {formatCohortDate(pendingOrientation.dueDate)}
                      </div>
                      <button
                        type="button"
                        className="continue-btn"
                        style={{ width: '100%', justifyContent: 'center' }}
                        disabled={ackPendingId === pendingOrientation.id}
                        onClick={() => acknowledgeDeadline(pendingOrientation.id)}
                      >
                        {ackPendingId === pendingOrientation.id ? 'Acknowledging…' : 'Acknowledge'}
                      </button>
                    </div>
                  )}

                  {otherDeadlines.length > 0 && (
                    <div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          marginBottom: 8,
                        }}
                      >
                        <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)' }}>
                          Upcoming Deadlines
                        </span>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {otherDeadlines.map((deadline) => (
                          <div
                            key={deadline.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 10,
                              paddingTop: 8,
                              borderTop: '1px solid var(--border, #e5e7eb)',
                            }}
                          >
                            <span
                              style={{
                                fontSize: 12.5,
                                fontWeight: 600,
                                color: 'var(--ink)',
                                minWidth: 0,
                              }}
                            >
                              {deadline.label}
                            </span>
                            {deadline.acknowledged ? (
                              <span
                                style={{
                                  fontSize: 12,
                                  color: 'var(--status-complete)',
                                  fontWeight: 600,
                                  flexShrink: 0,
                                }}
                              >
                                Acknowledged
                              </span>
                            ) : (
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 8,
                                  flexShrink: 0,
                                }}
                              >
                                <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                                  {formatCohortDate(deadline.dueDate)}
                                </span>
                                <button
                                  type="button"
                                  className="continue-btn"
                                  style={{ padding: '4px 10px', fontSize: 12 }}
                                  disabled={ackPendingId === deadline.id}
                                  onClick={() => acknowledgeDeadline(deadline.id)}
                                >
                                  {ackPendingId === deadline.id ? '…' : 'Acknowledge'}
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

          {/* "Your mentor" stays "Not yet assigned" with no action — there is no mentor-assignment
              model anywhere in prisma/schema.prisma yet (docs/build/LRN01_HOME_DRIFT.md point 1).
              The board's real name + "Message mentor" button is blocked on that schema decision,
              not a styling gap — don't fabricate either here. */}
          <div className="lrn-side-panel">
            <div className="lrn-side-title">
              <h3>Your mentor</h3>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: '50%',
                  background: 'var(--surface-muted)',
                  color: 'var(--ink-muted)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Icon name="user" className="h-5 w-5" />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink)' }}>
                  Not yet assigned
                </div>
                <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                  A mentor will be assigned as you progress.
                </div>
              </div>
            </div>
          </div>

          <Suspense fallback={<WioaStatusPanelSkeleton />}>
            <WioaStatusPanel promise={wioaDataPromise} />
          </Suspense>

          {evidenceTaskCourse && (
            <div
              className="lrn-side-panel"
              style={{
                background: 'linear-gradient(135deg, #fffbeb, #fffdf5)',
                borderColor: '#fde68a',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div className="lrn-icon-tile" style={{ background: '#fef3c7', color: '#b45309' }}>
                  <Icon name="award" className="h-4 w-4" />
                </div>
                <h3
                  style={{
                    margin: 0,
                    fontSize: 14,
                    fontWeight: 700,
                    fontFamily: 'var(--font-display)',
                    color: 'var(--ink)',
                  }}
                >
                  Upcoming task
                </h3>
              </div>
              <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink)' }}>
                Practical evidence submission
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                {evidenceTaskCourse.title} is ready for your evidence submission.
              </div>
              <Link
                prefetch={false}
                href={`/learner/courses/${evidenceTaskCourse.id}`}
                style={{
                  fontSize: 12.5,
                  color: 'var(--nfcap-accent)',
                  fontWeight: 600,
                  textDecoration: 'underline',
                  alignSelf: 'flex-start',
                }}
              >
                Start submission
              </Link>
            </div>
          )}

          {reviewItems.length > 0 && (
            <div className="lrn-side-panel">
              <div className="lrn-side-title">
                <h3>To be reviewed</h3>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {reviewItems.map((course) => (
                  <div className="lrn-review-row" key={course.id}>
                    <div
                      className="lrn-review-icon"
                      style={{ background: '#eff6ff', color: 'var(--nfcap-accent)' }}
                    >
                      <Icon name="file-text" className="h-3.5 w-3.5" />
                    </div>
                    <div className="lrn-review-body">
                      <div className="lrn-review-title">{course.title} Evidence</div>
                      <div className="lrn-review-meta">Assignment · Pending review</div>
                    </div>
                    <Icon
                      name="chevron-right"
                      className="h-4 w-4"
                      style={{ color: 'var(--ink-faint)', flexShrink: 0 }}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {sidebarCertificates.length > 0 && (
            <div className="lrn-side-panel">
              <div className="lrn-side-title">
                <h3>Certificates</h3>
                <Link prefetch={false} href="/learner/certificates">
                  View all
                </Link>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {sidebarCertificates.map((credential) => (
                  <div className="lrn-review-row" key={credential.certificateId}>
                    <div
                      className="lrn-review-icon"
                      style={{
                        background: 'var(--status-complete-bg)',
                        color: 'var(--status-complete)',
                      }}
                    >
                      <Icon name="award" className="h-3.5 w-3.5" />
                    </div>
                    <div className="lrn-review-body">
                      <div className="lrn-review-title">{credential.course.title}</div>
                      <div className="lrn-review-meta">
                        Earned{' '}
                        {new Date(credential.issuedAt).toLocaleDateString('en-US', {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="lrn-dl-btn"
                      disabled={downloadingCertId === credential.rawId}
                      aria-label="Download certificate"
                      onClick={() => downloadCertificatePdf(credential.rawId)}
                    >
                      <Icon name="download" className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
