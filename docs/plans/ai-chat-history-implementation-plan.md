# AI Chat History Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Save each learner's AI assistant chats server-side, owner-only, with a History view to resume/delete, and 90-day retention.

**Architecture:** Two new tables (`AiConversation`, `AiMessage`) with owner-only forced RLS, all learner access through `withRlsContext`. The existing route loads history from the DB and saves each completed turn. `LessonAssistant.tsx` gets a History view backed by three server actions.

**Tech Stack:** Next.js 16 route + server actions, Prisma 7, Supabase Postgres (RLS), Vitest.

**Spec:** `docs/plans/ai-chat-history-design.md`

## Global Constraints

- Live DB is shared and there is no local Postgres: migration is applied and verified live **before** any code uses it (`CLAUDE.local.md` #8, #12). Run `prisma migrate status` first, and again before any merge.
- Restart the dev server (`npm run dev -- -p 3002`) after `prisma generate` (`CLAUDE.local.md` #3). Don't stop the servers on 3000/3001.
- Expected failures return `{ ok: false, error }`, never `throw` (`CLAUDE.md` error-handling convention). Forged and foreign ids look identical to not-found.
- Retention is `AI_RETENTION_DAYS = 90`, one constant, placeholder pending NFCAP.
- Nothing is committed until the user asks. Never print `MOONSHOT_API_KEY`.
- `userId` has no FK (same as `Notification`). Scope: both `courseId` and `lessonId` null is the header panel; both set is a lesson widget.

## Review Focus

- A forged `conversationId` belonging to another learner → 404, nothing loaded or written.
- A lesson-scoped id sent with a different lesson's ids, or to the header panel (and the reverse) → 404.
- A failed or aborted turn leaves no row, and the client never keeps an id for it.
- A pre-filter refusal is saved and restores with refusal styling on resume.
- A conversation whose messages all expired is deleted by the sweep, and an unexpired one is untouched.

---

### Task 1: Migration, applied and verified live

**Files:**
- Modify: `prisma/schema.prisma` (add the two models after `Notification`)
- Create: `prisma/migrations/20261218100000_add_ai_conversations/migration.sql`

**Interfaces:**
- Produces: Prisma models `AiConversation { id, userId, courseId?, lessonId?, title, createdAt, updatedAt, messages }` and `AiMessage { id, conversationId, role: AiMessageRole, content, meta Json?, createdAt }`; enum `AiMessageRole { USER ASSISTANT }`; indexes `AiConversation(userId, updatedAt)`, `AiMessage(conversationId, createdAt)`.

- [ ] **Step 1:** Run `npx prisma migrate status` and note the result. If anything is unapplied or drifted, stop and tell the user.
- [ ] **Step 2:** Add the models to `schema.prisma`. `AiMessage.conversation` uses `onDelete: Cascade`; `updatedAt` is `@updatedAt`.
- [ ] **Step 3:** Generate the SQL with `prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema prisma/schema.prisma --script`, or the `--from-migrations` form if there is no shadow DB. Save it as `migration.sql`. Append `ENABLE` and `FORCE ROW LEVEL SECURITY` for both tables.
  - Add policy `ai_conversation_owner ON "AiConversation" USING ("userId" = app_current_user_id()) WITH CHECK (same)`.
  - Add `ai_message_owner ON "AiMessage"` with the same check done through `EXISTS (SELECT 1 FROM "AiConversation" c WHERE c.id = "conversationId" AND c."userId" = app_current_user_id())`. This one-way subquery has no recursion risk.
  - There is no ADMIN branch. `app_runtime` already gets table grants through default privileges (`20261105120000`).
- [ ] **Step 4:** Run `npx prisma migrate deploy`, then `npx prisma generate`.
- [ ] **Step 5:** Verify live with SQL: both tables exist, `relrowsecurity` and `relforcerowsecurity` are true, and `pg_policies` lists both policies. Run `prisma migrate status` again; expected "up to date".

### Task 2: Data layer, actions, retention

**Files:**
- Create: `src/lib/data/aiConversations.ts`, `src/lib/actions/aiConversations.ts`
- Modify: `src/lib/actions/retention.ts`
- Test: `tests/unit/ai-conversations-retention.test.ts`

**Interfaces:**
- Produces (data layer; every function takes `ctx: SessionContext` and uses `withRlsContext`):
  - `type AiScope = { courseId: string; lessonId: string } | null`
  - `type StoredMessage = { role: 'user' | 'assistant'; text: string; meta: AiMeta | null }`
  - `type AiMeta = { kind: 'answer' | 'refusal'; progress?: boolean; cite?: string; href?: string }`
  - `loadRecent(ctx, id, scope, limit): Promise<{ role: 'user' | 'assistant'; content: string }[] | null>` returns the last `limit` messages oldest-first, or `null` when the id is unknown, foreign, or its stored scope differs from `scope`.
  - `saveTurn(ctx, { id, scope, question, answer, meta }): Promise<void>` creates the conversation with explicit `id` and title (first question, trimmed to 60 chars) if it doesn't exist, adds the USER and ASSISTANT rows, and bumps `updatedAt`.
  - `listConversations(ctx, scope): Promise<{ id: string; title: string; updatedAt: Date }[]>` newest first, filtered on exactly that scope.
  - `getMessages(ctx, id): Promise<StoredMessage[] | null>`
  - `deleteConversation(ctx, id): Promise<boolean>`
- Produces (retention): `AI_RETENTION_DAYS = 90`, `aiRetentionCutoff(now: Date): Date`, and a `sweepExpiredAiChats(): Promise<number>` call inside `runDataRetentionSweep` (the result type gains `aiMessagesDeleted: number`). It uses the plain `prisma` client: deleting by `createdAt < cutoff`, then conversations with no messages.
- Produces (actions, `'use server'`; each calls `requireUser`/`getRole` for ctx): `listMyAiConversations(scope)`, `getMyAiConversation(id)`, `deleteMyAiConversation(id)`. All return `{ ok: true, ... } | { ok: false; error: string }`.

- [ ] **Step 1:** Write the failing test `aiRetentionCutoff returns now minus 90 days` (assert exact ms difference), then run it and expect FAIL.
- [ ] **Step 2:** Implement retention (constant, cutoff, sweep wired into `runDataRetentionSweep`). Run the test; expect PASS.
- [ ] **Step 3:** Implement the data layer. Scope filter is `{ courseId: scope?.courseId ?? null, lessonId: scope?.lessonId ?? null }`. `deleteConversation` uses `deleteMany` with `{ id, userId }` and returns `count > 0`. RLS is the second guard.
- [ ] **Step 4:** Implement the actions as thin wrappers (try/catch → `{ ok: false, error }`).
- [ ] **Step 5:** Run `npx tsc --noEmit` and `npm run lint`; expect clean.

### Task 3: Route saves and loads history

**Files:**
- Modify: `src/app/api/ai/lesson-assistant/route.ts`, `tests/unit/ai-route.test.ts`

**Interfaces:**
- Consumes: `loadRecent`, `saveTurn`, `AiMeta` from Task 2.
- Produces: request body `{ courseId?, lessonId?, conversationId?: string, message: string (1–4000) }` (the old `messages[]` is removed). Every 200 response carries header `x-ai-conversation: <id>`; the id is the supplied one, or `crypto.randomUUID()` for a new chat. The row only exists after the turn is saved.

- [ ] **Step 1:** Update `tests/unit/ai-route.test.ts`.
  - Mock `@/lib/data/aiConversations` (`loadRecent`, `saveTurn`) and `getRole` on the supabase mock.
  - The `body()` helper sends `message: 'What is thinset?'`.
  - Rewrite "bad body" (empty or missing `message`) and drop the "last turn must be user" case.
  - Replace the "last 10 turns" test with: `loadRecent` returns 14 rows, and `stream` receives exactly 10 history rows plus the new question.
  - Add tests:
    - `404 when loadRecent returns null for a supplied conversationId` (also asserts `stream` not called).
    - `loadRecent is called with the request's scope` (lesson scope and `null` for the panel).
    - `saves the turn after a streamed answer, with cite in meta`.
    - `saves a pre-filter refusal with meta.kind 'refusal'`.
    - `does not save when the model call fails` (503).
    - `x-ai-conversation header is the supplied id, or a generated one when none`.
  - Run; expect the new tests FAIL.
- [ ] **Step 2:** Change `Body` to the new shape. Keep the `courseId`/`lessonId` refine. After the access checks and before the key check, when `conversationId` is present: `history = await loadRecent(ctx, id, scope, MAX_TURNS - 1)`, and `null` → `json('not_found', 404)`. Model input is `[...history, { role: 'user', content: message }]`. `ctx` is `{ userId: user.id, role: getRole(user) ?? '' }`.
- [ ] **Step 3:** Save inside the stream's `start()` after the trailer is enqueued and before `controller.close()`. Save with the answer text from `splitSource`, with `meta = { kind: 'answer', progress, cite, href }`. A save failure is logged and doesn't error the stream. Await `saveTurn` for the refusal path before returning. Add the header via the `text()` helper.
- [ ] **Step 4:** Run `npx vitest run --config vitest.nodb.config.ts tests/unit/ai-route.test.ts tests/unit/ai-lesson-assistant.test.ts tests/unit/ai-conversations-retention.test.ts`; expect all PASS.

### Task 4: History UI

**Files:**
- Modify: `src/components/learner/LessonAssistant.tsx`, `src/app/design-system.css` (`.la-*` rules)

**Interfaces:**
- Consumes: the three actions from Task 2; the route contract from Task 3.

- [ ] **Step 1:** Add state `convId: string | null` and `view: 'chat' | 'history'`. `send` posts `{ ...scope, conversationId: convId ?? undefined, message: question }` (no `messages`). After the stream finishes and the status is `done`, store the `x-ai-conversation` header into `convId`. On error or abort, leave `convId` unchanged.
- [ ] **Step 2:** Add a lucide `History` icon button beside "+ New" that toggles `view`. In the history view:
  - Load `listMyAiConversations(scope)` on open, with a loading and an empty state.
  - Each row shows the title, a relative date, and a trash button (`aria-label`ed).
  - Clicking a row calls `getMyAiConversation`, maps the rows into `Msg[]` (`kind` via `classify(text, meta.progress, meta.kind)`, plus `cite`/`href`), sets `convId`, and returns to the chat view.
  - Trash calls `deleteMyAiConversation`; deleting the open chat runs `reset()`. An `ok: false` result shows a toast.
- [ ] **Step 3:** `reset()` also clears `convId` and `view`. Reuse existing `.la-*` styles and add only the minimal new rules for rows. Add a `shortcut:` comment that regenerate appends a new turn instead of replacing the old one.
- [ ] **Step 4:** Update the file's header comment, which says history is client state.
- [ ] **Step 5:** Run `npx tsc --noEmit` and `npm run lint`; expect clean.

### Task 5: Browser verification and docs

**Files:**
- Modify: `docs/plans/ai-lesson-assistant-build-plan.md` (record the decision reversal), `CLAUDE.md` (AI bullet in "Current state")

- [ ] **Step 1:** With the dev server on :3002 (restarted after `prisma generate`), use `agent-browser` as a demo learner and click through the real flows. Don't type URLs to reach a state.
  - Send a message in the lesson widget, reload, and open History; the chat is listed. Resume it and send a follow-up that depends on the earlier turn.
  - Check the header panel's list doesn't contain the lesson's chat, and another lesson's widget doesn't either.
  - Send a refusal question, then resume and check the refusal styling.
  - Delete a chat and confirm it is gone after reload.
  - Check Esc/keyboard focus return and the idle `inert` overlay still behave.
- [ ] **Step 2:** Verify RLS live with SQL as `app_runtime` with another user's `app.user_id` set: 0 rows visible.
- [ ] **Step 3:** Update the two docs. Run `npx prisma migrate status` once more.
- [ ] **Step 4:** Hand off with a "Not verified" list: full suite never run locally (no Docker), the UI fixes from earlier this session, the retention sweep against real expired rows, and the 90-day number being a placeholder.

## Status (2026-12-18)

Tasks 1–4 built; Task 5's docs done. Migration applied live; data layer + RLS verified live by script; route covered by unit tests; UI confirmed working by the user in the browser (agent-browser could not log in — demo password drift). Open: retention sweep untested on real expired rows, full suite never run locally, 90-day period is a placeholder, "Regenerate" appends a new turn (shortcut). Nothing committed.
