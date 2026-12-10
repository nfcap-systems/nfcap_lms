// Pure helpers only -- no `prisma` import, so client components (ThisWeekPanel.tsx) can import
// this directly without risking the DB-querying half of weekly-schedule.ts ending up in the
// client bundle depending on the bundler's tree-shaking.

export const WEEKDAY_ORDER = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'] as const;
export type Weekday = (typeof WEEKDAY_ORDER)[number];

export type ScheduleBlockView = {
  weekday: Weekday;
  kind: 'LECTURE' | 'HANDS_ON' | 'REVIEW';
  minutes: number;
  /** The lesson this block belongs to -- ThisWeekPanel's calendar chips name and link to it
   * rather than showing a bare hour total. Optional since computeWeekStatus/
   * computeExpectedMinutesByToday's existing test fixtures build blocks without it. */
  lessonId?: string;
  lessonTitle?: string;
};

export type WeekPlan = {
  weekNumber: number;
  sectionId: string;
  sectionTitle: string;
  blocks: ScheduleBlockView[];
};

/** `shortcut: ignores cohort/learner timezone for proration; upgrade if a specific cohort's real
 * class days start landing on the wrong side of this calculation in practice.` */
export function computeExpectedMinutesByToday(
  blocks: ScheduleBlockView[],
  todayWeekdayIndex: number,
  category: 'classroom' | 'handsOn',
): number {
  const kinds = category === 'classroom' ? ['LECTURE', 'REVIEW'] : ['HANDS_ON'];
  return blocks
    .filter((b) => kinds.includes(b.kind) && WEEKDAY_ORDER.indexOf(b.weekday) <= todayWeekdayIndex)
    .reduce((sum, b) => sum + b.minutes, 0);
}

/** The latest (never the earliest) scheduled HANDS_ON weekday for a lesson -- Admin may only mark
 * attendance once this weekday has actually occurred, so when a hands-on block is split across
 * days, gating on the earliest would let a future day be certified before it happens. Null when
 * the lesson has no hands-on component at all. */
export function latestHandsOnWeekdayIndex(blocks: ScheduleBlockView[]): number | null {
  const indices = blocks
    .filter((b) => b.kind === 'HANDS_ON')
    .map((b) => WEEKDAY_ORDER.indexOf(b.weekday));
  return indices.length === 0 ? null : Math.max(...indices);
}

function fullWeekMinutes(blocks: ScheduleBlockView[], category: 'classroom' | 'handsOn'): number {
  return computeExpectedMinutesByToday(blocks, WEEKDAY_ORDER.length - 1, category);
}

// Deliberately 80%, not the 100% the module-completion gate (`isSectionUnlocked`,
// src/lib/types.ts) requires -- this is a behind-on-hours *report*, not a progression lock, so a
// small daily shortfall shouldn't flag a learner who's on track for the week.
export function meetsThreshold(actualSeconds: number, expectedMinutes: number): boolean {
  return actualSeconds >= expectedMinutes * 60 * 0.8;
}

/** Null when the week's full-week planned total is 0 in both categories -- no plan means nothing
 * to report on, not a fabricated "met" or a false "not met". */
export function computeWeekStatus(
  blocks: ScheduleBlockView[],
  actual: { classroomSeconds: number; handsOnSeconds: number },
  todayWeekdayIndex: number,
): { classroomMet: boolean; handsOnMet: boolean } | null {
  const totalClassroom = fullWeekMinutes(blocks, 'classroom');
  const totalHandsOn = fullWeekMinutes(blocks, 'handsOn');
  if (totalClassroom === 0 && totalHandsOn === 0) return null;

  const expectedClassroom = computeExpectedMinutesByToday(blocks, todayWeekdayIndex, 'classroom');
  const expectedHandsOn = computeExpectedMinutesByToday(blocks, todayWeekdayIndex, 'handsOn');
  return {
    classroomMet: meetsThreshold(actual.classroomSeconds, expectedClassroom),
    handsOnMet: meetsThreshold(actual.handsOnSeconds, expectedHandsOn),
  };
}
