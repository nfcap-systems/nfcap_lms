import { withRlsContext, type SessionContext } from '@/lib/db/rls';

/** Saved AI chats (docs/plans/ai-chat-history-design.md). Every read/write goes through
 * withRlsContext, so the owner-only policy applies; the `userId` filters below are a second guard. */

/** null = header panel (course-wide); otherwise that lesson's widget. */
export type AiScope = { courseId: string; lessonId: string } | null;
export type AiMeta = {
  kind: 'answer' | 'refusal';
  progress?: boolean;
  cite?: string;
  href?: string;
  dropped?: number;
};
export type StoredMessage = { role: 'user' | 'assistant'; text: string; meta: AiMeta | null };

const scopeWhere = (s: AiScope) => ({ courseId: s?.courseId ?? null, lessonId: s?.lessonId ?? null });
const role = (r: 'USER' | 'ASSISTANT') => (r === 'USER' ? ('user' as const) : ('assistant' as const));

/** Last `limit` messages, oldest first. null = unknown, foreign, or a different scope (same answer). */
export function loadRecent(ctx: SessionContext, id: string, scope: AiScope, limit: number) {
  return withRlsContext(ctx, async (tx) => {
    const c = await tx.aiConversation.findFirst({
      where: { id, userId: ctx.userId, ...scopeWhere(scope) },
      select: {
        messages: { orderBy: { createdAt: 'desc' }, take: limit, select: { role: true, content: true } },
      },
    });
    return c ? c.messages.reverse().map((m) => ({ role: role(m.role), content: m.content })) : null;
  });
}

/** Creates the conversation (explicit id) on its first turn, then appends the user+assistant pair. */
export function saveTurn(
  ctx: SessionContext,
  a: { id: string; scope: AiScope; question: string; answer: string; meta: AiMeta },
) {
  return withRlsContext(ctx, async (tx) => {
    const now = Date.now();
    await tx.aiConversation.upsert({
      where: { id: a.id },
      create: { id: a.id, userId: ctx.userId, ...scopeWhere(a.scope), title: a.question.trim().slice(0, 60) },
      update: {},
    });
    await tx.aiMessage.createMany({
      data: [
        { conversationId: a.id, role: 'USER', content: a.question, createdAt: new Date(now) },
        { conversationId: a.id, role: 'ASSISTANT', content: a.answer, meta: a.meta, createdAt: new Date(now + 1) },
      ],
    });
    await tx.aiConversation.update({ where: { id: a.id }, data: { updatedAt: new Date() } });
  });
}

export function listConversations(ctx: SessionContext, scope: AiScope) {
  return withRlsContext(ctx, (tx) =>
    tx.aiConversation.findMany({
      where: { userId: ctx.userId, ...scopeWhere(scope) },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, title: true, updatedAt: true },
    }),
  );
}

export function getMessages(ctx: SessionContext, id: string) {
  return withRlsContext(ctx, async (tx) => {
    const c = await tx.aiConversation.findFirst({
      where: { id, userId: ctx.userId },
      select: { messages: { orderBy: { createdAt: 'asc' }, select: { role: true, content: true, meta: true } } },
    });
    return c
      ? c.messages.map((m): StoredMessage => ({ role: role(m.role), text: m.content, meta: m.meta as AiMeta | null }))
      : null;
  });
}

export function deleteConversation(ctx: SessionContext, id: string) {
  return withRlsContext(ctx, async (tx) => {
    const { count } = await tx.aiConversation.deleteMany({ where: { id, userId: ctx.userId } });
    return count > 0;
  });
}
