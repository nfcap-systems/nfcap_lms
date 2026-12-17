import { z } from 'zod';
import { getLessonAssistantAgent } from '@/lib/ai/agent';
import { lessonToText } from '@/lib/ai/lesson-text';
import { OUT_OF_SCOPE_REPLY, isOutOfScope } from '@/lib/ai/prefilter';
import { allowMessage } from '@/lib/ai/rate-limit';
import { getCourseBySlug } from '@/lib/data/courses';
import { getCourseProgress, getCourseUnlocksForLearner } from '@/lib/data/progress';
import { assertSectionUnlockedForLesson } from '@/lib/progress-gate';
import { getAuthUser } from '@/lib/supabase/server';

const MAX_TURNS = 10;

const Body = z.object({
  courseId: z.string().min(1),
  lessonId: z.string().min(1),
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(4000) }))
    .min(1),
});

const json = (error: string, status: number) =>
  Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });

const text = (body: BodyInit, kind: string) =>
  new Response(body, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'x-ai-kind': kind,
    },
  });

/** Lesson-player assistant. Order matters: access → key → rate limit → pre-filter → model. */
export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return json('unauthorized', 401);

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json('bad_request', 400);
  const { courseId, lessonId } = parsed.data;
  const messages = parsed.data.messages.slice(-MAX_TURNS);
  if (messages[messages.length - 1].role !== 'user') return json('bad_request', 400);

  // Same access rules as the lesson page — re-derived here, never trusting the client.
  const course = await getCourseBySlug(courseId);
  if (!course) return json('not_found', 404);
  const [progress, unlocks] = await Promise.all([
    getCourseProgress(user.id, courseId),
    getCourseUnlocksForLearner(user.id),
  ]);
  if (course.access === 'restricted' && !unlocks[courseId]) return json('forbidden', 403);
  if (!progress?.enrolled) return json('forbidden', 403);
  if (
    !assertSectionUnlockedForLesson(
      course,
      progress.lessonTimeByLessonId,
      lessonId,
      progress.completedLessonIds,
    )
  ) {
    return json('forbidden', 403);
  }
  const lesson = course.sections.flatMap((s) => s.lessons).find((l) => l.id === lessonId);
  if (!lesson) return json('not_found', 404);

  if (!process.env.MOONSHOT_API_KEY) return json('unavailable', 503);
  if (!allowMessage(user.id)) return json('rate_limited', 429);

  const question = messages[messages.length - 1].content;
  if (isOutOfScope(question)) return text(OUT_OF_SCOPE_REPLY, 'refusal');

  try {
    const result = await getLessonAssistantAgent().stream(
      messages.map((m) =>
        m.role === 'user'
          ? { role: 'user' as const, content: m.content }
          : { role: 'assistant' as const, content: m.content },
      ),
      {
        // Placeholder prompt — Step 3 replaces it with the full rules.
        instructions: `Answer only from the lesson text below.\n\n${lessonToText(lesson)}`,
      },
    );
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          for await (const chunk of result.textStream) controller.enqueue(enc.encode(chunk));
          controller.close();
        } catch (e) {
          controller.error(e);
        }
      },
    });
    return text(body, 'answer');
  } catch {
    return json('unavailable', 503);
  }
}
