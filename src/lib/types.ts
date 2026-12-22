export type LessonType = 'video' | 'text' | 'image' | 'resource';

export type ContentBlockType =
  | 'text'
  | 'bullet-list'
  | 'numbered-list'
  | 'header-1'
  | 'header-2'
  | 'header-3'
  | 'image'
  | 'video';

export type ContentBlock = {
  id: string;
  type: ContentBlockType;
  /** Plain text for text/header-*; caption for image/video. */
  content: string;
  /** Populated only for bullet-list/numbered-list. */
  items: string[];
  /** Populated only for image/video. */
  url?: string;
  order: number;
};

export type Lesson = {
  id: string;
  /** The client curriculum's own lesson code (e.g. "AF1-6MT1"), where the source names one. */
  code?: string | null;
  title: string;
  type: LessonType;
  durationMinutes: number;
  /** Hands-on (OJT) target minutes, separate from classroom. 0 = no hands-on component. */
  handsOnMinutes: number;
  blocks: ContentBlock[];
  /** Files attached for learners to download. */
  files: { id: string; name: string; size: number }[];
  /** See src/lib/course-thumbnails.ts. */
  thumbnail?: string | null;
};

export type Section = {
  id: string;
  /** The client curriculum's own module code (e.g. "NFCAP-TS-APP-001"), where the source names one. */
  code?: string | null;
  title: string;
  lessons: Lesson[];
};

export type CourseAccess = 'open' | 'restricted';

export type QuizQuestion = {
  id: string;
  prompt: string;
  options: string[];
  /** Admin editor only; absent everywhere a learner could receive it. */
  correctIndex?: number;
};

export type Assessment = {
  id: string;
  /** Fraction of questions (0-1) a learner must answer correctly to pass. */
  passThreshold: number;
  /** Null means unlimited attempts (Quiz Engine Depth, Layer 1 — enforced server-side in
   * recordQuizAttempt; surfaced here only for display, e.g. LRN05-QuizPre's facts card). */
  maxAttempts: number | null;
  questions: QuizQuestion[];
};

// Per-course criteria a trainee must demonstrate for certification (docs/client/
// NFCAP_LMS_Feature_Detail_Client.md, "Per-Course Assessment Criteria"). Deliberately not nested
// on `Course` below — authoring (feature #4) and per-criterion review (feature #7) aren't built
// yet, so nothing needs it on every course fetch; see `getAssessmentCriteria` in
// src/lib/data/courses.ts for the narrow fetch this uses instead.
export type AssessmentCriterion = {
  id: string;
  title: string;
  guidance: string;
  /** Whether this criterion must be demonstrated with a photo, vs. satisfied by description alone. */
  photoRequired: boolean;
  /** Whether a Certificate requires this criterion to be marked Met (feature #7). */
  mandatoryForCertification: boolean;
};

export type Course = {
  id: string;
  /** The client curriculum's own module code (e.g. "NFCAP-TS-APP-001"), where the source names one. */
  code?: string | null;
  title: string;
  description: string;
  category: string;
  access: CourseAccess;
  /** Position in the apprenticeship pathway, for display ordering only. */
  pathwayOrder: number;
  /** See src/lib/course-thumbnails.ts. */
  thumbnail?: string | null;
  sections: Section[];
  /** Knowledge Assessment taken after all lessons are complete (PRODUCT_CONTEXT.md Section 5). */
  assessment: Assessment;
  /** Instructions shown on the Practical Evidence submission step, unlocked after passing the assessment. */
  evidencePrompt: string;
};

export function courseLessonCount(course: Course): number {
  return course.sections.reduce((sum, section) => sum + section.lessons.length, 0);
}

export function courseDurationMinutes(course: Course): number {
  return course.sections.reduce(
    (sum, section) => sum + section.lessons.reduce((s, lesson) => s + lesson.durationMinutes, 0),
    0,
  );
}

export function courseHandsOnMinutes(course: Course): number {
  return course.sections.reduce(
    (sum, section) => sum + section.lessons.reduce((s, lesson) => s + lesson.handsOnMinutes, 0),
    0,
  );
}

export function sectionDurationMinutes(section: Section): number {
  return section.lessons.reduce((sum, lesson) => sum + lesson.durationMinutes, 0);
}

export function sectionHandsOnMinutes(section: Section): number {
  return section.lessons.reduce((sum, lesson) => sum + lesson.handsOnMinutes, 0);
}

/** Per-lesson actual time logged so far, keyed by lesson id. */
export type LessonTimeByLessonId = Record<
  string,
  { classroomSeconds: number; handsOnSeconds: number }
>;

/**
 * Module-completion gate (universal, 100% threshold): section 0 is always open; any later
 * section unlocks once the previous section's actual classroom AND hands-on time both meet its
 * planned minutes. A section with 0 planned minutes in a category is vacuously met for that
 * category.
 *
 * Exemption (D-18): a section is also unlocked if every one of its lessons is already in
 * `completedLessonIds` -- a learner whose completion predates `LessonTimeSpent` (seeded or real,
 * from before this gate existed) is not retroactively locked out of a course they already
 * finished just because no actual-time rows exist for it.
 */
/** The previous section's planned-vs-actual classroom/hands-on minutes -- the same summation
 * `isSectionUnlocked` compares against, pulled out so the locked-section UI (CourseOverviewView)
 * can show quantified progress instead of a bare lock. Assumes `sectionIndex >= 1`, same as its
 * one caller below. */
export function sectionUnlockProgress(
  course: Course,
  lessonTimeByLessonId: LessonTimeByLessonId,
  sectionIndex: number,
): {
  classroomActualSeconds: number;
  classroomPlannedMinutes: number;
  handsOnActualSeconds: number;
  handsOnPlannedMinutes: number;
} {
  const previous = course.sections[sectionIndex - 1];
  const classroomPlannedMinutes = sectionDurationMinutes(previous);
  const handsOnPlannedMinutes = sectionHandsOnMinutes(previous);
  let classroomActualSeconds = 0;
  let handsOnActualSeconds = 0;
  for (const lesson of previous.lessons) {
    const time = lessonTimeByLessonId[lesson.id];
    if (!time) continue;
    classroomActualSeconds += time.classroomSeconds;
    handsOnActualSeconds += time.handsOnSeconds;
  }
  return {
    classroomActualSeconds,
    classroomPlannedMinutes,
    handsOnActualSeconds,
    handsOnPlannedMinutes,
  };
}

export function isSectionUnlocked(
  course: Course,
  lessonTimeByLessonId: LessonTimeByLessonId,
  sectionIndex: number,
  completedLessonIds: readonly string[] = [],
): boolean {
  if (sectionIndex === 0) return true;
  const previous = course.sections[sectionIndex - 1];

  const completedSet = new Set(completedLessonIds);
  if (previous.lessons.every((lesson) => completedSet.has(lesson.id))) return true;

  const {
    classroomActualSeconds,
    classroomPlannedMinutes,
    handsOnActualSeconds,
    handsOnPlannedMinutes,
  } = sectionUnlockProgress(course, lessonTimeByLessonId, sectionIndex);
  return (
    classroomActualSeconds >= classroomPlannedMinutes * 60 &&
    handsOnActualSeconds >= handsOnPlannedMinutes * 60
  );
}

export type FlatLesson = {
  lesson: Lesson;
  sectionId: string;
  sectionTitle: string;
  index: number;
};

export function flattenLessons(course: Course): FlatLesson[] {
  const flat: FlatLesson[] = [];
  for (const section of course.sections) {
    for (const lesson of section.lessons) {
      flat.push({ lesson, sectionId: section.id, sectionTitle: section.title, index: flat.length });
    }
  }
  return flat;
}
