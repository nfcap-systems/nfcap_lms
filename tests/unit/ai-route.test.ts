import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  user: vi.fn(),
  course: vi.fn(),
  progress: vi.fn(),
  unlocks: vi.fn(),
  progressMap: vi.fn(),
  gate: vi.fn(),
  stream: vi.fn(),
  load: vi.fn(),
  save: vi.fn(),
  role: vi.fn(),
  allCourses: vi.fn(),
}));
vi.mock('@/lib/supabase/server', () => ({ getAuthUser: m.user, getRole: () => m.role() }));
vi.mock('@/lib/data/aiConversations', () => ({ loadRecent: m.load, saveTurn: m.save }));
vi.mock('@/lib/data/courses', () => ({ getCourseBySlug: m.course, getAllCourses: m.allCourses }));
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
  message: 'What is thinset?',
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
  m.role.mockReturnValue('LEARNER');
  m.allCourses.mockResolvedValue([]);
  m.course.mockResolvedValue(course());
  m.progress.mockResolvedValue({
    enrolled: true,
    lessonTimeByLessonId: {},
    completedLessonIds: [],
  });
  m.unlocks.mockResolvedValue({});
  m.gate.mockReturnValue(true);
  m.load.mockResolvedValue([]);
  m.save.mockResolvedValue(undefined);
});

describe('POST /api/ai/lesson-assistant — access', () => {
  it('401 without a session', async () => {
    m.user.mockResolvedValue(null);
    expect((await call(body())).status).toBe(401);
  });
  it('400 on a bad body or an empty message', async () => {
    expect((await call({ nope: 1 })).status).toBe(400);
    expect((await call(body({ message: '' }))).status).toBe(400);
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
    const res = await call(body({ message: 'Am I WIOA eligible?' }));
    expect(res.headers.get('x-ai-kind')).toBe('refusal');
    expect(m.stream).not.toHaveBeenCalled();
  });
  it('streams a grounded answer with a citation trailer', async () => {
    model('Thinset is mortar.');
    const res = await call(body());
    expect(await res.text()).toBe(`Thinset is mortar.${TRAILER_SEPARATOR}{"cite":"Lesson One"}`);
  });
  it('marks progress answers instead of citing', async () => {
    model('You have done 0 lessons.', [{}]);
    const res = await call(body({ message: 'where am I?' }));
    expect(await res.text()).toBe(`You have done 0 lessons.${TRAILER_SEPARATOR}{"progress":true}`);
  });
  it('sends the model the last 10 turns: 9 stored + the new question', async () => {
    model('ok');
    m.load.mockResolvedValue(
      Array.from({ length: 9 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `t${i}` })),
    );
    await (await call(body({ conversationId: 'k1' }))).text();
    expect(m.load).toHaveBeenCalledWith(
      { userId: 'u1', role: 'LEARNER' },
      'k1',
      { courseId: 'c1', lessonId: 'l1' },
      9,
    );
    expect(m.stream.mock.calls[0][0]).toHaveLength(10);
    expect(m.stream.mock.calls[0][0][9]).toEqual({ role: 'user', content: 'What is thinset?' });
  });
  it('adds no trailer to a not-found answer', async () => {
    model('I couldn’t find this in your course material.');
    expect(await (await call(body())).text()).not.toContain(TRAILER_SEPARATOR);
  });
  it('503 when the model call fails', async () => {
    m.stream.mockRejectedValue(new Error('boom'));
    expect((await call(body())).status).toBe(503);
    expect(m.save).not.toHaveBeenCalled();
  });
});

describe('POST /api/ai/lesson-assistant — saved history', () => {
  it('404, no model call, when the conversation is foreign / unknown / another scope', async () => {
    m.load.mockResolvedValue(null);
    expect((await call(body({ conversationId: 'other' }))).status).toBe(404);
    expect(m.stream).not.toHaveBeenCalled();
    expect(m.save).not.toHaveBeenCalled();
  });
  it('saves a streamed answer with its citation, under the id echoed in the header', async () => {
    model('Thinset is mortar.');
    const res = await call(body({ conversationId: 'k1' }));
    await res.text();
    expect(res.headers.get('x-ai-conversation')).toBe('k1');
    expect(m.save).toHaveBeenCalledWith(
      { userId: 'u1', role: 'LEARNER' },
      {
        id: 'k1',
        scope: { courseId: 'c1', lessonId: 'l1' },
        question: 'What is thinset?',
        answer: 'Thinset is mortar.',
        meta: { kind: 'answer', progress: false, cite: 'Lesson One', href: undefined },
      },
    );
  });
  it('generates an id for a new chat without loading anything', async () => {
    model('Thinset is mortar.');
    const res = await call(body());
    await res.text();
    expect(res.headers.get('x-ai-conversation')).toMatch(/^[0-9a-f-]{36}$/);
    expect(m.load).not.toHaveBeenCalled();
  });
  it('saves a pre-filter refusal as a refusal', async () => {
    const res = await call(body({ message: 'Am I WIOA eligible?' }));
    expect(res.headers.get('x-ai-conversation')).toBeTruthy();
    expect(m.save.mock.calls[0][1].meta).toEqual({ kind: 'refusal' });
  });
});

describe('POST /api/ai/lesson-assistant — header panel (no lesson)', () => {
  const panel = (over: object = {}) => body({ courseId: undefined, lessonId: undefined, ...over });
  it('loads history with a null scope (a list separate from any lesson)', async () => {
    model('ok');
    m.progressMap.mockResolvedValue({});
    await (await call(panel({ conversationId: 'k1' }))).text();
    expect(m.load.mock.calls[0][2]).toBeNull();
  });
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
    const res = await call(panel({ message: 'wioa funding?' }));
    expect(res.headers.get('x-ai-kind')).toBe('refusal');
    expect(m.stream).not.toHaveBeenCalled();
  });
});

describe('POST /api/ai/lesson-assistant — admin panel', () => {
  const panel = (over: object = {}) =>
    body({ courseId: undefined, lessonId: undefined, message: 'which lessons mention thinset?', ...over });
  const draft = { ...course(), id: 'draft-1', title: 'Draft Course' };

  beforeEach(() => {
    m.role.mockReturnValue('ADMIN');
    m.allCourses.mockResolvedValue([draft]);
    m.progressMap.mockResolvedValue({});
  });

  it('puts every course (drafts, ungated, no enrollment) in the prompt and links the editor', async () => {
    m.gate.mockReturnValue(false);
    model('Thinset is mortar.\nSOURCE: l1');
    const res = await call(panel());
    expect(await res.text()).toBe(
      `Thinset is mortar.\nSOURCE: l1${TRAILER_SEPARATOR}{"cite":"Draft Course › undefined › Lesson One","href":"/admin/courses/draft-1/edit?lesson=l1"}`,
    );
    const { instructions } = m.stream.mock.calls[0][1];
    expect(instructions).toContain('Thinset is mortar.');
    expect(instructions).toContain('/admin/wioa/boards'); // the portal guide
    expect(Object.keys(m.stream.mock.calls[0][1].toolsets.app)).toEqual(['getTotals']);
    expect(m.progressMap).not.toHaveBeenCalled();
  });
  it('sends a totals answer with no progress marker', async () => {
    model('**2 learners** are enrolled.', [{}]);
    expect(await (await call(panel({ message: 'how many learners?' }))).text()).toBe(
      '**2 learners** are enrolled.',
    );
  });
  it('skips the WIOA pre-filter so portal how-to reaches the model', async () => {
    model('See [Email Template](/admin/wioa/email-template).');
    await (await call(panel({ message: 'where is the wioa email template?' }))).text();
    expect(m.stream).toHaveBeenCalled();
  });
  it.each(['LEARNER', 'WIOA_COORDINATOR', 'PARTNER_STAFF'])(
    'never gives %s the all-courses material',
    async (role) => {
      m.role.mockReturnValue(role);
      m.progressMap.mockResolvedValue({});
      model('x');
      await call(panel());
      expect(m.allCourses).not.toHaveBeenCalled();
      expect(m.stream.mock.calls[0][1].instructions).not.toContain('Thinset is mortar.');
    },
  );
  it('reports lessons the cap cut, even on a not-found answer', async () => {
    const big = {
      ...course(),
      sections: [
        {
          lessons: ['a', 'b'].map((id) => ({
            id,
            title: id,
            blocks: [{ id: 'b', type: 'text', content: 'x'.repeat(29_000), items: [], order: 1 }],
          })),
        },
        {
          lessons: ['c'].map((id) => ({
            id,
            title: id,
            blocks: [{ id: 'b', type: 'text', content: 'x'.repeat(29_000), items: [], order: 1 }],
          })),
        },
      ],
    };
    m.allCourses.mockResolvedValue([big]);
    model('I couldn’t find this in your course material.');
    const out = await (await call(panel())).text();
    expect(out).toContain(`${TRAILER_SEPARATOR}{"dropped":1}`);
    expect(m.save.mock.calls[0][1].meta.dropped).toBe(1);
  });
});
