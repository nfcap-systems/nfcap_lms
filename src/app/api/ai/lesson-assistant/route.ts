import { z } from 'zod';
import { getLessonAssistantAgent } from '@/lib/ai/agent';
import { lessonToText } from '@/lib/ai/lesson-text';
import { ADMIN_GUIDE } from '@/lib/ai/admin-guide';
import { makeTotalsTool } from '@/lib/ai/admin-totals';
import { buildAdminMaterial, buildMaterial } from '@/lib/ai/material';
import { buildAdminInstructions, buildInstructions, buildMaterialInstructions } from '@/lib/ai/prompt';
import { makeProgressTool } from '@/lib/ai/progress-tool';
import { TRAILER_SEPARATOR, isLessonGrounded, splitSource, type Trailer } from '@/lib/ai/protocol';
import { OUT_OF_SCOPE_REPLY, isOutOfScope } from '@/lib/ai/prefilter';
import { allowMessage, msUntilAllowed } from '@/lib/ai/rate-limit';
import { getAllCourses, getCourseBySlug } from '@/lib/data/courses';
import {
  getCourseProgress,
  getCourseUnlocksForLearner,
  getLearnerProgressMap,
} from '@/lib/data/progress';
import { assertSectionUnlockedForLesson } from '@/lib/progress-gate';
import { loadRecent, saveTurn, type AiMeta, type AiScope } from '@/lib/data/aiConversations';
import { getAuthUser, getRole } from '@/lib/supabase/server';

const MAX_TURNS = 10;

// With courseId + lessonId: the lesson-player widget (that lesson's text). With neither: the
// header panel (all the learner's unlocked course material). Anything else is malformed.
const Body = z
  .object({
    courseId: z.string().min(1).optional(),
    lessonId: z.string().min(1).optional(),
    conversationId: z.string().min(1).max(100).optional(),
    message: z.string().min(1).max(4000),
  })
  .refine((b) => !!b.courseId === !!b.lessonId);

const json = (error: string, status: number) =>
  Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });

const text = (body: BodyInit, kind: string, conversationId: string) =>
  new Response(body, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'x-ai-kind': kind,
      'x-ai-conversation': conversationId,
    },
  });

type Scope = {
  instructions: string;
  /** The learner's own progress, or (admin panel) portal-wide counts. */
  tools: Record<string, ReturnType<typeof makeProgressTool | typeof makeTotalsTool>>;
  /** Builds the citation trailer for a lesson-grounded answer (null → no chip). */
  cite: (sourceId: string | null) => Trailer | null;
};

/** Assistant. Order matters: access → key → rate limit → pre-filter → model. */
export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return json('unauthorized', 401);

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json('bad_request', 400);
  const { courseId, lessonId, conversationId, message: question } = parsed.data;
  const ctx = { userId: user.id, role: getRole(user) ?? '' };
  const aiScope: AiScope = courseId && lessonId ? { courseId, lessonId } : null;

  let lessonScope: Scope | null = null;
  if (courseId && lessonId) {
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
    lessonScope = {
      instructions: buildInstructions(lessonToText(lesson)),
      tools: { getMyProgress: makeProgressTool([{ course, progress }]) },
      cite: () => ({ cite: lesson.title }),
    };
  }

  // History comes from the DB, never the client. Foreign, unknown and other-scope ids all 404 alike.
  const history = conversationId ? await loadRecent(ctx, conversationId, aiScope, MAX_TURNS - 1) : [];
  if (!history) return json('not_found', 404);
  // A new chat's id is minted here; the row is only written once a turn succeeds.
  const convId = conversationId ?? crypto.randomUUID();
  const save = (answer: string, meta: AiMeta) =>
    saveTurn(ctx, { id: convId, scope: aiScope, question, answer, meta });

  if (!process.env.MOONSHOT_API_KEY) return json('unavailable', 503);
  if (!allowMessage(user.id)) {
    return Response.json(
      { error: 'rate_limited', retryAfterSec: Math.ceil(msUntilAllowed(user.id) / 1000) },
      { status: 429, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  // The pre-filter would block admin how-to ("where is the WIOA email template?"); the admin prompt
  // limits answers to course text + the portal guide instead.
  const isAdmin = ctx.role === 'ADMIN';
  if (!isAdmin && isOutOfScope(question)) {
    await save(OUT_OF_SCOPE_REPLY, { kind: 'refusal' }).catch((e) => console.error('[ai] save failed', e));
    return text(OUT_OF_SCOPE_REPLY, 'refusal', convId);
  }

  try {
    let scope = lessonScope;
    let dropped = 0;
    if (!scope && isAdmin) {
      // Role comes from the session, never the request. Every course, drafts included, ungated.
      const material = buildAdminMaterial(await getAllCourses());
      dropped = material.dropped;
      scope = {
        instructions: buildAdminInstructions(material.text, ADMIN_GUIDE),
        tools: { getTotals: makeTotalsTool() },
        cite: (id) => {
          const ref = id ? material.lessons.get(id) : undefined;
          return ref ? { cite: ref.title, href: ref.href } : null;
        },
      };
    }
    if (!scope) {
      // Header panel: only courses the learner is enrolled in; locked content is filtered out
      // inside buildMaterial, so it never reaches the prompt.
      const [progressMap, unlocks] = await Promise.all([
        getLearnerProgressMap(user.id),
        getCourseUnlocksForLearner(user.id),
      ]);
      const loaded = await Promise.all(
        Object.entries(progressMap)
          .filter(([, progress]) => progress.enrolled)
          .map(async ([slug, progress]) => ({ course: await getCourseBySlug(slug), progress })),
      );
      const items = loaded.flatMap((i) =>
        i.course ? [{ course: i.course, progress: i.progress }] : [],
      );
      const material = buildMaterial(items, unlocks);
      scope = {
        instructions: buildMaterialInstructions(material.text),
        tools: { getMyProgress: makeProgressTool(items) },
        cite: (id) => {
          const ref = id ? material.lessons.get(id) : undefined;
          return ref ? { cite: ref.title, href: ref.href } : null;
        },
      };
    }

    const result = await getLessonAssistantAgent().stream(
      [...history, { role: 'user' as const, content: question }].map((m) =>
        m.role === 'user'
          ? { role: 'user' as const, content: m.content }
          : { role: 'assistant' as const, content: m.content },
      ),
      {
        // Stop button (client abort) and a hard ceiling — Kimi latency spikes to 30–50s at times.
        abortSignal: AbortSignal.any([request.signal, AbortSignal.timeout(45_000)]),
        instructions: scope.instructions,
        toolsets: { app: scope.tools },
      },
    );
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          let answer = '';
          for await (const chunk of result.textStream) {
            answer += chunk;
            controller.enqueue(enc.encode(chunk));
          }
          // Trailer is added here, not by the model: a citation only for lesson-grounded answers,
          // a progress marker when the progress tool ran.
          const usedTools = (await result.toolCalls).length > 0;
          const { text: answerText, sourceId } = splitSource(answer);
          // An admin totals answer carries its own page link: no marker, and the lesson cap is irrelevant.
          const totals = isAdmin && usedTools && !lessonScope;
          const trailer = totals
            ? null
            : usedTools
            ? { progress: true }
            : isLessonGrounded(answerText, false)
              ? scope.cite(sourceId)
              : null;
          // Admin: say so when the cap cut lessons, even on a not-found answer (that is when it matters).
          const cut = totals ? 0 : dropped;
          const out: Trailer | null = cut ? { ...trailer, dropped: cut } : trailer;
          if (out) controller.enqueue(enc.encode(TRAILER_SEPARATOR + JSON.stringify(out)));
          // Saved before close, so the client's "done" means the chat is resumable.
          await save(answerText, {
            kind: 'answer',
            progress: usedTools && !totals,
            cite: trailer && 'cite' in trailer ? trailer.cite : undefined,
            href: trailer && 'href' in trailer ? trailer.href : undefined,
            dropped: cut || undefined,
          }).catch((e) => console.error('[ai] save failed', e));
          controller.close();
        } catch (e) {
          controller.error(e);
        }
      },
    });
    return text(body, 'answer', convId);
  } catch {
    return json('unavailable', 503);
  }
}
