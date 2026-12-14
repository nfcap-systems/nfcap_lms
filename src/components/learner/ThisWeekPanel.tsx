'use client';

import { useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { Badge } from '@/components/ui';
import { Icon } from '@/components/icons';
import {
  computeExpectedMinutesByToday,
  computeWeekStatus,
  type WeekPlan,
  type ScheduleBlockView,
} from '@/lib/weekly-schedule-calc';
import { formatTimeSpent } from '@/lib/format-time-spent';

const WEEKDAYS: { weekday: ScheduleBlockView['weekday']; label: string }[] = [
  { weekday: 'MONDAY', label: 'Mon' },
  { weekday: 'TUESDAY', label: 'Tue' },
  { weekday: 'WEDNESDAY', label: 'Wed' },
  { weekday: 'THURSDAY', label: 'Thu' },
  { weekday: 'FRIDAY', label: 'Fri' },
];

const BLOCK_ICON: Record<ScheduleBlockView['kind'], Parameters<typeof Icon>[0]['name']> = {
  LECTURE: 'book',
  HANDS_ON: 'hardhat',
  REVIEW: 'check',
};

const BLOCK_LABEL: Record<ScheduleBlockView['kind'], string> = {
  LECTURE: 'Lecture',
  HANDS_ON: 'Hands-on',
  REVIEW: 'Review',
};

/** Light accent tint used for every icon badge here, matching the real Calendar module's own
 * event-tint color (`--cal-class-bg` in design-system.css) rather than inventing a new one. */
const ACCENT_TINT = '#eff6ff';
/** Slightly more saturated than ACCENT_TINT, for the current-week connector band. */
const BAND_TINT = '#dbeafe';

/** "This week's plan" shows only the first few blocks; "View all" links to the full /learner/calendar. */
const PLAN_PREVIEW_COUNT = 4;

const BLOCK_BADGE_TONE: Record<ScheduleBlockView['kind'], { bg: string; fg: string }> = {
  LECTURE: { bg: '#e0e7ff', fg: '#4338ca' },
  HANDS_ON: { bg: '#fef3c7', fg: '#b45309' },
  REVIEW: { bg: '#dcfce7', fg: '#15803d' },
};

/** Mon-start month grid for the calendar card. Pure date math — no new data plumbing: "today" and
 * the band it highlights come straight from `new Date()`, same as `currentWeekNumber` already does
 * server-side. Navigating months is cosmetic only (lesson blocks are weekday-based, not date-based),
 * so only the real current month ever shows the tinted current-week band. */
function getMonthGrid(viewYear: number, viewMonth: number, today: Date) {
  const firstOfMonth = new Date(viewYear, viewMonth, 1);
  const firstWeekday = (firstOfMonth.getDay() + 6) % 7; // Mon=0..Sun=6
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

  const todayWeekday = (today.getDay() + 6) % 7;
  // Midnight-normalized: `today` carries a time-of-day, and every cell's own date is built at
  // midnight, so comparing against a non-midnight weekStart could wrongly exclude the start day.
  const weekStart = new Date(today.getFullYear(), today.getMonth(), today.getDate() - todayWeekday);
  const weekEnd = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 4); // Friday
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

  const cells: { day: number; inMonth: boolean; date: Date }[] = [];
  for (let i = 0; i < firstWeekday; i++) {
    const day = daysInPrevMonth - firstWeekday + 1 + i;
    cells.push({ day, inMonth: false, date: new Date(viewYear, viewMonth - 1, day) });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ day: d, inMonth: true, date: new Date(viewYear, viewMonth, d) });
  }
  let trailing = 1;
  while (cells.length % 7 !== 0) {
    cells.push({ day: trailing, inMonth: false, date: new Date(viewYear, viewMonth + 1, trailing) });
    trailing += 1;
  }

  return cells.map((c) => ({
    ...c,
    inCurrentWeek: c.date >= weekStart && c.date <= weekEnd,
    isWeekStart: sameDay(c.date, weekStart),
    isWeekEnd: sameDay(c.date, weekEnd),
  }));
}

const MONTH_LABEL = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });

/** LRN — "This Week" panel (docs/plans/weekly-hours-tracking-kickoff.md). Renders nothing when the
 * course has no `LessonScheduleBlock` data at all — most courses are seed-only today. Cohort
 * learners get the month-calendar design (temp_ss/mockups/LRN03-final-week-panel-design.html,
 * approved 2026-12-13); self-paced learners keep the original week-switcher/weekday-grid design
 * unchanged, per that same approval round's explicit "keep current behavior" decision. */
export function ThisWeekPanel({
  weeks,
  currentWeekNumber,
  todayWeekdayIndex,
  actual,
  courseId,
  overallPercent,
}: {
  weeks: WeekPlan[];
  /** null for a self-paced learner (no cohort membership). */
  currentWeekNumber: number | null;
  todayWeekdayIndex: number;
  /** Actual logged time for the current week's section only; ignored when self-paced. */
  actual: { classroomSeconds: number; handsOnSeconds: number };
  /** For linking each calendar chip to its own lesson. */
  courseId: string;
  /** Course-wide completion %, shown in the cohort design's header ring; ignored when self-paced. */
  overallPercent: number;
}) {
  const isCohort = currentWeekNumber !== null;
  const [selectedWeek, setSelectedWeek] = useState(currentWeekNumber ?? weeks[0]?.weekNumber ?? 1);
  const [viewDate, setViewDate] = useState(() => new Date());
  const week = weeks.find((w) => w.weekNumber === selectedWeek);
  if (weeks.length === 0 || !week) return null;

  const isCurrentWeek = isCohort && selectedWeek === currentWeekNumber;
  const status = isCurrentWeek ? computeWeekStatus(week.blocks, actual, todayWeekdayIndex) : null;

  if (!isCohort) {
    return (
      <div
        style={{
          background: 'var(--surface)',
          border: '1px solid var(--nfcap-border)',
          borderRadius: 'var(--nfcap-radius-lg)',
          boxShadow: 'var(--nfcap-shadow-sm)',
          padding: 22,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontWeight: 600, fontSize: 13.5 }}>Weekly plan</span>
          {weeks.length > 1 && (
            <div style={{ display: 'flex', gap: 2 }}>
              {weeks.map((w) => (
                <button
                  key={w.weekNumber}
                  type="button"
                  onClick={() => setSelectedWeek(w.weekNumber)}
                  style={{
                    fontSize: 11.5,
                    fontWeight: 600,
                    padding: '4px 9px',
                    borderRadius: 'var(--radius-full)',
                    border: '1px solid var(--nfcap-border)',
                    background: w.weekNumber === selectedWeek ? 'var(--ink)' : 'transparent',
                    color: w.weekNumber === selectedWeek ? '#fff' : 'var(--ink-muted)',
                    cursor: 'pointer',
                  }}
                >
                  Wk {w.weekNumber}
                </button>
              ))}
            </div>
          )}
        </div>
        <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-muted)' }}>
          Reference only — self-paced, no cohort schedule to compare against.
        </p>
        <div
          style={{
            fontSize: 11.5,
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
            color: 'var(--ink-muted)',
          }}
        >
          {week.sectionTitle}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 5 }}>
        {WEEKDAYS.map(({ weekday, label }, index) => {
          const dayBlocks = week.blocks.filter((b) => b.weekday === weekday);
          const isToday = isCurrentWeek && index === todayWeekdayIndex;
          return (
            <div
              key={weekday}
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}
            >
              <div
                style={{
                  fontSize: 11,
                  fontWeight: isToday ? 700 : 600,
                  color: isToday ? 'var(--nfcap-accent)' : 'var(--ink-muted)',
                }}
              >
                {label}
              </div>
              {dayBlocks.length === 0 ? (
                <div
                  style={{
                    width: '100%',
                    height: 64,
                    borderRadius: 'var(--radius-md)',
                    border: '1px dashed var(--nfcap-border)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <span style={{ fontSize: 10, color: 'var(--ink-faint)' }}>—</span>
                </div>
              ) : (
                <div
                  style={{
                    width: '100%',
                    minHeight: 64,
                    borderRadius: 'var(--radius-md)',
                    background: isToday ? 'var(--status-pending-bg)' : 'var(--surface-muted)',
                    border: isToday
                      ? '1.5px solid var(--nfcap-accent)'
                      : '1px solid var(--nfcap-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 2,
                    padding: '6px 2px',
                  }}
                >
                  {dayBlocks.map((block, i) => {
                    const chipContent = (
                      <>
                        <Icon
                          name={BLOCK_ICON[block.kind]}
                          className="h-3 w-3"
                          style={{ color: isToday ? 'var(--status-pending)' : 'var(--ink-muted)' }}
                        />
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 600,
                            color: isToday ? 'var(--status-pending)' : 'var(--ink-muted)',
                          }}
                        >
                          {BLOCK_LABEL[block.kind]}
                        </span>
                        {block.lessonTitle && (
                          <span
                            title={block.lessonTitle}
                            style={{
                              fontSize: 9,
                              color: 'var(--ink-muted)',
                              maxWidth: '100%',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              padding: '0 2px',
                            }}
                          >
                            {block.lessonTitle}
                          </span>
                        )}
                        <span style={{ fontSize: 9.5, color: 'var(--ink-muted)' }}>
                          {Math.round((block.minutes / 60) * 10) / 10}h
                        </span>
                      </>
                    );
                    const chipStyle = {
                      display: 'flex',
                      flexDirection: 'column' as const,
                      alignItems: 'center',
                      gap: 1,
                      width: '100%',
                      textDecoration: 'none',
                      cursor: block.lessonId ? 'pointer' : 'default',
                    };
                    return block.lessonId ? (
                      <Link
                        key={i}
                        href={`/learner/courses/${courseId}/learn/${block.lessonId}`}
                        style={chipStyle}
                      >
                        {chipContent}
                      </Link>
                    ) : (
                      <div key={i} style={chipStyle}>
                        {chipContent}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
      </div>
    );
  }

  // ---------- Cohort design: month calendar + merged "Your progress" panel ----------
  const today = new Date();
  const monthGrid = getMonthGrid(viewDate.getFullYear(), viewDate.getMonth(), today);
  const weekRows: ReturnType<typeof getMonthGrid>[] = [];
  for (let i = 0; i < monthGrid.length; i += 7) weekRows.push(monthGrid.slice(i, i + 7));

  const weekBlocks = WEEKDAYS.flatMap(({ weekday }, weekdayIndex) =>
    week.blocks.filter((b) => b.weekday === weekday).map((b) => ({ ...b, weekdayIndex })),
  );

  const navBtnStyle: CSSProperties = {
    width: 28,
    height: 28,
    borderRadius: 8,
    border: 'none',
    background: 'transparent',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: 'var(--ink-muted)',
    cursor: 'pointer',
  };

  return (
    <div
      style={{
        background: 'var(--surface)',
        border: '1px solid var(--nfcap-border)',
        borderRadius: 'var(--nfcap-radius-lg)',
        boxShadow: 'var(--nfcap-shadow-sm)',
        padding: 24,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          marginBottom: 20,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              background: ACCENT_TINT,
              color: 'var(--nfcap-accent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Icon name="calendar" className="h-4 w-4" />
          </div>
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontWeight: 700,
                fontSize: 13,
                color: 'var(--ink)',
                letterSpacing: '-0.01em',
                whiteSpace: 'nowrap',
              }}
            >
              Week {currentWeekNumber} of {weeks.length}
            </div>
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--ink-muted)',
                marginTop: 1,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={week.sectionTitle}
            >
              {week.sectionTitle}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <svg width="22" height="22" viewBox="0 0 36 36">
              <path
                d="M18 2a16 16 0 1 1 0 32 16 16 0 1 1 0-32"
                fill="none"
                stroke="var(--nfcap-border)"
                strokeWidth="4"
              />
              <path
                d="M18 2a16 16 0 1 1 0 32 16 16 0 1 1 0-32"
                fill="none"
                stroke="var(--nfcap-accent)"
                strokeWidth="4"
                strokeDasharray={`${overallPercent} 100`}
                strokeLinecap="round"
              />
            </svg>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--nfcap-accent)' }}>
              {overallPercent}%
            </span>
          </div>
          {status && (
            <Badge tone={status.classroomMet && status.handsOnMet ? 'success' : 'pending'}>
              {status.classroomMet && status.handsOnMet ? 'On track' : 'Behind'}
            </Badge>
          )}
        </div>
      </div>

      <div style={{ marginBottom: 32 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--surface-muted)',
            borderRadius: 10,
            padding: '10px 12px',
            marginBottom: 14,
          }}
        >
          <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--ink)' }}>
            {MONTH_LABEL.format(viewDate)}
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => setViewDate((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))}
              style={navBtnStyle}
            >
              <Icon name="chevron-right" className="h-3.5 w-3.5" style={{ transform: 'rotate(180deg)' }} />
            </button>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => setViewDate((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))}
              style={navBtnStyle}
            >
              <Icon name="chevron-right" className="h-3.5 w-3.5" />
            </button>
          </span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', rowGap: 4 }}>
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label) => (
            <div
              key={label}
              style={{ textAlign: 'center', fontSize: 11, fontWeight: 650, color: 'var(--ink-muted)', paddingBottom: 8 }}
            >
              {label}
            </div>
          ))}
          {weekRows.flatMap((row, ri) =>
            row.map((cell, ci) => {
              const isEndpoint = cell.inCurrentWeek && (cell.isWeekStart || cell.isWeekEnd);
              return (
                <div
                  key={`${ri}-${ci}`}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 40, position: 'relative' }}
                >
                  {cell.inCurrentWeek && (
                    <div
                      style={{
                        position: 'absolute',
                        left: cell.isWeekStart ? 'calc(50% - 15px)' : 0,
                        right: cell.isWeekEnd ? 'calc(50% - 15px)' : 0,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        height: 30,
                        background: BAND_TINT,
                        borderTopLeftRadius: cell.isWeekStart ? 999 : 0,
                        borderBottomLeftRadius: cell.isWeekStart ? 999 : 0,
                        borderTopRightRadius: cell.isWeekEnd ? 999 : 0,
                        borderBottomRightRadius: cell.isWeekEnd ? 999 : 0,
                        zIndex: 0,
                      }}
                    />
                  )}
                  <span
                    style={{
                      position: 'relative',
                      zIndex: 1,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: 30,
                      height: 30,
                      borderRadius: '50%',
                      fontSize: 13,
                      fontWeight: isEndpoint ? 700 : 550,
                      fontVariantNumeric: 'tabular-nums',
                      color: isEndpoint ? '#fff' : !cell.inMonth ? 'var(--ink-faint)' : 'var(--ink)',
                      background: isEndpoint ? 'var(--nfcap-accent)' : 'transparent',
                      boxShadow: isEndpoint ? '0 1px 3px rgba(37,99,235,0.4)' : 'none',
                    }}
                  >
                    {cell.day}
                  </span>
                </div>
              );
            }),
          )}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ width: 3, height: 16, borderRadius: 2, background: 'var(--nfcap-accent)' }} />
          <span style={{ fontSize: 16.5, fontWeight: 700, color: 'var(--ink)' }}>This week&apos;s plan</span>
        </div>
        <Link
          href="/learner/calendar"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            fontSize: 12,
            fontWeight: 650,
            color: 'var(--nfcap-accent)',
            textDecoration: 'underline',
            textUnderlineOffset: 3,
          }}
        >
          View all <Icon name="chevron-right" className="h-[11px] w-[11px]" />
        </Link>
      </div>

      <div style={{ marginBottom: 16 }}>
        {weekBlocks.length === 0 && (
          <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-muted)' }}>Nothing scheduled this week.</p>
        )}
        {weekBlocks.slice(0, PLAN_PREVIEW_COUNT).map((block, i, visible) => {
          const isToday = isCurrentWeek && block.weekdayIndex === todayWeekdayIndex;
          const tone = BLOCK_BADGE_TONE[block.kind];
          const isLast = i === visible.length - 1;
          return (
            <div key={i} style={{ display: 'flex', gap: 12 }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 10, flexShrink: 0, paddingTop: 3 }}>
                <span
                  style={{
                    width: 9,
                    height: 9,
                    borderRadius: '50%',
                    flexShrink: 0,
                    background: isToday ? 'var(--nfcap-accent)' : '#fff',
                    border: isToday ? 'none' : '1.5px solid var(--nfcap-border)',
                  }}
                />
                {!isLast && (
                  <span style={{ width: 1.5, flex: 1, background: 'var(--nfcap-border)', marginTop: 4, minHeight: 36 }} />
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, paddingBottom: isLast ? 0 : 26, flex: 1, minWidth: 0 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 13,
                      fontWeight: 700,
                      color: 'var(--ink)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={block.lessonTitle ?? BLOCK_LABEL[block.kind]}
                  >
                    {block.lessonTitle ?? BLOCK_LABEL[block.kind]}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                    {BLOCK_LABEL[block.kind]}
                  </div>
                </div>
                <div
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: '50%',
                    background: tone.bg,
                    color: tone.fg,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Icon name={BLOCK_ICON[block.kind]} className="h-4 w-4" />
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0, width: 34 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: isToday ? 'var(--nfcap-accent)' : 'var(--ink-muted)' }}>
                    {WEEKDAYS[block.weekdayIndex].label}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 1 }}>
                    {Math.round((block.minutes / 60) * 10) / 10}h
                  </div>
                </div>
              </div>
            </div>
          );
        })}
        {weekBlocks.length > PLAN_PREVIEW_COUNT && (
          <Link
            href="/learner/calendar"
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--ink-muted)',
              textDecoration: 'none',
            }}
          >
            +{weekBlocks.length - PLAN_PREVIEW_COUNT} more this week
          </Link>
        )}
      </div>

      {status && (
        <div style={{ background: 'var(--surface-muted)', borderRadius: 14, padding: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <div
              style={{
                width: 30,
                height: 30,
                borderRadius: 9,
                background: ACCENT_TINT,
                color: 'var(--nfcap-accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Icon name="bar-chart" className="h-4 w-4" />
            </div>
            <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--ink)' }}>Your progress</span>
          </div>
          <WeekProgressRow
            icon="book"
            label="Classroom logged"
            metExpected={status.classroomMet}
            seconds={actual.classroomSeconds}
            expectedMinutes={computeExpectedMinutesByToday(week.blocks, todayWeekdayIndex, 'classroom')}
          />
          <WeekProgressRow
            icon="home"
            label="Hands-on logged"
            metExpected={status.handsOnMet}
            seconds={actual.handsOnSeconds}
            expectedMinutes={computeExpectedMinutesByToday(week.blocks, todayWeekdayIndex, 'handsOn')}
            last
          />
        </div>
      )}
    </div>
  );
}

function WeekProgressRow({
  icon,
  label,
  metExpected,
  seconds,
  expectedMinutes,
  last,
}: {
  icon: Parameters<typeof Icon>[0]['name'];
  label: string;
  metExpected: boolean;
  seconds: number;
  expectedMinutes: number;
  last?: boolean;
}) {
  const percent =
    expectedMinutes > 0 ? Math.min(100, Math.round((seconds / (expectedMinutes * 60)) * 100)) : 100;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: last ? 0 : 14 }}>
      <div
        style={{
          width: 30,
          height: 30,
          borderRadius: 9,
          background: ACCENT_TINT,
          color: 'var(--nfcap-accent)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <Icon name={icon} className="h-4 w-4" />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 6 }}>
          <span style={{ color: 'var(--ink-muted)' }}>{label}</span>
          <span style={{ fontWeight: 700, color: 'var(--ink)' }}>
            {formatTimeSpent(seconds)} of {formatTimeSpent(expectedMinutes * 60)}
          </span>
        </div>
        <div
          style={{
            height: 5,
            background: 'var(--nfcap-border)',
            borderRadius: 'var(--radius-full)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              height: '100%',
              width: `${percent}%`,
              background: metExpected ? 'var(--status-complete)' : 'var(--status-pending)',
            }}
          />
        </div>
      </div>
    </div>
  );
}
