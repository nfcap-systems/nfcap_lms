# AI RAG — phase-wise work and status

**Date:** 2026-12-22 · **Status:** planned, nothing built · **ON HOLD (user decision 2026-12-22): RAG waits until one admin AI feature is built first.** This reverses the earlier "build RAG before real content loads" ordering; the risk is real long courses hitting the 60k cap (silent drop) before RAG exists · **Design source of truth:** `docs/plans/ai-rag-architecture-plan.md` (this file is the work breakdown; if they disagree, the architecture plan wins on design, this file on order/gates).

## Why
The learner assistant pastes all unlocked lesson text into every prompt, capped at 60k chars; overflow is silently dropped. Seed data is placeholder — **real courses will be long**, so the cap will bite. Retrieval must be in place **before real course content is loaded**.

## Starting state (verified 2026-12-22)
- Lesson widget, header "Ask AI" panel, saved chat history: built and merged to `stage` (PR #61, #64).
- PR #65 (curriculum cache) merged to `stage` (`0a8eba2`). Nothing else open that blocks this.
- No pgvector, no embeddings, no `LessonChunk`. Provider hard-coded to Kimi K2.6.
- Uncommitted doc edits (`CLAUDE.md` AI section fix, the RAG plan update, this file) are held for the first real-code PR — **no docs-only PRs** (each PR = full deploy cycle).

## Target (one line)
Adaptive context: full lesson in the widget → all text if under budget (~40k chars, a guess) → otherwise hybrid retrieval (pgvector + Postgres full-text), grouped to the parent lesson/section, with a low-confidence widen step. Permissions enforced inside the retrieval query.

## Phases

### Phase 0 — Embedding spike (~2h, throwaway, no DB, no merge)
- Load `bge-small-en-v1.5` / `gte-small` (384 dims) in Node via `@huggingface/transformers`; embed sample text.
- Measure: Docker image size, cold start, RAM per instance, speed per chunk.
- Run inside the Docker `output: 'standalone'` image (model files and native libs can be dropped by standalone tracing).
- Quick recall check on a few real lesson paragraphs and trade-jargon questions.
- **Gate:** choose in-process (free) or hosted embeddings. Decide the real context budget.

### Phase 1 — Hardening (no migration; ships with Phase 2 as one PR)
- `src/lib/ai/access.ts`: `getAccessibleLessonIds`, `assertLessonAccess`; reuse in `material.ts`.
- Split prompts into `src/lib/ai/prompts/` (base + fragments) with a version string.
- `src/lib/ai/provider.ts`: env-driven `AI_PROVIDER/MODEL/BASE_URL/API_KEY`.
- Prompt-injection: wrap lesson/retrieved text as untrusted data.
- Structured per-request log: latency, tokens, error class, prompt version.
- Fix: `getMyProgress` next-lesson ignores the module gate.
- **Gate:** `npm run ai:golden` still 22/22; unit tests, lint, tsc green.

### Phase 2 — RAG (migration; same PR as Phase 1)
- Migration: `CREATE EXTENSION vector`; `LessonChunk` (lesson/section/course ids, chunkIndex, text, contentHash, `vector(384)`), HNSW index + GIN `tsvector` index; service-role only.
- `src/lib/ai/rag/{chunk,embed,index,retrieve}.ts`: chunk by ContentBlock (headers start a chunk, ~500–800 tokens, overlap); hybrid search; group to parent; widen on low confidence; sub-query rewrite for "X vs Y".
- Adaptive switch in the route (budget constant `AI_CONTEXT_BUDGET_CHARS`); lesson widget always sends the full current lesson.
- Re-index on lesson save/publish/import in `src/lib/actions/curriculum.ts` + import action — fire-and-forget, **never inside `$transaction`**; `scripts/ai-backfill-embeddings.ts`; nightly reconcile.
- Citations: model cites `[chunk id]`, server validates and builds course › module › lesson link; small UI change in `LessonAssistant.tsx`.
- Keep `buildMaterial` behind a fallback flag until the golden set passes, then delete.
- **Gate:** recall cases pass on real lesson text (jargon query, cross-lesson compare, exact-term query), under and over the budget; SQL check that an unenrolled/locked learner gets zero chunks; `prisma migrate status` clean before merge (`CLAUDE.local.md` #12); migration applied and verified live before code depends on it (#8).

### Phase 3 — LMS tools
Replace `getMyProgress` with `getCourseProgress`, gate-aware `getNextLesson`, `getCompletedLessons`, `listMyCourses`; built per request over already-authorised data, no model-supplied ids.

### Phase 4 — Reliability
Distributed rate limit (keep `allowMessage` interface; decide with Phase 8 replica count); token-capped history; retention days as config; mid-stream failures shown distinctly from 503.

### Phase 5 — Evals and provider
Golden set 22 → ~60 (citation correctness, hallucination, locked-content leakage, injection, tool use, recall); runner records latency/tokens/pass rate per prompt version and provider; compare Kimi vs alternatives. **Provider decision (Moonshot is China-based; NFCAP is US/WIOA) is required before real learner data.**

Phases 3–5 can wait until after 0–2.

## Held in reserve (only if the golden set still shows misses)
Reranker over top ~20 chunks · agentic `searchLessons` tool with retry · long-context + provider prompt caching (unchecked whether Kimi/Moonshot supports it).

## Decisions needed from the user
1. Embedding: free in-process vs hosted — settled by Phase 0.
2. OK to add **real lesson text** to the shared DB for the recall test (seed lessons are placeholders).
3. When real course content goes in (sets urgency).
4. LLM provider before real learners (Phase 5, but the choice blocks launch).

## Risks to remember
- Embedding model change = re-embed everything (dimension lock-in).
- Stale chunks if an edit path misses the re-index hook.
- Supabase pooler + raw SQL for vector queries.
- Context budget (~40k) is a guess until real content exists.

## Rules for the build branch
Branch off updated `stage` (never commit to `stage`; never `git checkout` in the shared tree without checking). Run `prisma generate` + restart dev after the migration. Use demo accounts only. Stage explicit paths when committing so the held doc edits go in deliberately.
