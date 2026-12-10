'use client';

import { useState } from 'react';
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

/** LRN — "This Week" panel (docs/plans/weekly-hours-tracking-kickoff.md). Renders nothing when the
 * course has no `LessonScheduleBlock` data at all — most courses are seed-only today. */
export function ThisWeekPanel({
  weeks,
  currentWeekNumber,
  todayWeekdayIndex,
  actual,
  courseId,
}: {
  weeks: WeekPlan[];
  /** null for a self-paced learner (no cohort membership). */
  currentWeekNumber: number | null;
  todayWeekdayIndex: number;
  /** Actual logged time for the current week's section only; ignored when self-paced. */
  actual: { classroomSeconds: number; handsOnSeconds: number };
  /** For linking each calendar chip to its own lesson. */
  courseId: string;
}) {
  const isCohort = currentWeekNumber !== null;
  const [selectedWeek, setSelectedWeek] = useState(currentWeekNumber ?? weeks[0]?.weekNumber ?? 1);
  const week = weeks.find((w) => w.weekNumber === selectedWeek);
  if (weeks.length === 0 || !week) return null;

  const isCurrentWeek = isCohort && selectedWeek === currentWeekNumber;
  const status = isCurrentWeek ? computeWeekStatus(week.blocks, actual, todayWeekdayIndex) : null;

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
        <span style={{ fontWeight: 600, fontSize: 13.5 }}>
          {isCohort ? `This Week — Week ${currentWeekNumber} of ${weeks.length}` : 'Weekly plan'}
        </span>
        {isCohort
          ? status && (
              <Badge tone={status.classroomMet && status.handsOnMet ? 'success' : 'pending'}>
                {status.classroomMet && status.handsOnMet ? 'On track' : 'Behind'}
              </Badge>
            )
          : weeks.length > 1 && (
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
      {!isCohort && (
        <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-muted)' }}>
          Reference only — self-paced, no cohort schedule to compare against.
        </p>
      )}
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
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 5 }}>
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
      {isCurrentWeek && status && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 7,
            paddingTop: 6,
            borderTop: '1px solid var(--nfcap-border)',
          }}
        >
          <WeekProgressRow
            label="Classroom logged"
            metExpected={status.classroomMet}
            seconds={actual.classroomSeconds}
            expectedMinutes={computeExpectedMinutesByToday(
              week.blocks,
              todayWeekdayIndex,
              'classroom',
            )}
          />
          <WeekProgressRow
            label="Hands-on logged"
            metExpected={status.handsOnMet}
            seconds={actual.handsOnSeconds}
            expectedMinutes={computeExpectedMinutesByToday(
              week.blocks,
              todayWeekdayIndex,
              'handsOn',
            )}
          />
        </div>
      )}
    </div>
  );
}

function WeekProgressRow({
  label,
  metExpected,
  seconds,
  expectedMinutes,
}: {
  label: string;
  metExpected: boolean;
  seconds: number;
  expectedMinutes: number;
}) {
  const percent =
    expectedMinutes > 0 ? Math.min(100, Math.round((seconds / (expectedMinutes * 60)) * 100)) : 100;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
        <span style={{ color: 'var(--ink-muted)' }}>{label}</span>
        <span style={{ fontWeight: 600 }}>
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
  );
}
