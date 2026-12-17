import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  user: vi.fn(),
  course: vi.fn(),
  progress: vi.fn(),
  unlocks: vi.fn(),
  progressMap: vi.fn(),
  gate: vi.fn(),
  stream: vi.fn(),
}));
vi.mock('@/lib/supabase/server', () => ({ getAuthUser: m.user }));
vi.mock('@/lib/data/courses', () => ({ getCourseBySlug: m.course }));
vi.mock('@/lib/data/progress', () => ({
  getCourseProgress: m.progress,
  getCourseUnlocksForLearner: m.unlocks,
  getLearnerProgressMap: m.progressMap,
}));
vi.mock('@/lib/progress-gate', () => ({ assertSectionUnlockedForLesson: m.gate }));
vi.mock('@/lib/ai/agent', () => ({ getLessonAssistantAgent: () => ({ stream: m.stream }) }));

import { POST } from '@/app/api/ai/lesson-assistant/route';
import { MAX_MESSAGES, resetRateLimitForTests } from '@/lib/ai/rate-limit';
import { TRAILER_SEPARATOR } from '@/lib/ai/protocol';

const course = (access = 'open') => ({
  id: 'c1',
  title: 'Course',
  access,
  sections: [
    {
      lessons: [
        {
          id: 'l1',
          title: 'Lesson One',
          blocks: [{ id: 'b', type: 'text', content: 'Thinset is mortar.', items: [], order: 1 }],
        },
      ],
    },
  ],
});
const body = (over: object = {}) => ({
  courseId: 'c1',
  lessonId: 'l1',
  messages: [{ role: 'user', content: 'What is thinset?' }],
  ...over,
});
const call = (b: unknown) =>
  POST(
    new Request('http://x/api/ai/lesson-assistant', { method: 'POST', body: JSON.stringify(b) }),
  );
const model = (text: string, toolCalls: unknown[] = []) =>
  m.stream.mockResolvedValue({
    textStream: (async function* () {
      yield text;
    })(),
    toolCalls: Promise.resolve(toolCalls),
  });

beforeEach(() => {
  vi.clearAllMocks();
  resetRateLimitForTests();
  process.env.MOONSHOT_API_KEY = 'test';
  m.user.mockResolvedValue({ id: 'u1' });
  m.course.mockResolvedValue(course());
  m.progress.mockResolvedValue({
    enrolled: true,
    lessonTimeByLessonId: {},
    completedLessonIds: [],
  });
  m.unlocks.mockResolvedValue({});
  m.gate.mockReturnValue(true);
});

describe('POST /api/ai/lesson-assistant — access', () => {
  it('401 without a session', async () => {
    m.user.mockResolvedValue(null);
    expect((await call(body())).status).toBe(401);
  });
  it('400 on a bad body or when the last turn is not the learner', async () => {
    expect((await call({ nope: 1 })).status).toBe(400);
    expect((await call(body({ messages: [{ role: 'assistant', content: 'hi' }] }))).status).toBe(
      400,
    );
  });
  it('404 for an unknown course or lesson', async () => {
    m.course.mockResolvedValue(undefined);
    expect((await call(body())).status).toBe(404);
    m.course.mockResolvedValue(course());
    expect((await call(body({ lessonId: 'nope' }))).status).toBe(404);
  });
  it('403 for a restricted course that is not unlocked, even if enrolled', async () => {
    m.course.mockResolvedValue(course('restricted'));
    expect((await call(body())).status).toBe(403);
    m.unlocks.mockResolvedValue({ c1: true });
    expect((await call(body())).status).toBe(200);
  });
  it('403 when not enrolled', async () => {
    m.progress.mockResolvedValue(undefined);
    expect((await call(body())).status).toBe(403);
  });
  it('403 when the module gate is closed', async () => {
    m.gate.mockReturnValue(false);
    expect((await call(body())).status).toBe(403);
    expect(m.stream).not.toHaveBeenCalled();
  });
});

describe('POST /api/ai/lesson-assistant — behaviour', () => {
  it('503 without an API key', async () => {
    delete process.env.MOONSHOT_API_KEY;
    expect((await call(body())).status).toBe(503);
  });
  it('429 over the cap, with a retry time', async () => {
    model('ok');
    for (let i = 0; i < MAX_MESSAGES; i++) await (await call(body())).text();
    const res = await call(body());
    expect(res.status).toBe(429);
    expect((await res.json()).retryAfterSec).toBeGreaterThan(0);
  });
  it('refuses out-of-scope questions without calling the model', async () => {
    const res = await call(body({ messages: [{ role: 'user', content: 'Am I WIOA eligible?' }] }));
    expect(res.headers.get('x-ai-kind')).toBe('refusal');
    expect(m.stream).not.toHaveBeenCalled();
  });
  it('streams a grounded answer with a citation trailer', async () => {
    model('Thinset is mortar.');
    const res = await call(body());
    expect(await res.text()).toBe(`Thinset is mortar.${TRAILER_SEPARATOR}{"cite":"Lesson One"}`);
  });
  it('marks progress answers instead of citing, and sends only the last 10 turns', async () => {
    model('You have done 0 lessons.', [{}]);
    const turns = Array.from({ length: 14 }, (_, i) => ({
      role: i % 2 ? 'assistant' : 'user',
      content: `t${i}`,
    }));
    turns.push({ role: 'user', content: 'where am I?' });
    const res = await call(body({ messages: turns }));
    expect(await res.text()).toBe(`You have done 0 lessons.${TRAILER_SEPARATOR}{"progress":true}`);
    expect(m.stream.mock.calls[0][0]).toHaveLength(10);
  });
  it('adds no trailer to a not-found answer', async () => {
    model('I couldn’t find this in your course material.');
    expect(await (await call(body())).text()).not.toContain(TRAILER_SEPARATOR);
  });
  it('503 when the model call fails', async () => {
    m.stream.mockRejectedValue(new Error('boom'));
    expect((await call(body())).status).toBe(503);
  });
});

describe('POST /api/ai/lesson-assistant — header panel (no lesson)', () => {
  const panel = (over: object = {}) => body({ courseId: undefined, lessonId: undefined, ...over });
  beforeEach(() =>
    m.progressMap.mockResolvedValue({
      c1: { enrolled: true, lessonTimeByLessonId: {}, completedLessonIds: [] },
    }),
  );

  it('400 when only one of courseId / lessonId is sent', async () => {
    expect((await call(panel({ courseId: 'c1' }))).status).toBe(400);
    expect((await call(panel({ lessonId: 'l1' }))).status).toBe(400);
  });
  it('puts enrolled course text in the prompt and cites the lesson the model names, with a link', async () => {
    model('Thinset is mortar.\nSOURCE: l1');
    const res = await call(panel());
    expect(await res.text()).toBe(
      `Thinset is mortar.\nSOURCE: l1${TRAILER_SEPARATOR}{"cite":"Lesson One","href":"/learner/courses/c1/learn/l1"}`,
    );
    expect(m.stream.mock.calls[0][1].instructions).toContain('[l1] Course');
  });
  it('drops the citation when the model names an id that is not in the material', async () => {
    model('Something.\nSOURCE: made-up');
    expect(await (await call(panel())).text()).not.toContain(TRAILER_SEPARATOR);
  });
  it('keeps locked text out of the prompt (module gate closed, restricted course not unlocked)', async () => {
    m.gate.mockReturnValue(false);
    model('x');
    await call(panel());
    expect(m.stream.mock.calls[0][1].instructions).not.toContain('Thinset is mortar.');
    m.gate.mockReturnValue(true);
    m.course.mockResolvedValue(course('restricted'));
    await call(panel());
    expect(m.stream.mock.calls[1][1].instructions).not.toContain('Thinset is mortar.');
  });
  it('still refuses out-of-scope questions without the model', async () => {
    const res = await call(panel({ messages: [{ role: 'user', content: 'wioa funding?' }] }));
    expect(res.headers.get('x-ai-kind')).toBe('refusal');
    expect(m.stream).not.toHaveBeenCalled();
  });
});
