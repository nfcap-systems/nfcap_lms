# AI assistant — saved chat history (design)

Status: **draft, awaiting approval** (2026-12-18). Reverses one decision in
`docs/plans/ai-lesson-assistant-build-plan.md` ("conversation history is client state, `+ New` clears it").
Pattern copied from healthcare-hrms (`AiConversation`/`AiMessage`, `server/actions/ai-conversations.ts`).

## Intent
A learner's chats with the NFCAP AI assistant survive a reload, a device change and "+ New". They can reopen
an old chat and continue it, and delete one. Industry norm (ChatGPT/Claude/Gemini): history is an account
feature stored server-side, not a browser one.

## Goals
- History persists per learner, server-side, across devices.
- A History button in each chat box lists past chats (title, date); click resumes, trash deletes.
- **Two separate lists** (decided): the lesson widget lists only chats for *that lesson*; the header "Ask AI"
  panel lists only its own (course-wide) chats. A chat is never resumed under a different scope.
- Chats auto-delete after 90 days (**placeholder number — NFCAP to confirm**; one constant).

## Non-goals
Search, rename, "temporary chat", a single cross-scope list, staff/admin visibility of learner chats,
persisted thumbs ratings, persisted rate limit (stays in memory, 30/hour/user).

## Anti-goals (would be a failure even if it "works")
- Any learner able to read, resume or delete another learner's chat (incl. via a forged conversation id).
- A resumed chat answered from the wrong lesson's text.
- Chat text surviving past the retention window, or being sent anywhere new.

## Constraints
- Live Supabase DB is shared across all branches; no local Docker Postgres. Migration must be applied and
  checked live **before** any code depends on it (`CLAUDE.local.md` #8, #12), and `prisma migrate status` run
  before merge.
- Questions already go to Moonshot (dev provider; re-raise before real learner data). This feature adds a
  stored copy in our own DB; it adds no new third-party flow.
- Nothing inside `$transaction` but DB writes; `loading.tsx`/perf conventions in `CLAUDE.md` unchanged.

## Approaches considered
1. **Server saves everything — chosen.** Client sends `{conversationId?, courseId?, lessonId?, message}`; the
   route loads the last `MAX_TURNS` messages from the DB, answers, then saves the user+assistant pair.
2. Browser saves via separate load/save actions — smaller route diff, but two round trips per message and
   half-saved chats on stop/failure. Rejected.
3. localStorage — no migration, but history lost across devices/browsers. Rejected.

## Design
**Data** (`prisma/schema.prisma`, new migration)
- `AiConversation`: `id`, `userId` (Supabase auth id, no FK — same as `Notification`), `courseId?`, `lessonId?`
  (both null = header panel; both set = lesson widget), `title` (first question, trimmed), `createdAt`,
  `updatedAt`. Index `(userId, updatedAt)`.
- `AiMessage`: `id`, `conversationId` (cascade delete), `role` (USER|ASSISTANT), `content`, `meta Json?`
  (`{cite, href, progress, kind}` so source chips and refusal styling restore), `createdAt`.
- RLS enabled + forced, **owner-only policy** (`"userId" = app_current_user_id()`, no ADMIN branch), mirroring
  `20261202150000`; all access through `withRlsContext` (`src/lib/db/rls.ts`).

**Route** (`src/app/api/ai/lesson-assistant/route.ts`) — existing order (access → key → rate limit → pre-filter
→ model) is kept; body changes from `messages[]` to `message` + optional `conversationId`.
- With an id: verify it belongs to the caller **and** its scope matches the request's courseId/lessonId, else
  404. Load recent messages from the DB (history is no longer client-supplied).
- Without: create the conversation on the first *successful* turn; return its id in an `x-ai-conversation`
  header (plus on refusals).
- Save user+assistant together after success and after a pre-filter refusal. A failed/aborted turn is **not**
  saved (my call: avoids dangling user-only turns; the client still shows it in-session).

**Data layer + actions** — `src/lib/data/aiConversations.ts` (list by scope, load messages, delete) and
`src/lib/actions/aiConversations.ts`. Expected failures return `{ ok, error }`, not `throw`
(`CLAUDE.md` error-handling convention); forged/foreign ids look identical to not-found.

**Retention** — add AI chats to the existing scheduled `runDataRetentionSweep` (`src/lib/actions/retention.ts`,
`/api/cron/data-retention`): delete messages older than 90 days, then empty conversations. No sweep-on-list-open.

**UI** (`src/components/learner/LessonAssistant.tsx`, `.la-*` in `design-system.css`)
- Clock/History icon beside "+ New" switches the panel body between chat and history views (HRMS pattern).
- History view: rows of title + relative date + trash button; empty state; loading state.
- Resume loads messages into state and sets `conversationId`; "+ New" clears it; deleting the open chat resets it.
- The client stops sending history; it sends only the new message and the id.

**Tests** — unit: retention cutoff, scope-match rejection, owner isolation (needs Postgres → CI only), route
body validation. Browser check as a demo learner: send, reload, resume, delete, other-lesson isolation.

## Left to the builder
Exact title length/trim rule, date formatting, History icon choice (lucide `History`), row styling consistent
with existing `.la-*` rules, the exact `meta` shape, and how the idle lock (`inert` wrapper in
`LessonPlayerView.tsx`) covers the new view (it already wraps the whole widget).

## Docs to update when built
`ai-lesson-assistant-build-plan.md` (decision reversal), `CLAUDE.md` "Current state" AI bullet.
