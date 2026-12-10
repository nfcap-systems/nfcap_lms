import 'dotenv/config';
import { PrismaClient } from '../src/generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

// Standalone client for the seed script (not src/lib/prisma.ts's app-runtime singleton) — this
// runs once via `npx tsx prisma/seed.ts`, outside the Next.js process.
const pool = new Pool({ connectionString: process.env.DIRECT_URL! });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

type SeedQuestion = { prompt: string; options: string[]; correctIndex: number };
// PLACEHOLDER content — real criteria are blocked on NFCAP's trade experts (docs/plans/
// phase-3-and-design-migration-kickoff.md Step 2, feature #3: "Low technically — the real
// dependency is NFCAP's trade expertise to author them"). These exist only so the
// AssessmentCriterion model has real rows to build and test feature #4/#6/#7 against.
type SeedCriterion = {
  title: string;
  guidance: string;
  photoRequired: boolean;
  mandatoryForCertification: boolean;
};
type Weekday = 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY';
type ScheduleBlockKind = 'LECTURE' | 'HANDS_ON' | 'REVIEW';
type SeedScheduleBlock = { weekday: Weekday; kind: ScheduleBlockKind; hours: number };
type SeedLesson = {
  code: string;
  title: string;
  type: 'VIDEO' | 'TEXT' | 'IMAGE' | 'RESOURCE';
  durationMinutes: number;
  handsOnMinutes: number;
  body: string;
  src?: string;
  resourceLabel?: string;
  schedule: SeedScheduleBlock[];
};
type SeedBlock = { type: 'TEXT' | 'IMAGE' | 'VIDEO'; content: string; url?: string };

// Mirrors the mapping in prisma/backfill-content-blocks.ts so freshly-seeded lessons get the same
// block shape as backfilled ones.
function lessonBlocks(lesson: SeedLesson): SeedBlock[] {
  const blocks: SeedBlock[] = [{ type: 'TEXT', content: lesson.body }];
  if (lesson.type === 'IMAGE' && lesson.src) {
    blocks.push({ type: 'IMAGE', content: '', url: lesson.src });
  } else if (lesson.type === 'VIDEO' && lesson.src) {
    blocks.push({ type: 'VIDEO', content: '', url: lesson.src });
  } else if (lesson.type === 'RESOURCE' && (lesson.src || lesson.resourceLabel)) {
    const label = lesson.resourceLabel ?? 'Resource';
    blocks.push({ type: 'TEXT', content: `${label}: ${lesson.src ?? ''}`.trim() });
  }
  return blocks;
}

// A lesson's classroom hour(s) land on one or more specific weekdays (e.g. AF1-6MT4 splits Wed+Thu);
// its hands-on (or, for the two review lessons, review) block is always Friday in the source PDF.
// L/H/R build one LessonScheduleBlock each; `lesson()` derives the aggregate durationMinutes/
// handsOnMinutes every existing consumer reads from the same blocks, so the two can't drift.
const L = (weekday: Weekday, hours: number): SeedScheduleBlock => ({ weekday, kind: 'LECTURE', hours });
const H = (weekday: Weekday, hours: number): SeedScheduleBlock => ({ weekday, kind: 'HANDS_ON', hours });
const R = (weekday: Weekday, hours: number): SeedScheduleBlock => ({ weekday, kind: 'REVIEW', hours });

function lesson(code: string, title: string, schedule: SeedScheduleBlock[]): SeedLesson {
  const durationMinutes = schedule
    .filter((b) => b.kind !== 'HANDS_ON')
    .reduce((sum, b) => sum + b.hours * 60, 0);
  const handsOnMinutes = schedule
    .filter((b) => b.kind === 'HANDS_ON')
    .reduce((sum, b) => sum + b.hours * 60, 0);
  return {
    code,
    title,
    type: 'TEXT',
    durationMinutes,
    handsOnMinutes,
    body: `Content for "${title}" is pending authoring — imported from the NFCAP Tile Setter course schedule (lesson ${code}). Real lesson content (video/text/images) is a separate authoring pass, same as the assessment criteria below.`,
    schedule,
  };
}

type SeedSection = { code: string; title: string; lessons: SeedLesson[] };

// A module (week) in the client's course schedule — one row of MODULE CODE/MODULES — maps to a
// Section of the single Tile Setter Course, not a Course of its own. The PDF's own header gives
// the whole 10-week schedule exactly one code (NFCAP/TS/APPREN/002) and calls itself a "COURSE
// SCHEDULE"; the per-week "MODULE CODE" rows are sub-groupings inside that one course.
function module_(code: string, title: string, lessons: SeedLesson[]): SeedSection {
  return { code, title, lessons };
}

type SeedCourse = {
  slug: string;
  code: string;
  title: string;
  description: string;
  category: string;
  access: 'OPEN' | 'RESTRICTED';
  pathwayOrder: number;
  evidencePrompt: string;
  // Empty = no Assessment is seeded for this course yet. The PDF carries no quiz-question content
  // (only two "Review Quiz" checkpoint lessons, modeled as TEXT lessons with a REVIEW schedule
  // block below) — real questions are deferred the same way AssessmentCriterion content is.
  questions: SeedQuestion[];
  criteria: SeedCriterion[];
  sections: SeedSection[];
};

// Transcribed from docs/.../Course_Schedule_NFCAP_Tile Setter.pdf (NFCAP/TS/APPREN/002) — the
// client's real Tile Setter course: one Course, 10 weekly Sections (modules), 43 Lessons. Lesson
// body content, quiz questions, and assessment criteria are still placeholder/pending — only the
// module/lesson structure, titles, codes, and lecture/hands-on hours come from the real PDF.
const tileSetterCourse: SeedCourse = {
  slug: 'tile-setter',
  code: 'NFCAP/TS/APPREN/002',
  title: 'Tile Setter',
  description:
    'The NFCAP Tile Setter apprenticeship: 10 weekly modules covering job-site orientation, tools, apprenticeship fundamentals, materials and equipment, and program readiness.',
  category: 'Trade Apprenticeship',
  access: 'OPEN',
  pathwayOrder: 1,
  evidencePrompt:
    'Submit a photo and short description demonstrating what you learned across the Tile Setter program.',
  questions: [],
  criteria: [
    {
      title: '[PLACEHOLDER] Core skill demonstrated',
      guidance: 'Photo or description showing correct, hands-on application of tile-setting technique.',
      photoRequired: true,
      mandatoryForCertification: true,
    },
    {
      title: '[PLACEHOLDER] Safe, correct technique followed',
      guidance: 'Photo or description confirming safe, correct technique during hands-on training.',
      photoRequired: false,
      mandatoryForCertification: false,
    },
  ],
  sections: [
    module_('NFCAP-TS-APP-001', 'Introduction', [
      lesson('AF1-6MT1', 'Orientation to the Job', [L('MONDAY', 2), H('FRIDAY', 1)]),
      lesson('AF1-6MT2', 'Construction Safety Awareness', [L('TUESDAY', 2), H('FRIDAY', 1)]),
      lesson('AF1-6MT3', 'Tile Specify Safety Awareness', [L('WEDNESDAY', 1), H('FRIDAY', 1)]),
      lesson('AF1-6MT4', 'Safety Orientation, Part 1', [
        L('WEDNESDAY', 1),
        L('THURSDAY', 2),
        H('FRIDAY', 1),
      ]),
      lesson('AF1-6MT5', 'Safety Orientation, Part 2', [L('THURSDAY', 1), H('FRIDAY', 1)]),
      lesson('AF1-6MT6', 'Safety Orientation, Part 3', [L('TUESDAY', 1), H('FRIDAY', 1)]),
    ]),
    module_('NFCAP-TS-APP-002', 'Tools of the Trade', [
      lesson('AF1-6MT7', 'Hand Tool Orientation', [L('MONDAY', 3), H('FRIDAY', 1)]),
      lesson('AF1-6MT8', 'Cutting Tool Orientation', [L('TUESDAY', 2), H('FRIDAY', 1)]),
      lesson('AF1-6MT9', 'Electrical Tool Orientation', [L('WEDNESDAY', 2), H('FRIDAY', 1)]),
      lesson('AF1-6MT10', 'What to Expect on the Job', [L('THURSDAY', 3), H('FRIDAY', 1)]),
    ]),
    module_('NFCAP-TS-APP-003', 'Introduction to the Apprenticeship Function', [
      lesson('AF1-6MT11', 'Apprenticeship Program', [L('MONDAY', 2), H('FRIDAY', 1)]),
      lesson('AF1-6MT12', 'Markets That Use Tile', [L('TUESDAY', 2), H('FRIDAY', 1)]),
      lesson('AF1-6MT13', 'Related Products and Industries', [L('WEDNESDAY', 3), H('FRIDAY', 1)]),
      lesson('AF1-6MT14', 'History of Tile', [L('THURSDAY', 3), H('FRIDAY', 1)]),
    ]),
    module_('NFCAP-TS-APP-004', 'Equipments and Materials - Part 1', [
      lesson('AF1-6MT15', 'Trims and Profiles', [L('MONDAY', 3), H('FRIDAY', 1)]),
      lesson('AF1-6MT16', 'Bonding Materials', [L('TUESDAY', 3), H('FRIDAY', 1)]),
      lesson('AF1-6MT17', 'Introduction to Grouts', [L('WEDNESDAY', 3), H('FRIDAY', 1)]),
      lesson('AF1-6MT18', 'Preparation Materials', [L('THURSDAY', 3), H('FRIDAY', 1)]),
    ]),
    module_('NFCAP-TS-APP-005', 'Equipments and Materials - Part 2', [
      lesson('AF1-6MT19', 'Primers', [L('MONDAY', 3), H('FRIDAY', 1)]),
      lesson('AF1-6MT20', 'Waterproof Membranes', [L('TUESDAY', 3), H('FRIDAY', 1)]),
      lesson('AF1-6MT21', 'Crack Isolation Membranes', [L('WEDNESDAY', 2), H('FRIDAY', 1)]),
      lesson('AF1-6MT22', 'Mortar Beds and Admixtures', [L('THURSDAY', 3), H('FRIDAY', 1)]),
    ]),
    module_('NFCAP-TS-APP-006', 'Equipments and Materials - Part 3', [
      lesson('AF1-6MT23', 'Cleaners and Sealers', [L('MONDAY', 3), H('FRIDAY', 1)]),
      lesson('AF1-6MT24', 'Sealants', [L('TUESDAY', 2), H('FRIDAY', 1)]),
      lesson('AF1-6MT25', 'Reference Manuals', [L('WEDNESDAY', 2), H('FRIDAY', 1)]),
      lesson('AF1-6MT26', 'Cutting Tools Knowledge', [L('THURSDAY', 2), H('FRIDAY', 1)]),
    ]),
    module_('NFCAP-TS-APP-007', 'Equipments and Materials - Part 4', [
      lesson('AF1-6MT27', 'Hand Tools Knowledge', [L('MONDAY', 2), H('FRIDAY', 1)]),
      lesson('AF1-6MT28', 'Grinding Tools Knowledge', [L('TUESDAY', 3), H('FRIDAY', 1)]),
      lesson('AF1-6MT29', 'Mixing Tools Knowledge', [L('WEDNESDAY', 2), H('FRIDAY', 1)]),
      lesson('AF1-6MT30', 'Demolition Tools Knowledge', [L('THURSDAY', 2), H('FRIDAY', 1)]),
    ]),
    module_('NFCAP-TS-APP-008', 'Equipments and Materials - Part 5', [
      lesson('AF1-6MT31', 'Elevation Equipment', [L('MONDAY', 3), H('FRIDAY', 1)]),
      lesson('AF1-6MT32', 'Power Tools Knowledge', [L('TUESDAY', 3), H('FRIDAY', 2)]),
      lesson('AF1-6MT33', 'Warehouses', [L('WEDNESDAY', 2), H('FRIDAY', 1)]),
      lesson('AF1-6MT34', 'Orientation Review Quiz', [R('THURSDAY', 2), R('FRIDAY', 1)]),
    ]),
    module_('NFCAP-TS-APP-009', 'Program Readiness - Part 1', [
      lesson('AF1-6MT35', 'Grouts', [L('MONDAY', 2), H('FRIDAY', 1)]),
      lesson('AF1-6MT36', 'Cement Based Grouts', [L('TUESDAY', 3), H('FRIDAY', 1)]),
      lesson('AF1-6MT37', 'Epoxy Grout', [L('WEDNESDAY', 3), H('FRIDAY', 2)]),
      lesson('AF1-6MT38', 'High Performance Cement Grout', [L('THURSDAY', 2), H('FRIDAY', 1)]),
    ]),
    module_('NFCAP-TS-APP-010', 'Program Readiness - Part 2', [
      lesson('AF1-6MT39', 'Ready to Use Grout', [L('MONDAY', 3), H('FRIDAY', 1)]),
      lesson('AF1-6MT40', 'Multi-Functional Floor Machines', [L('TUESDAY', 2), H('FRIDAY', 1)]),
      lesson('AF1-6MT41', 'Grout Problems and Remedies', [L('WEDNESDAY', 3), H('FRIDAY', 1)]),
      lesson('AF1-6MT42', 'Grout Clean Up and Detailing', [L('THURSDAY', 2), H('FRIDAY', 1)]),
      lesson('AF1-6MT43', 'Grout Review Quiz', [R('FRIDAY', 2)]),
    ]),
  ],
};

const courses: SeedCourse[] = [tileSetterCourse];

// Rows this file used to seed before the hierarchy was corrected — the 4 original generic
// placeholder courses, and then (briefly) 10 fake per-week "courses" that should have been
// Sections of one Course. Deleted explicitly since `upsert` only touches slugs present in
// `courses` — it won't remove a slug that's no longer listed.
const RETIRED_COURSE_SLUGS = [
  'safety-tools',
  'flooring-fundamentals',
  'tile-installation',
  'professionalism',
  'nfcap-ts-app-001',
  'nfcap-ts-app-002',
  'nfcap-ts-app-003',
  'nfcap-ts-app-004',
  'nfcap-ts-app-005',
  'nfcap-ts-app-006',
  'nfcap-ts-app-007',
  'nfcap-ts-app-008',
  'nfcap-ts-app-009',
  'nfcap-ts-app-010',
];

async function main() {
  await prisma.course.deleteMany({ where: { slug: { in: RETIRED_COURSE_SLUGS } } });

  await prisma.pathway.upsert({
    where: { id: 'default-pathway' },
    update: {
      name: 'National Flooring Contractors Apprenticeship Program',
      description:
        'The NFCAP apprenticeship program — an umbrella for its trade courses (currently Tile Setter, code NFCAP/TS/APPREN/002).',
    },
    create: {
      id: 'default-pathway',
      name: 'National Flooring Contractors Apprenticeship Program',
      description:
        'The NFCAP apprenticeship program — an umbrella for its trade courses (currently Tile Setter, code NFCAP/TS/APPREN/002).',
      isDefault: true,
    },
  });

  for (const c of courses) {
    const course = await prisma.course.upsert({
      where: { slug: c.slug },
      update: {
        code: c.code,
        title: c.title,
        description: c.description,
        category: c.category,
        access: c.access,
        pathwayOrder: c.pathwayOrder,
        evidencePrompt: c.evidencePrompt,
      },
      create: {
        slug: c.slug,
        code: c.code,
        title: c.title,
        description: c.description,
        category: c.category,
        access: c.access,
        pathwayId: 'default-pathway',
        pathwayOrder: c.pathwayOrder,
        evidencePrompt: c.evidencePrompt,
      },
    });

    // Idempotent re-runs: wipe and recreate this course's curriculum/assessment rather than
    // trying to diff section/lesson/question lists — simplest correct approach for a seed script.
    await prisma.section.deleteMany({ where: { courseId: course.id } });
    await prisma.assessment.deleteMany({ where: { courseId: course.id } });
    await prisma.assessmentCriterion.deleteMany({ where: { courseId: course.id } });
    // Deleting the Assessment cascades its AssessmentQuestion join rows, but the shared
    // QuizQuestion bank rows themselves survive as orphans (zero attachments) unless cleaned up —
    // seed questions are never shared across courses, so any now-orphaned row is safe to delete.
    await prisma.quizQuestion.deleteMany({ where: { assessments: { none: {} } } });

    for (const [sectionIndex, section] of c.sections.entries()) {
      await prisma.section.create({
        data: {
          courseId: course.id,
          code: section.code,
          title: section.title,
          order: sectionIndex,
          lessons: {
            create: section.lessons.map((lsn, lessonIndex) => ({
              code: lsn.code,
              title: lsn.title,
              type: lsn.type,
              durationMinutes: lsn.durationMinutes,
              handsOnMinutes: lsn.handsOnMinutes,
              order: lessonIndex,
              blocks: {
                create: lessonBlocks(lsn).map((block, blockIndex) => ({
                  type: block.type,
                  content: block.content,
                  url: block.url,
                  order: blockIndex,
                })),
              },
              scheduleBlocks: {
                create: lsn.schedule.map((b, blockIndex) => ({
                  weekday: b.weekday,
                  kind: b.kind,
                  minutes: b.hours * 60,
                  order: blockIndex,
                })),
              },
            })),
          },
        },
      });
    }

    if (c.questions.length > 0) {
      await prisma.assessment.create({
        data: {
          courseId: course.id,
          passThreshold: 0.75,
          questions: {
            create: c.questions.map((q, questionIndex) => ({
              order: questionIndex,
              question: {
                create: {
                  prompt: q.prompt,
                  options: q.options,
                  correctIndex: q.correctIndex,
                },
              },
            })),
          },
        },
      });
    }

    await prisma.assessmentCriterion.createMany({
      data: c.criteria.map((criterion, criterionIndex) => ({
        courseId: course.id,
        title: criterion.title,
        guidance: criterion.guidance,
        photoRequired: criterion.photoRequired,
        mandatoryForCertification: criterion.mandatoryForCertification,
        order: criterionIndex,
      })),
    });

    console.log(`Seeded course: ${c.title} (${c.slug}) — ${c.sections.length} sections`);
  }

  // PLACEHOLDER-by-precedent content, same reasoning as the AssessmentCriterion placeholders
  // above: real WIOA eligibility-screening questions are a client/NFCAP policy decision, not an
  // engineering one, and this codebase doesn't invent WIOA compliance language. This one question
  // is the actual example drawn on the board (LRN10b-EligibilitySelfCheck.dc.html, "Question 2 of
  // 4") — not fabricated, just not the full 4-question set, since the other three were never
  // specified beyond that counter. Seeded idempotently (skip if any row already exists) so a real
  // question set can replace it later without this script fighting that content.
  const eligibilityQuestionCount = await prisma.eligibilityQuestion.count();
  if (eligibilityQuestionCount === 0) {
    await prisma.eligibilityQuestion.create({
      data: {
        prompt: 'Are you currently working, or have you worked in the last 12 months?',
        options: [
          "Yes, I'm currently working",
          'No, but I worked within the last 12 months',
          "No, it's been longer than 12 months",
        ],
        disqualifyingIndex: null,
        order: 0,
      },
    });
    console.log('Seeded 1 eligibility question (board example, LRN10b).');
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
