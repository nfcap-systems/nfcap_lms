'use server';

import {
  deleteConversation,
  getMessages,
  listConversations,
  type AiScope,
  type StoredMessage,
} from '@/lib/data/aiConversations';
import { getRole } from '@/lib/supabase/server';
import { requireUser } from './guard';

/** Learner-facing history actions for the AI assistant. Expected failures return `{ ok: false }`
 * rather than throwing (CLAUDE.md error-handling convention); a foreign id looks like not-found. */
type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

async function ctx() {
  const user = await requireUser();
  return { userId: user.id, role: getRole(user) ?? '' };
}

export async function listMyAiConversations(
  scope: AiScope,
): Promise<Result<{ items: { id: string; title: string; updatedAt: string }[] }>> {
  try {
    const rows = await listConversations(await ctx(), scope);
    return { ok: true, items: rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() })) };
  } catch {
    return { ok: false, error: 'Could not load your chats.' };
  }
}

export async function getMyAiConversation(id: string): Promise<Result<{ messages: StoredMessage[] }>> {
  try {
    const messages = await getMessages(await ctx(), id);
    return messages ? { ok: true, messages } : { ok: false, error: 'Chat not found.' };
  } catch {
    return { ok: false, error: 'Could not open that chat.' };
  }
}

export async function deleteMyAiConversation(id: string): Promise<Result<object>> {
  try {
    return (await deleteConversation(await ctx(), id))
      ? { ok: true }
      : { ok: false, error: 'Chat not found.' };
  } catch {
    return { ok: false, error: 'Could not delete that chat.' };
  }
}
