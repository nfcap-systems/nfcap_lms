import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { getQuizForAttempt } from '@/lib/data/quiz';
import { updateAssessmentSettings } from '@/lib/actions/curriculum';
import { mockAuthUser } from '../setup/auth-mock';
import { createCourse, fakeUserId } from '../setup/fixtures';

async function createCourseWithQuestions(count: number, slug?: string) {
  const course = await createCourse({ slug });
  const assessment = await prisma.assessment.create({
    data: { courseId: course.id, passThreshold: 0.75 },
  });
  for (let i = 0; i < count; i++) {
    const question = await prisma.quizQuestion.create({
      data: { prompt: `Question ${i}`, options: ['A', 'B', 'C'], correctIndex: 0 },
    });
    await prisma.assessmentQuestion.create({
      data: { assessmentId: assessment.id, questionId: question.id, order: i },
    });
  }
  return { course, assessment };
}

describe('getQuizForAttempt — question-bank draw/shuffle', () => {
  it("returns every question in stored order when neither setting is configured (today's behavior, unchanged)", async () => {
    const { course } = await createCourseWithQuestions(5);
    const result = await getQuizForAttempt(course.slug);
    expect(result?.questions).toHaveLength(5);
    expect(result?.questions.map((q) => q.prompt)).toEqual([
      'Question 0',
      'Question 1',
      'Question 2',
      'Question 3',
      'Question 4',
    ]);
  });

  it('draws exactly questionsPerAttempt questions from a larger pool', async () => {
    const { course, assessment } = await createCourseWithQuestions(10);
    await prisma.assessment.update({
      where: { id: assessment.id },
      data: { questionsPerAttempt: 4 },
    });
    const result = await getQuizForAttempt(course.slug);
    expect(result?.questions).toHaveLength(4);
    // Every drawn question must actually come from the real pool, not be fabricated.
    const prompts = new Set(Array.from({ length: 10 }, (_, i) => `Question ${i}`));
    for (const q of result!.questions) expect(prompts.has(q.prompt)).toBe(true);
  });

  it('shuffles order when randomizeOrder is set, without changing which questions appear', async () => {
    const { course, assessment } = await createCourseWithQuestions(8);
    await prisma.assessment.update({
      where: { id: assessment.id },
      data: { randomizeOrder: true },
    });
    // A single draw can legitimately land back in the original order by chance — draw repeatedly
    // and require at least one different order, rather than asserting on one draw.
    let sawDifferentOrder = false;
    for (let i = 0; i < 20; i++) {
      const result = await getQuizForAttempt(course.slug);
      expect(result?.questions).toHaveLength(8);
      const prompts = result!.questions.map((q) => q.prompt);
      if (prompts.join() !== Array.from({ length: 8 }, (_, j) => `Question ${j}`).join()) {
        sawDifferentOrder = true;
        break;
      }
    }
    expect(sawDifferentOrder).toBe(true);
  });
});

describe('updateAssessmentSettings', () => {
  beforeEach(() => {
    mockAuthUser('ADMIN', fakeUserId());
  });

  it('persists all four settings together', async () => {
    const { course, assessment } = await createCourseWithQuestions(6);
    await updateAssessmentSettings(course.slug, {
      passThreshold: 0.9,
      maxAttempts: 3,
      questionsPerAttempt: 4,
      randomizeOrder: true,
    });
    const updated = await prisma.assessment.findUniqueOrThrow({ where: { id: assessment.id } });
    expect(updated).toMatchObject({
      passThreshold: 0.9,
      maxAttempts: 3,
      questionsPerAttempt: 4,
      randomizeOrder: true,
    });
  });

  it('rejects a non-admin', async () => {
    mockAuthUser('LEARNER', fakeUserId());
    const { course } = await createCourseWithQuestions(2);
    await expect(
      updateAssessmentSettings(course.slug, {
        passThreshold: 0.5,
        maxAttempts: null,
        questionsPerAttempt: null,
        randomizeOrder: false,
      }),
    ).rejects.toThrow();
  });
});
