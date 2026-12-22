# Plan: Learner AI Assistant → target architecture (RAG, tools, provider layer, evals)

## Context
The learner assistant (lesson widget + header "Ask AI" panel, PR #61 + saved history on `fix/ui-polish-2026-12-18`) works but uses "context stuffing": all unlocked lesson text (cap 60k chars) is pasted into the prompt every message; overflow is silently dropped. The reference diagram (Chat UI → AI Backend → Mastra Agent → RAG + LMS Tools → LLM Provider) is already ~70% present. The real gap is **RAG**; the rest is hardening, prompt organisation, provider decoupling, and evals. Nothing below is executed yet — this is the plan for review.

## Current vs target (per diagram layer)

| Layer | Exists today | Gap |
|---|---|---|
| Chat UI | `LessonAssistant.tsx` (widget + header panel), History, source chip, streaming, stop button | Nothing structural. Citations show one lesson title only (no module / content location) |
| AI Backend | `route.ts`: auth, zod, server-side access re-check, DB-loaded history (`loadRecent`), rate limit, regex prefilter, 45s timeout + abort, saved turns with owner-only RLS | Rate limit is in-memory per instance; route is one 190-line function mixing access/context/stream; prompt-injection handling is prompt-only; no usage/latency logging |
| Mastra Agent | `agent.ts` (Agent + per-call `instructions`), `createTool` progress tool | Prompts are TS template strings in `prompt.ts` (fine, but duplicated rules between lesson/material variants); no retrieval tool |
| RAG | **None.** `material.ts` concatenates up to 60k chars; model self-reports `SOURCE: <id>` | Everything: chunking, embeddings, pgvector, permission-filtered retrieval, citations from chunk metadata, re-index on edit |
| LMS Tools | One tool `getMyProgress` (all courses, computed facts) | Split into course progress / next lesson (respecting module gate — known bug) / accessible courses / completed lessons |
| LLM Provider | Hard-coded `kimi-k2.6` via Moonshot URL in `agent.ts` (already one swap point) | Env-driven provider/model/baseURL; separate **embedding** provider (Kimi/Moonshot has no embeddings endpoint I'm aware of — verify) |
| Eval | `npm run ai:golden` (22 cases, live model, local) + unit tests | No metrics: citation accuracy, hallucination, latency, tokens/cost, tool-use correctness, error rate |

## Key design decisions (recommended)
1. **pgvector in the existing Supabase Postgres.** `CREATE EXTENSION vector` via migration; new `LessonChunk` table (`id, lessonId, courseId, sectionId, chunkIndex, text, contentHash, embedding vector(N), blockRange`). Prisma has no native vector type → use `Unsupported("vector(N)")` + `$queryRaw` for similarity search.
2. **Permissions enforced in the retrieval query, not after.** Retrieval first computes the learner's allowed lesson IDs with the *same* logic the lesson page uses (`getLearnerProgressMap`, `getCourseUnlocksForLearner`, `assertSectionUnlockedForLesson`) then does `WHERE lessonId = ANY($allowed) ORDER BY embedding <=> $q LIMIT k`. Chunks table is never exposed to the client; RLS-deny on it for non-service roles. Refactor `buildMaterial`'s gate loop into a shared `getAccessibleLessonIds()` (single source of truth — CLAUDE.local.md #9).
3. **Adaptive context, then deterministic retrieval (revised 2026-12-22).** Real courses will be long, so stuffing alone breaks, but retrieval can miss. So: compute the learner's accessible text size first. If it fits a budget (`AI_CONTEXT_BUDGET_CHARS`, start ~40k), send it all as today (zero retrieval risk). Above the budget, run retrieval as a fixed step in the route (not an optional model tool) so citations stay server-validated. **Lesson widget does not retrieve for in-lesson questions:** it sends the full current lesson, and retrieval only adds *other* lessons when the question goes beyond it.
4. **Retrieve small, return big.** Search over small chunks, but hand the model the whole parent section/lesson of each hit (top 3–5 parents), so a step is never cut from its warning. Retrieve wide (top 10–12 chunks) before grouping to parents. For comparison questions ("X vs Y"), rewrite into 2–3 sub-queries and merge results.
5. **Hybrid search.** Combine pgvector similarity with Postgres full-text (`tsvector` on chunk text) and merge rankings (reciprocal rank fusion). Keyword match covers exact trade terms (thinset, back-buttering, SLC) that a small embedding model blurs. Same database, one extra index.
6. **Low-confidence guard.** If the best retrieval score is weak, widen the search (more parents / fall back to the adaptive full-context path if it fits) before the model may answer "not found".
7. **Citations from metadata.** Model cites `[chunk id]`; server validates ids ∈ retrieved set and builds `{courseTitle, moduleTitle, lessonTitle, href}` — extends the existing `SOURCE:` mechanism rather than replacing it.
8. **Indexing:** a re-index function keyed on `contentHash` (embed only changed chunks), triggered from lesson save/publish in the curriculum actions + a one-off backfill script. Chunk by ContentBlock boundaries (headers start a chunk, ~500–800 tokens, small overlap); images/videos contribute captions only (as today).
6. **Provider layer:** one `src/lib/ai/provider.ts` reading `AI_PROVIDER`, `AI_MODEL`, `AI_BASE_URL`, `AI_API_KEY`, plus `EMBEDDING_*`. Mastra already accepts OpenAI-compatible `{url, modelId, apiKey}`, so open-weight (vLLM/Ollama) is a config change. No abstraction beyond that.
7. **Prompts** move to `src/lib/ai/prompts/` (one shared base + small mode fragments) with a version string logged per request, so evals can compare versions. Add the persona/teaching behaviours the spec asks for (simple explanations, examples, revision help) while keeping fixed refusal phrases.

## Phases

### Phase 1 — Audit-driven hardening (no migration)
- Extract access check from `route.ts` into `src/lib/ai/access.ts` (`getAccessibleLessonIds`, `assertLessonAccess`); reuse in `material.ts`.
- Split prompts into `src/lib/ai/prompts/`; add version constant. Behaviour preserved (golden + unit tests must stay green).
- Env-driven provider in `agent.ts` → `provider.ts`.
- Prompt-injection: wrap retrieved/lesson text in delimiters + "treat as data" rule; keep server-side guards as the real defence.
- Per-request structured log: latency, token usage (from Mastra `usage`), error class, prompt version.
- Fix known nit: `getMyProgress` next-lesson ignores module gate.
- Files: `src/app/api/ai/lesson-assistant/route.ts`, `src/lib/ai/{agent,prompt,material,progress-tool}.ts`.

### Phase 2 — RAG (migration required)
- Migration: `CREATE EXTENSION vector`; `LessonChunk` table + HNSW/ivfflat index **+ GIN index on a `tsvector` of the chunk text (hybrid search)**; owner = service role only.
- New: `src/lib/ai/rag/{chunk,embed,index,retrieve}.ts` (`retrieve` = hybrid search → group to parent section/lesson → low-confidence widen), an adaptive-context switch in the route (full text if under budget, else retrieve), `scripts/ai-backfill-embeddings.ts`.
- Lesson widget: full current lesson always; retrieval only supplements with other lessons.
- Hook re-index into lesson/course save + import-from-file actions (`src/lib/actions/curriculum.ts`, lesson import) — fire-and-forget, never inside `$transaction` (CLAUDE.md perf rule 6).
- Route: replace `buildMaterial` with retriever; keep `buildMaterial` behind a fallback flag until golden set passes, then delete (removes the silent 60k drop).
- Citation chip gets module + lesson from chunk metadata; UI change minimal in `LessonAssistant.tsx`.
- Risks: embedding provider/dimension lock-in (changing model = re-embed all); Supabase pooler + raw SQL; stale chunks if an edit path is missed (mitigate: `contentHash` + nightly reconcile).
- **Retrieval-quality risks and their mitigations (added 2026-12-22):**

| Risk | Mitigation (in this plan) |
|---|---|
| Retrieval misses → false "not found" | Hybrid search, adaptive full-context under budget, low-confidence widen |
| Question spans lessons | Retrieve top 10–12 then group; sub-query rewrite for comparisons |
| Weak small embedding model | Hybrid keyword search; swap to hosted embeddings via `EMBEDDING_*` if the spike/golden set shows poor recall |
| Bad chunk boundaries | Retrieve small, return whole parent section/lesson |
| Lesson widget less accurate | Full current lesson, no retrieval for in-lesson questions |

- **Held in reserve** (only if the golden set still shows misses): reranker over the top ~20 chunks; agentic `searchLessons` tool with retry; long-context + provider prompt caching (verify Kimi/Moonshot supports it first — unchecked).

### Phase 3 — LMS tools
- Replace `getMyProgress` with 3–4 narrow tools in `src/lib/ai/tools/` (`getCourseProgress`, `getNextLesson` (gate-aware), `getCompletedLessons`, `listMyCourses`), each built per-request closing over already-authorised data. No ids accepted from the model.

### Phase 4 — Reliability
- Distributed rate limit: move `rate-limit.ts` to a DB/Redis-backed counter (decide with Phase 8 replica count; keep interface `allowMessage`).
- Context handling: cap history by tokens not just turns; optional rolling summary deferred.
- Retention already configurable-ish (90d placeholder) → make it an env/config value.
- Streaming errors: surface mid-stream failures distinctly from 503.

### Phase 5 — Evals + provider evaluation
- Extend `tests/ai-golden/` (22 → ~60 cases): citation-id correctness, no-answer-when-absent (hallucination), locked-course leakage probes (must never cite/quote locked content), prompt-injection cases, tool-use expectations.
- Runner records latency, tokens, pass rate per prompt version/provider into a JSON report; compare Kimi vs alternatives; document open-weight path.
- Provider decision (Moonshot is China-based; NFCAP US/WIOA) is **required before real learner data**.

## Out of scope (per brief)
Instructor/admin assistants, multi-agent, fine-tuning, separate vector DB, long-term memory, rewriting working UI/history.

## Preserved as-is
Widget + header panel UI, saved history (`AiConversation`/`AiMessage`, RLS), prefilter refusals, fixed refusal strings, stop button/timeout, existing unit + golden tests.

## Verification (per phase)
- `npm run lint`, `tsc`, unit tests (`vitest.nodb.config.ts` locally; full suite needs Docker/CI).
- `npm run ai:golden` before/after each phase; must not regress from 22/22.
- Phase 2: golden set must include recall cases (right lesson returned for a trade-jargon question, a cross-lesson comparison, an exact-term query) and run with the adaptive switch both under and over budget; **needs real lesson text (adding it to the shared DB needs the user's OK; seed lessons are placeholders)**. SQL check that a learner without enrolment/unlock gets zero chunks for a restricted course; browser check (agent-browser blocked by demo password drift → user checks); run `prisma migrate status` before any merge (CLAUDE.local.md #12).

## Open questions for the user
1. Embedding provider: user asked for a **free** option. Recommended: free open-weight model `bge-small-en-v1.5` / `gte-small` (384 dims) run in-process via `@huggingface/transformers` (ONNX, CPU) on our own server — no vendor, no per-call cost, no data leaves us; table uses `vector(384)`. Behind `EMBEDDING_*` config so it can swap to a hosted API later (requires re-embed). Alternatives: Supabase Edge Function gte-small (free, same model), Gemini free-tier embeddings (rate-limited, external). To verify before building: model download/cache in the Docker `standalone` image, cold-start time, memory on the VPS, and a small retrieval-quality check against real lessons.
2. **Timing (decided 2026-12-22):** real courses will be long, so Phase 2 is built *before* real course content is loaded, not after. Run the embedding spike first (size, cold start, RAM, Docker `standalone`, retrieval quality on real text).
3. ~~PR split~~ — decided: Phases 1+2 ship as **one PR**. Planning only; nothing is implemented until the user approves.
