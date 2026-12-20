# AI Lesson Assistant — build plan (first AI feature)

**Date:** 2026-12-17 · **Status:** Built and merged to `stage` (PR #61, merge commit `9f857815`, 2026-12-17) — On Stage, not Done; see "Step 0–6 results" at the bottom · **Branch:** `feature/ai-lesson-assistant` (worktree `../nfcap_lms-ai-lesson-assistant`, off `stage`)
**Parent docs:** `docs/plans/ai-integration-plan.md` (Feature 8), `docs/plans/ai-canvas-screen-state-plan.md` (AI10)
**Boards:** `temp_ss/mockups/ai10/AI10a…z-*.dc.html` (gitignored, local-only)

## Decisions (closed 2026-12-17)

- **Pattern:** copy the healthcare-hrms Mastra setup (`C:\Users\manji\Projects\healthcare-hrms`: `server/ai/agent.ts`, `server/ai/mastra/index.ts`, `domain/ai/rate-limit.ts`) into this repo. Self-contained; no shared package, no cross-repo calls.
- **Model:** Kimi K2.6 via Moonshot (OpenAI-compatible), reusing the existing key. Dev phase, demo data only. Re-raise the provider question (Moonshot is China-based; NFCAP is US/WIOA) **before any real learner data exists**. Model id lives in one place so swapping is a one-line edit.
- **No training.** Retrieval only. For this scope the lesson text is sent straight in the prompt: no `pgvector`, no embeddings, no migration.
- **Conversation history is saved server-side** (reversed 2026-12-18 — design `docs/plans/ai-chat-history-design.md`, plan `docs/plans/ai-chat-history-implementation-plan.md`). `AiConversation`/`AiMessage`, owner-only RLS, two separate lists (lesson widget vs header panel), 90-day retention in `runDataRetentionSweep` (placeholder number). "+ New" starts a fresh chat; History resumes/deletes. Originally: client state only.

## Scope by board

| Boards | Decision |
|---|---|
| a, b | In — floating button, focus tooltip |
| c | In — welcome text + input only. **No chips at all.** |
| d, e, f | In — generating + Stop, answer with citation chip, follow-up thread |
| g, h | In, **plain text** (no stat card). Reached by typed questions, answered via a read-only progress tool |
| i, j, k, l | **Out** — header panel / non-lesson-player placement |
| m–u | In — stopped, regenerated, not found, 3 refusals (quiz / WIOA-funding-evidence-cert / general), quiz-attempt gate, unavailable, rate limited |
| v | In — phone bottom sheet for the same widget |
| w | Out — needs the header panel (i–l) |
| x, y, z | **Out** — generated tables |

Defaults assumed (change if wrong): thumbs up/down are shown but **not persisted**; "View other draft 1 of 1" pager and mic icon are **not built**; rate limit is per server instance (in memory).

## Build steps (one commit each, approve before the next)

0. **Setup.** Worktree + `npm install` + copy `.env`. Run `prisma migrate status`. Record `next build` route sizes and dev first-load times as the baseline.
1. **Mastra foundation.** Add `@mastra/core`; add `serverExternalPackages: ["@mastra/*"]` to `next.config.ts`; `src/lib/ai/` with a lazy singleton agent, single-line model id, API key read inside the function (never module scope — `CLAUDE.local.md` #4). Re-measure; stop if load times move a lot. Also spike: confirm `@mastra/core` builds with Next 16 + `cacheComponents`.
2. **Route** `POST /api/ai/lesson-assistant`. In order: access check (same rules as the lesson page — signed in, enrolled, restricted-course unlock, section gate; re-derive, don't trust the client lesson id — `CLAUDE.local.md` #9) → feature flag / API key (else 503 → board t) → per-user rate limit (board u) → deterministic pre-filter for WIOA/funding/evidence/certification (canned refusal, no model call — board q) → load lesson text by id from DB, cap ~30k chars → stream agent answer with last ~10 client turns.
3. **Prompt + one tool.** Prompt: answer only from the lesson text; fixed not-found phrase (o); quiz-answer redirect (p); general-knowledge refusal (r). The model never sees the quiz bank. Tool `getMyProgress`: read-only, bound to the signed-in user (no model-supplied ids), built on `getCourseProgress` + course order; returns computed facts only. Citation chip added by the server for lesson-grounded answers only (not for not-found, refusals, or progress).
4. **UI** `LessonAssistant.tsx`, mounted inside `LessonPlayerView`: button (a, b), panel + input (c), generating/Stop (d, m), answer + citation + thumbs + copy (e), follow-ups (f), Regenerate (n), progress/next answers as text + link (g, h), state screens (o–r, t, u), phone sheet (v). The quiz is a separate route, so the button is absent there (s); the server also checks.
5. **Tests.** Unit: pre-filter, rate limiter, access check, not-found/citation parsing. Golden-set of must-refuse / must-answer questions (needs the API key, local only, like HRMS's live eval).
6. **Live verification.** Drive the real UI as a demo learner with `agent-browser`; re-run the build comparison against the Step 0 baseline.

## Not verified yet

- Whether a quiz attempt has an in-progress state in the DB (board s server check may rely on route separation alone).
- Exact widget position inside `.lp-root`, and its interaction with the idle overlay.
- That Kimi follows the refusal/citation rules reliably (the golden set answers this).
- That `@mastra/core` builds cleanly with Next 16 + `cacheComponents` (Step 1 spike).
- Lesson-text volume: 47 lessons, median ~240 chars, max 1,905 — mostly seed placeholders. Testing needs one lesson with real text; **adding one to the shared DB needs the user's OK**.
- `LessonPlayerView.tsx` is also touched by `feature/lesson-import-from-file` (2 lines, `LessonFilesList`) — expect a small merge conflict.

## Rules for this branch

- Use demo accounts only (`@nfcap.demo`, `@demo.nfcap.test`); no real person's data to the provider.
- Import `@mastra/*` only from AI routes, never shared code. Never add `force-dynamic`; the new route needs no `loading.tsx` (API), but any new page does.
- Run `prisma migrate status` before merging to `stage` (`CLAUDE.local.md` #12). This scope adds no migration.
- Never `git checkout` in the shared tree; the lesson-import session is on `feature/lesson-import-from-file` there.

## Follow-up (2026-12-17): header panel (boards i–l, w) added, scope above updated

Built on the same branch after the merge: header "Ask AI" opens a side panel (bottom sheet on phones) on any learner page; knowledge = all enrolled, unlocked, gate-open courses' text in the prompt (option 1 of 3 — chosen over progress-only and pgvector retrieval), cited by lesson id with a link. Server: `src/lib/ai/material.ts`, route accepts no `courseId`/`lessonId`. Verified in the browser on Home (open, chips, progress answer, cited material answer + link, Esc focus return, phone sheet) and 4 new golden cases. **Not verified:** the cap behaviour with large content, locked-content filtering against a real restricted course (unit-tested only), a second account.

## Step 0–6 results (2026-12-17)

Commits on `feature/ai-lesson-assistant`: `1ae8bb7` (Mastra foundation) · `cd3e587` (route) · `b4b7e64` (prompt, progress tool, citation) · `6e576d2` (UI) · `397fd04` (tests + golden set) · plus the focus-return fix.

- **Build:** client JS 5,450,010 → 5,463,011 bytes (+13,001, +0.24%), same 111 files. No migration. `migrate status`: up to date.
- **Dev load times:** unchanged within noise (e.g. `/learner` 8.0s → 7.8s cold; lesson player 4.1–5.0s).
- **Tests:** 28 unit tests pass (route access/limits/trailer mocked). Golden set `npm run ai:golden`: 22/22 on one run (~330s).
- **Browser-verified (real UI, `tile-setter` lesson, one account):** open/close, grounded answer + citation, progress answer + link, not-found, both refusals, Stop, Regenerate, phone width, real 429 with reset time, keyboard open (Enter) / close (Esc) with focus return.
- **Faked, not real:** the 503 "unavailable" state and the 429 *screen* were shown by overriding `fetch`; the 429 *status* was also hit for real.

### Still not verified / open
- **Kimi latency:** ~1 in 4 requests takes 20–50s (not our code). Provider choice must be re-raised before real learner data.
- **Quiz redirect copy** (board p) points to an "Explain" button on the quiz results page that does not exist in `QuizFlow.tsx`.
- **Navigating to another lesson:** the previous lesson's widget stays mounted but hidden (`cacheComponents` keeps the old route alive); the new lesson's widget is a fresh instance. Inferred from element counts, not checked visually.
- **Next lesson in the progress tool** ignores the module gate — it can name a locked lesson.
- **Not tested:** touch devices, screen readers, other lessons/courses, golden-set variance across runs, whether a quiz attempt can be "in progress" server-side (board s relies on the quiz being a separate route).
- **Rate limit** is per server instance, in memory (30/hour) — not safe across replicas.
- **Merge:** `LessonPlayerView.tsx` is also touched by `feature/lesson-import-from-file` (1 line here).
