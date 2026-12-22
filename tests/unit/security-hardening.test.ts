import { describe, expect, it } from 'vitest';
import { csvEscape, safeFileName, safePath } from '@/lib/safe';
import { prisma } from '@/lib/prisma';
import { recordQuizAttempt } from '@/lib/actions/progress';
import { mockAuthUser } from '../setup/auth-mock';
import { createCourse, fakeUserId } from '../setup/fixtures';

describe('untrusted input guards', () => {
  it('safePath keeps in-site paths and drops everything else', () => {
    expect(safePath('/learner?x=1#y')).toBe('/learner?x=1#y');
    for (const bad of ['', 'https://evil.com', 'javascript:alert(1)', '//evil.com']) {
      expect(safePath(bad)).toBe('/');
    }
    for (const bad of ['/\\evil.com', '/\t/evil.com', '/.//evil.com']) {
      expect(safePath(bad)).toBe('/');
    }
  });

  it('safeFileName cannot contain a path separator', () => {
    expect(safeFileName('../../a b.pdf')).not.toMatch(/[\\/ ]/);
  });

  it('csvEscape defuses formulas', () => {
    expect(csvEscape('=1+1')).toBe("'=1+1");
    expect(csvEscape('Ann, B')).toBe('"Ann, B"');
  });
});

describe('recordQuizAttempt grades on the server', () => {
  it('scores the chosen options and reveals answers only when allowed', async () => {
    mockAuthUser('LEARNER', fakeUserId());
    const course = await createCourse();
    const assessment = await prisma.assessment.create({
      data: { courseId: course.id, passThreshold: 0.75, maxAttempts: 2 },
    });
    const ids: string[] = [];
    for (const order of [0, 1]) {
      const q = await prisma.quizQuestion.create({
        data: { prompt: `Q${order}`, options: ['A', 'B'], correctIndex: 0 },
      });
      await prisma.assessmentQuestion.create({
        data: { assessmentId: assessment.id, questionId: q.id, order },
      });
      ids.push(q.id);
    }
    const [a, b] = ids;

    expect(await recordQuizAttempt(course.slug, { [a]: 0 })).toMatchObject({ ok: false });

    const first = await recordQuizAttempt(course.slug, { [a]: 0, [b]: 1 });
    expect(first).toMatchObject({ ok: true, scorePercent: 50, passed: false, wrongIds: [b] });
    expect(first.ok && first.answerKey).toBeUndefined();

    const last = await recordQuizAttempt(course.slug, { [a]: 1, [b]: 1 });
    expect(last).toMatchObject({ scorePercent: 0, answerKey: { [a]: 0, [b]: 0 } });
  });
});
