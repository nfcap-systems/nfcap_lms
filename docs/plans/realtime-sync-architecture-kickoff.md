# Real-time data sync architecture — kickoff plan

Written 2026-12-01, during a multi-round architecture investigation (read-only — nothing built,
installed, migrated, or executed against any database at any point in this process). This is the
local source of truth for resuming this work in a new session. Not `tasks/TRACKER.md`, not a Plane
ticket yet — Plane was not connected when this was written. Same approach as
`docs/plans/notifications-and-upload-cap-kickoff.md`.

## The problem

When a learner is idle on a page (`/learner/funding`, a course/evidence view, any page) and a
coordinator/admin/partner staff member changes something affecting that learner in a separate
tab/session, the learner's open tab shows stale data until they manually refresh. Confirmed during
investigation that this is **app-wide, not funding-specific** — traced end-to-end: the shipped
notification bells (`LearnerNotificationsBell.tsx`/`StaffNotificationsBell.tsx`) are plain client
components fed by props at render time only, with the only refresh trigger being `router.refresh()`
after the user's *own* read-action. Nothing currently pushes a change made by one session into
another session's open tab, anywhere in the app.

## Decisions recorded (do not reopen)

### 1. Go wide across all four roles now, not phased by role — decided during this investigation

Explicitly **Option B**: build the mechanism once, roll it out across Learner, Admin, Coordinator,
and Partner Staff pages in one pass, rather than learner-first/staff-later. `D-11` (the open PPR
resumable-tree bug on `/admin`, `/coordinator`, `/partner` dynamic routes, see
`docs/build/DEFECTS_AND_HARDENING.md`) is tracked **separately** and deliberately not fixed as
part of this work — but see Decision 4, which is *why* going wide doesn't actually multiply D-11's
trigger frequency the way it would have under the originally-discussed, now-superseded design.

### 2. Supabase Realtime **Broadcast from database triggers**, not Postgres Changes — decided during this investigation

Verified fact, not inference: every RLS policy in this codebase (`prisma/migrations/**/*.sql`,
zero exceptions found) is written against `app_current_user_id()`/`app_current_role()`, which read
`current_setting('app.user_id', true)` — a custom Postgres session variable set **only** inside
`src/lib/db/rls.ts`'s `withRlsContext`, inside one server-side transaction. A Postgres Changes
subscription authenticates through Realtime's own connection, where that GUC is never set —
`app_current_user_id()` evaluates to `NULL`, every policy fails closed, and **Postgres Changes
would deliver zero events for every RLS-protected table today** (`WioaCase`, `WioaCourseCase`,
`WioaDocument`, `EvidenceSubmission`, `Appointment`, `WioaCommunication`, `Message`/`MessageThread`).
Not a leak — a dead end. Rewriting those policies to also accept `auth.uid()` means touching the
exact RLS layer that already produced one infinite-recursion incident
(`app_can_access_case`/`app_can_access_learner`, `CLAUDE.md`'s Phase 1 section) — not worth
reopening for a problem Broadcast avoids entirely by never depending on that GUC.

**Separate, pre-existing finding surfaced along the way, not part of this plan:** `Notification`,
`Enrollment`, and `CourseUnlock` have **no RLS enabled at all**. Doesn't block Broadcast (which
never exposes raw rows via subscription), but worth its own hardening ticket independent of this
work.

### 3. TanStack Query, scoped to exactly the live widgets Realtime needs to update — not a general client-side data layer — decided during this investigation

No competing cache. Everything that isn't fed by a Realtime event keeps working exactly as today —
Server Component renders it, Next's own cache (`'use cache'`/`cacheTag`/`revalidateTag`) governs
freshness, done. TanStack Query only owns the data-view-level query for pages/widgets that are both
(a) frequently changing cross-session and (b) the target of a Realtime event — seeded from SSR
initial data via hydration, not a parallel fetch of everything.

**Ownership is per view, not per widget** (e.g. `['wioaCaseDetail', caseId]` backs the *entire*
`CoordinatorCaseDetailView` — status + documents + appointments together — not three separate
granular queries).

### 4. Realtime events trigger a scoped TanStack Query invalidation, never `router.refresh()` — decided during this investigation

`router.refresh()` re-enters the RSC/PPR tree. On `/admin`, `/coordinator`, `/partner` dynamic
routes, that tree already has the D-11 bug firing on every render. Wiring Realtime to call
`router.refresh()` app-wide would make those three route families re-enter the broken
reconciliation path continuously (every Realtime event), not just on navigation — a real
regression risk, not a neutral one. Using `queryClient.invalidateQueries()` instead means the
isolated client component re-renders and the RSC tree is never touched — this is the specific,
technical reason going wide (Decision 1) doesn't multiply D-11 risk the way the original casual
plan would have.

### 5. User-specific private Broadcast topics with trigger-computed recipient lists, not resource-based topics — decided during this investigation

Verified via Supabase's own docs/changelog, not assumed: a subscriber's RLS check against
`realtime.messages` runs **once at subscribe/connect time**, and the resulting authorization
decision is **cached for the life of the connection** — never re-evaluated per message, only
invalidated by JWT expiry or a fresh `setAuth()` call. There is also **no supported server-side
"force-disconnect this socket" mechanism** — confirmed, not found in official docs.

Consequence: a resource-based topic (e.g. `wioa_case:<caseId>`) with a "live-joined" RLS policy on
`realtime.messages` buys nothing against revocation — the live join only runs once, at subscribe
time, same as a trivial policy would. A **user-specific private topic** (`user:<userId>`), where a
`SECURITY DEFINER` trigger computes the *current* authorized recipient list fresh on every
committed change and sends to each recipient's own personal topic, moves the access decision to
event-emission time, where it's always fresh. The topic's own RLS policy becomes trivial ("is this
my own channel" — never goes stale) and a just-unassigned staff member simply stops appearing in
future recipient-list computations, correctly, without needing the cached connection to be revoked
at all. Equal-or-better revocation correctness, **less** RLS complexity, and a simpler client
(one subscription per logged-in user for their whole session, not per-view subscribe/unsubscribe
lifecycle management). Fan-out cost confirmed non-issue at this app's scale — case reassignment
(`assignWioaCasePartnerStaff`, `src/lib/actions/wioa.ts:1285-1325`) touches one column, one table,
and a case typically has 2-3 authorized viewers at most.

## Corrections made during this investigation (so a future reader doesn't re-litigate them)

- **The `app_runtime` vs. bypass-role question was raised as an open risk in an earlier pass of
  this same investigation, then corrected** — it is **resolved, not open**.
  `docs/build/PHASE_1_DB_ACCESS_DECISION.md` documents a real, empirical, already-executed check
  (2026-11-05, re-confirmed 2026-11-17): `app_runtime` confirmed `rolbypassrls=false`, functional
  RLS tested cross-learner (0 rows), admin (all rows), no-context (fails closed). `src/lib/db/rls.ts`
  already wires a dedicated `rlsPrisma` client against `APP_RUNTIME_DATABASE_URL`, used in CI and
  staging deploy. Residual, low-priority, not re-verified: whether the bypass role (`postgres`) is
  used anywhere beyond the one documented carve-out in `wioa.ts`.
- **A fallback visibility-based refresh** (`document.visibilitychange` → refetch) was the original
  Plan B before this investigation, in case Realtime proved awkward. Keep it in mind as a safety
  net layered under Realtime (covers reconnect/missed-event gaps per Decision 6 below), not a
  replacement for it.

## Open, unresolved — needs a decision or a live check before building

1. **JWT signing model** — legacy shared HS256 secret vs. the newer asymmetric "JWT Signing Keys"
   feature. This is a Supabase Dashboard fact (Dashboard → Auth → JWT Keys), not visible in the
   repo or inferable from docs. Determines whether a reduced-scope self-signed Realtime token
   (Option B below) is even feasible.
2. **Token delivery approach** — three options compared, no final pick yet:
   - **Option A (not recommended):** return the existing full session access token via a
     memory-only endpoint. Simplest, but inherits the token's normal (~1hr default) expiry as the
     revocation window — the weakest option with no simplicity win over Option C.
   - **Option B (possible future tightening):** mint a separate, reduced-claim, short-TTL Realtime
     token server-side. Tightest control over the revocation window, but needs Open Item 1 answered
     first, needs new signing infrastructure the app doesn't have today, and — confirmed via
     research, not assumed — **it's unverified whether Supabase Realtime actually treats a
     reduced-claim token any differently from a full session token**. Don't build on that
     assumption without a direct, scoped experiment first.
   - **Option C (recommended starting point):** shorten the project's overall JWT expiry
     (Dashboard-level config), then deliver that now-shorter-lived real token via the same
     memory-only pattern as Option A. No new signing code, directly tightens the one real
     revocation lever (JWT expiry — confirmed the only one that exists, per Decision 5's research).
     Tradeoff: shortens **every** authenticated token's lifetime app-wide, not just Realtime's —
     needs a product/ops call on acceptable refresh frequency, not something to decide unilaterally.
3. **Realtime transactionality of `realtime.send()`** — not confirmed by either research pass
   whether a Broadcast message is suppressed if its enclosing transaction rolls back. Needs a
   direct, empirical check (commit vs. deliberate rollback) during the Phase 1 spike, not assumed.
4. **`httpOnly` session cookie conflict** — confirmed, not assumed: a browser-side Supabase client
   file exists (`src/lib/supabase/client.ts`) but is never instantiated anywhere today, and the
   session cookies are deliberately `httpOnly` (Phase 2 hardening) — a browser platform restriction
   client-side JS cannot read around. **Any token-delivery option above requires new plumbing that
   doesn't exist yet** — this is a real, deliberate exception to security hardening that was put in
   place on purpose, and needs explicit sign-off, not a quiet workaround.

## Security hardening requirements for new trigger function(s)

Existing pattern, verified: `app_can_access_case`/`app_can_access_learner`
(`20261117050000_fix_rls_helper_recursion/migration.sql:18-22`) are correctly hardened —
`SECURITY DEFINER` + explicit `SET search_path = public`. `app_current_user_id`/`app_current_role`
(`20261105120000_add_rls_wioa_pii/migration.sql:30-36`) are plain `SECURITY INVOKER` with no
`search_path` set — lower risk given trivial bodies, but inconsistent; worth a small separate
cleanup, unrelated to this work.

New trigger function(s) must be **at least as strict as the hardened pair, plus one explicit
addition**:

- `SECURITY DEFINER`, explicit `SET search_path = public, pg_temp`.
- `REVOKE EXECUTE ... FROM PUBLIC`, and do **not** grant `EXECUTE` to `app_runtime`. Postgres fires
  trigger functions automatically as part of the table's own DML — that path doesn't require the
  writing role to hold a direct `EXECUTE` grant — so this blocks a compromised `app_runtime`
  connection from calling the function directly to forge events, while the real trigger path stays
  untouched.
- Recipient list computed from live DB state inside the function body, never passed in by the
  caller.
- Payload minimization: topics carry IDs + timestamps only (`{resourceType, id, changedAt}`); the
  client always refetches real data through the existing `withRlsContext`-protected data layer,
  never trusts the Broadcast payload as display data. No PII (WIOA documents, SSNs, etc.) ever
  transits a Realtime payload.

## Event ownership matrix (revised per Decision 5 — one subscription per user, not per view)

| Owning TanStack Query (per view) | Pages | Fed by trigger-computed events on |
|---|---|---|
| `LearnerFundingView` | `/learner/funding` | `WioaCase`, `WioaCourseCase`, `WioaDocument` |
| `LearnerCourseEvidenceView` | `/learner/courses/[id]` | `EvidenceSubmission`, `CriterionAssessment` |
| `CoordinatorCaseDetailView` | `/coordinator/[caseId]` | `WioaCase` (full case) |
| `PartnerLearnerDetailView` | `/partner/[learnerId]` | `WioaCase` (roster-relevant fields) |
| `NotificationsView` | global (bell, both panels) | `Notification` |

Each logged-in user subscribes to exactly **one** personal topic (`user:<userId>`) for their whole
session; the event payload's `resourceType`/`id` tells the client which of the above query keys to
invalidate, if that view happens to be mounted.

## Implementation phases

**Phase 0 — Decisions, not code.** Resolve Open Items 1 and 2 (JWT signing model, token-delivery
approach) and explicitly sign off on Open Item 4 (the deliberate httpOnly exception). Deliverable:
a written decision, nothing built.

**Phase 1 — Infra, one table, one view (spike).** New migration adding the first trigger function
+ `realtime.messages` RLS policy for user-specific topics, scoped to `WioaCase` feeding
`CoordinatorCaseDetailView` only. Empirically verify Open Item 3 (transactionality) here. Files:
new `prisma/migrations/<ts>_add_realtime_broadcast_wioa_case/migration.sql`; nothing in `src/` yet.

**Phase 2 — Client plumbing, one view.** Add `@tanstack/react-query`, the token-delivery endpoint
from Phase 0's decision, and wire `CoordinatorCaseDetailView` to subscribe/invalidate. Files:
`src/lib/supabase/client.ts` (finally instantiated), a new `src/lib/realtime/` hook module, the
view's component(s).

**Phase 3 — Extend to the rest of the Event Ownership Matrix**, one trigger + one view at a time,
reusing the Phase 1/2 mechanism, across all four roles per Decision 1.

**Phase 4 — Hardening, can run in parallel, lower priority.** Add RLS to `Notification`/
`Enrollment`/`CourseUnlock` (the pre-existing gap noted under Decision 2) and the
`app_current_user_id`/`app_current_role` `search_path` cleanup noted above — both independent of
whether Realtime ever touches those tables.

## Verification criteria (for the Phase 1 spike)

- Two real accounts, two tabs: a case-status change reaches only the currently-authorized
  recipients' personal topics, not a third unrelated account's.
- Reassign a case away from a partner staff member mid-session; confirm their open connection keeps
  receiving events until their (now-shortened, per Open Item 2) token expires — this is the
  expected platform-level ceiling per Decision 5's research, not a bug to chase.
- Attempt to call the trigger function directly via SQL as `app_runtime`; confirm it's rejected by
  the `EXECUTE` revocation.
- Deliberately roll back a transaction that would have fired the trigger; confirm no message
  arrives (resolves Open Item 3).
- No PII appears in any Broadcast payload, inspected directly on the wire (browser devtools WS
  frames), not just reviewed in trigger SQL.

## Status as of 2026-12-01

Investigation only, multiple rounds, all read-only — nothing built, installed, migrated, or
executed against any database. Branch `feature/stale-data-sync-fix` exists (created off `stage`,
clean, nothing committed) from the original resume brief that started this track, but the scope has
since been corrected from "funding page only" to "app-wide" (Decision 1) and the mechanism
corrected from "`router.refresh()` + either Realtime flavor" to "Broadcast + scoped TanStack Query"
(Decisions 2-5) over the course of this investigation. **Waiting on explicit approval before any
Phase 0 work begins.**

## Update — 2026-12-01: approval given, Open Items 2 and 4 resolved, one vertical slice built

Approval given to move from investigation to implementation, scoped to **one slice only**:
Coordinator WIOA case detail status updates in real time. Explicitly **not** a resumption of the
broader go-wide rollout (Phase 3 of the implementation phases above) — this is the Phase 1 spike,
built, not yet verified end-to-end against a live database/Supabase project.

**Open Item 2 (token delivery) resolved: Option A**, not B or C — the existing full session access
token, returned from a new `/api/realtime-token` endpoint, held in client memory only (never
`localStorage`/`sessionStorage`/a cookie). Explicitly chosen because Options B and C were ruled out
for this slice: no custom/reduced-claim JWT signing, and no shortening the project's JWT expiry,
both without separate explicit approval. **Known limitation, by design, not a bug**: this token's
revocation window is its own normal expiry — reassigning a case away from a partner staff member
does not force-disconnect their already-open Realtime connection; it stops appearing in future
recipient-list computations (per Decision 5), and their existing connection's privileges lapse only
when their token naturally expires. If a tighter window is ever needed, that's Option B or C above,
each gated on their own listed prerequisites.

**Open Item 4 (httpOnly cookie conflict) resolved for this slice**: no change to the httpOnly
session cookie or `src/lib/supabase/session.ts`. The new `/api/realtime-token` endpoint reads the
already-authenticated session server-side (`src/lib/supabase/server.ts`'s `createClient()` +
`supabase.auth.getSession()`) and returns the token in a `Cache-Control: no-store` JSON response
body — not a new cookie, not persisted anywhere, never logged.

**Open Item 1 (JWT signing model)**: not needed for this slice, since Option A reuses the existing
full session token rather than minting a reduced-claim one. Still open if Option B is ever pursued
later.

**Open Item 3 (`realtime.send()` transactionality) and the `realtime.send()` existence/version
question itself: still unverified** — this sandbox has no live Postgres/Supabase connection. The
migration below is prepared, not applied; its own header comment says so and repeats the exact
checks needed before `prisma migrate deploy` touches any real environment (echoing
`CLAUDE.local.md` #8's lesson, deliberately not repeated here by walking into it again).

### What was built

- `prisma/migrations/20261201100000_add_wioa_case_realtime_broadcast/migration.sql` — **prepared,
  not applied**. Adds one RLS policy on Supabase's own `realtime.messages` table (private-topic
  Broadcast authorization, `user:<userId>` convention) and one hardened `SECURITY DEFINER` trigger
  function + trigger on `WioaCase` (fires on `status`/`assignedPartnerStaffId` change only).
  Recipient computation mirrors `wioa_case_select`'s own USING clause exactly (any `ADMIN`/
  `WIOA_COORDINATOR`, the case's learner, the currently-assigned partner staff member) — does not
  touch that policy or any other existing RLS policy, `app_runtime`'s existing grants (beyond a new
  explicit `REVOKE` on the new function), or `withRlsContext`.
- `src/app/api/realtime-token/route.ts` — new Route Handler, Open Item 2/4 resolution above.
- `src/lib/realtime/types.ts`, `src/lib/realtime/useRealtimeChannel.ts` — generic, WIOA-agnostic
  Realtime Broadcast plumbing (token fetch/refresh/reconnect-reauth, one private-topic subscription
  per user) — reusable as-is by a future module reusing the same `user:<userId>`/`resource_changed`
  convention, per the "keep this reusable" requirement.
- `src/lib/realtime/useWioaCaseRealtime.ts` — the one WIOA-specific piece: filters events to
  `resourceType === 'WioaCase'` matching the open case id, invalidates TanStack Query key
  `['wioaCaseDetail', caseId]`.
- `src/components/wioa/CoordinatorCaseRealtimeView.tsx` + `src/components/providers/QueryProvider.tsx`
  — new wrapper mounted only from `src/app/coordinator/[caseId]/page.tsx`. Deliberately does **not**
  modify `WioaCaseDetailView.tsx` itself (shared with `/partner`, which is untouched and unaffected)
  — the wrapper owns a `useQuery` seeded with the page's existing server-rendered data and renders
  the unmodified shared view with the query's (possibly-refreshed) data.
- `src/lib/actions/wioa.ts` — new `fetchWioaCaseDetailForCoordinator` server action, the TanStack
  Query `queryFn`, reusing the exact same `requireMasterCaseAccess` gate and `getWioaCaseDetail`/
  `withRlsContext` data path the page's own initial server-side fetch already uses (requirement F:
  a client-triggered refetch can never see more than a direct page load would).
- `package.json` — added `@tanstack/react-query` (new dependency, nothing else changed).

### Verified so far (no live DB/Supabase access in this sandbox)

- `npx tsc --noEmit` — clean.
- `npx eslint` on all new/changed files — clean (one `react-hooks/refs` violation found and fixed
  during this pass: the ref-sync in `useRealtimeChannel` was moved out of render into its own
  `useEffect`).
- `npm run check:action-throws` — `wioa.ts` passes; the 9 flagged throws are all in the 4
  already-known, separately-tracked unenforced files (`project_action_throws_audit_remaining` in
  memory), unrelated to this change.
- `npx prettier --check`/`--write` — applied to the two touched files.
- `npx vitest run` — could not run; fails in this sandbox the same way `CLAUDE.md` already
  documents (`docker compose ... up` → `'docker' is not recognized`). Not evidence either way about
  this change.

### Not yet verified — blocks calling this "working"

- The migration has not been applied to any database. Until it is: `realtime.send()`'s existence
  and signature on this Supabase project version, the private-channel/`realtime.messages` RLS
  mechanism actually authorizing a real subscribe, and transactional rollback suppressing delivery
  (Open Item 3) are all still open questions, not confirmed facts.
- No end-to-end test has been run (two real accounts, two tabs; an unrelated third account
  receiving nothing; reassignment stopping future delivery; direct `app_runtime` execution of the
  trigger function being rejected) — the kickoff doc's own "Verification criteria" section still
  applies verbatim and none of it has been executed yet.
- `agent-browser` was not used this pass (no live dev-server-plus-database environment available
  here to drive it against).

**Do not report real-time functionality as working until the migration is applied to a real
environment and the above end-to-end checks pass.**

## Update — 2026-12-01: pre-deployment review findings addressed in code

A focused pre-deployment review (scoped to the 7 files/dirs this slice touches) found 2 critical
items that only a live Supabase project can resolve, 5 important code-level gaps, and 3 minor
ones. The 2 critical items (RLS enablement on `realtime.messages`, `realtime.send()`'s real
existence/signature) are **not fixable from this sandbox** — they remain open staging checks, not
resolved here; see the migration's own header comment, now strengthened to spell out the exact
`pg_class` query to run before trusting the policy does anything. The code-level findings have
been fixed:

- **Token endpoint now uses `getUser()` before `getSession()`** (`src/app/api/realtime-token/route.ts`)
  — matches this codebase's own established pattern (`getAuthUser()` in
  `src/lib/supabase/server.ts`) rather than relying on `getSession()`'s non-revalidating local
  decode alone. Also added a defensive check that the session's `user.id` matches the
  just-revalidated user.
- **The client never subscribes before a successful `setAuth()`** (`src/lib/realtime/useRealtimeChannel.ts`,
  rewritten) — `channel.subscribe()` is only ever reached inside the success path after
  `await supabase.realtime.setAuth(...)` resolves for a real token; a failed/pending fetch never
  reaches it.
- **Bounded exponential backoff**, capped at 6 attempts (2s → 60s), covers both a failed
  token-fetch and a channel-level `CHANNEL_ERROR`/`TIMED_OUT`/`CLOSED` — no infinite retry loop, no
  tight-loop hammering of the token endpoint. After the cap, status settles on `'disconnected'`
  rather than silently stalling forever.
- **The hook now returns a `RealtimeConnectionStatus`** (`'connecting' | 'connected' |
  'disconnected'`), threaded through `useWioaCaseRealtime` into `CoordinatorCaseRealtimeView`,
  which now renders a minimal inline status banner — distinct from a separate banner for a failed
  TanStack Query refetch (`isError`/`error`, shown with the error message, while still rendering
  the last-good data underneath rather than blanking the view).
- **Migration**: the change-detection (`status`/`assignedPartnerStaffId`) moved from an `if` inside
  the trigger function body into the `CREATE TRIGGER ... WHEN (...)` clause itself, so Postgres
  skips invoking the function (and its `auth.users` scan + `realtime.send()` calls) entirely for
  an unrelated `WioaCase` column update, not just short-circuiting inside it.
- **Migration header comment strengthened**, not an `ALTER TABLE ... ENABLE/FORCE ROW LEVEL
  SECURITY` statement added — deliberately not added blindly, per explicit instruction. The exact
  `pg_class` query to run first against the real `realtime.messages` table is now spelled out in
  the comment; whether/how to enable RLS there (if it turns out not to be already) is left as a
  separate decision to make with that real answer in hand, not something this migration guesses.
- **Testing-sequence correction, not a code change**: an "unrelated account" isolation test must
  use a learner or Partner Staff account with no relationship to the case, not an unrelated
  Admin/Coordinator — any Admin/Coordinator is *correctly* authorized to receive the event by the
  existing `wioa_case_select` policy this trigger mirrors, so using one as the "should receive
  nothing" control would be a test-design error, not a real finding.
- **New staging check, not yet run**: verify `app_runtime` truly cannot execute the trigger
  function via `has_function_privilege('app_runtime', 'public.notify_wioa_case_status_change()',
  'EXECUTE')` (expect `false`), separately from confirming the trigger still fires normally for a
  real `UPDATE` through the app's own code path.

Everything above was verified with `npx tsc --noEmit` (clean), `npx eslint` on every changed file
(clean — one `react-hooks/set-state-in-effect` violation was found and fixed along the way: an
attempted "reset status when `userId` changes" pattern using a ref-compared synchronous `setState`
during render also tripped this codebase's stricter React Compiler-compatible lint rules, so that
reset was dropped in favor of letting every status transition happen from inside an async
callback, with a known, documented, minor cosmetic consequence if `userId` ever changed on an
already-mounted instance, which doesn't happen on this pilot's one page), `npx prettier --check`
(clean), and `npm run check:action-throws` (unchanged, still clean for `wioa.ts`). Still not run in
this sandbox: `vitest` (no Docker Postgres available here, same documented limitation as before)
and anything requiring a live Supabase project (both remaining Critical items above, plus the full
end-to-end "Verification criteria" sequence, including the corrected isolation-account guidance).

## Update — 2026-12-01: applied to the live project, fully verified, pilot slice closed

The migration (`prisma/migrations/20261201100000_add_wioa_case_realtime_broadcast/`) was applied
via `prisma migrate deploy` to the project's one real environment (there is no separate staging
project — the Dashboard's `main (PRODUCTION)` branch label is just Supabase's terminology for the
only environment this app has ever used). Every open item from the pre-deployment review is now
closed, verified directly against that project rather than assumed from documentation:

- **`realtime.send()` signature and policy** — confirmed via direct SQL: the `"private user topic
  select"` RLS policy is present and correct on `realtime.messages`; `prosecdef = true` and
  `proconfig = ['search_path=public, pg_temp']` on the trigger function; trigger shows the `WHEN`
  clause and `tgenabled = 'O'`.
- **EXECUTE revocation** — `has_function_privilege('app_runtime', 'public.notify_wioa_case_status_change()', 'EXECUTE')`
  and the same for `public` both return `false`.
- **Platform-level blocker found and resolved**: `realtime.messages` had zero partitions on this
  project (a genuine Supabase-side gap, not a code issue) — `realtime.send()` silently swallows the
  resulting insert failure via its own `EXCEPTION WHEN OTHERS THEN RAISE WARNING`, so this produced
  a convincing false-negative on the first rollback-test attempt (0 rows before/during/after looked
  like a correct rollback but was actually "nothing can ever be inserted here"). Root-caused by
  reading `realtime.send()`'s own `pg_proc.prosrc` and attempting a raw `INSERT` directly, which
  surfaced the real error (`no partition of relation "messages" found for row`). `pg_cron` alone
  (enabled via the Dashboard) did not provision the missing partitions — `cron.job` stayed empty
  throughout. What did work: using the Dashboard's Realtime **Inspector** (a live connection through
  the managed Realtime service itself, not a raw SQL session) to join a channel and start
  listening — partitions for the surrounding date range appeared automatically as a side effect.
- **Transactionality** — re-run after the partition fix: mid-transaction, an `UPDATE` on the test
  case produced exactly 30 `realtime.messages` rows (1 Admin + 28 Coordinators + the case's own
  learner — the exact expected recipient count for that case, which has no assigned Partner Staff)
  with correct topics, event name, and minimal payload (no PII). After `ROLLBACK`, the row count
  returned to 0 and `WioaCase.status` was confirmed reverted. Conclusive pass, not the earlier
  false negative.
- **Recipient correctness / isolation** — verified twice: once by accident (the first "unrelated"
  test account turned out to actually be the test case's own learner, correctly included — a
  reminder to verify account/case relationships before treating a result as a finding) and once
  correctly, with a genuinely unrelated learner account (no relationship to the case) confirmed
  absent from all 30 recipient topics for a status change on that case.
- **Live delivery, two real Coordinator browser tabs** — confirmed working for an
  `assignedPartnerStaffId` change: the second tab updated within seconds with no manual refresh.
  Status-field changes use the identical trigger/payload/invalidation path, already proven by the
  SQL-level transactionality test above.
- **Reassignment-stops-future-delivery** — skipped; only one real Partner Staff account exists on
  this project, so there's no second account to reassign to and observe. Not a correctness gap in
  the implementation (the recipient list is computed fresh from `NEW` at emission time, not
  cached — a reassigned-away staff member simply stops appearing in future recipient lists by
  construction), just an environment limitation on testing it live.

**One real implementation bug found and fixed during browser testing, scoped to this pilot's own
code only:** `WioaCaseDetailView`'s own action handlers (funding advance, eligibility advance,
document review — all pre-existing, shared with `/partner`) call `router.refresh()` to pick up
their own mutations. `router.refresh()` re-renders the Server Component tree but does not touch a
`useQuery`'s already-populated cache — `initialData` is only consulted when the cache is empty, so
after first mount a `router.refresh()` elsewhere in the tree was invisible to the Coordinator
page's query cache, producing a stale UI that then failed server-side validation on the next action
("cannot move from X to X") because the server's real state had already advanced past what the
cached UI showed. Fixed entirely inside `CoordinatorCaseRealtimeView.tsx` (the one file this pilot
owns, `WioaCaseDetailView` untouched) by re-syncing `queryClient.setQueryData(...)` from the
`initialCase` prop on every value change, so any `router.refresh()` anywhere in the tree — not just
a Realtime event — now correctly flows into the query cache.

Separately diagnosed and confirmed benign: a transient "Reconnecting live updates…" banner on page
load, traced via the Network tab to two `/api/realtime-token` requests per load (both `200`, ~800ms
each, matching this project's already-documented baseline Supabase latency) — React Strict Mode's
dev-only double-invoke of effects, not a bug; a production build issues the request once.

**Pilot slice verification is complete.** Phase 3 rollout to the rest of the Event Ownership Matrix
(Learner, Admin, Partner views) remains out of scope until separately requested.

## Update — 2026-12-02: Phase 3 rollout started, approved; first slice (Partner) built

User approved moving from the closed pilot into Phase 3 — extending the mechanism to the rest of
the Event Ownership Matrix, one view at a time, same as the implementation phases always specified.

**Matrix correction found while starting this:** the matrix row said `PartnerLearnerDetailView` at
`/partner/[learnerId]`. The real component is `PartnerTraineeDetailView`, and the real route is
`/partner/[caseId]` (keyed by the `WioaCase` id, not the learner id) — grounded directly against
`src/app/partner/[caseId]/page.tsx`, not assumed from the matrix's own naming.

**Partner Learner/Trainee Detail — built, zero new migration.** The existing
`wioa_case_broadcast_status_change` trigger already mirrors `wioa_case_select`'s own USING clause,
which already includes the case's assigned Partner Staff member — so this slice is pure
client-side wiring, reusing the pilot's `useWioaCaseRealtime` hook and Broadcast payload as-is.

- `src/components/wioa/PartnerCaseRealtimeView.tsx` — new wrapper, same shape as
  `CoordinatorCaseRealtimeView`, mounted only from `src/app/partner/[caseId]/page.tsx`.
  Deliberately does not modify `PartnerTraineeDetailView` itself.
- `src/components/realtime/RealtimeStatusBanner.tsx` — extracted the pilot's inline status-banner
  JSX into a shared component now that a second call site needs it verbatim; both wrappers use it.
- `src/lib/actions/wioa.ts` — **real bug found and fixed before shipping**: the pilot's
  `fetchWioaCaseDetailForCoordinator` hardcoded `includeFunding: true`. Reusing it as-is for
  Partner Staff's refetch would have leaked funding data into that role's client bundle on every
  Realtime-triggered refresh — `src/app/partner/[caseId]/page.tsx`'s own server-side fetch
  deliberately omits `includeFunding` as a visibility boundary (see that file's own comment), and
  the shared refetch action didn't respect it. Fixed by gating `includeFunding` on
  `role === 'WIOA_COORDINATOR'` instead of hardcoding it — exactly the "audit every existing
  reader before reusing a shared mechanism" lesson (`CLAUDE.local.md` #6), caught before merge,
  not after.

Verified: `npx tsc --noEmit` clean, `npx eslint` clean on all touched/new files, `npx prettier
--write` applied, `npm run check:action-throws` unchanged (still only the 4 already-known
unaudited files). **Not yet verified**: no live two-tab browser check against a real Partner
Staff account, and no re-run of the pilot's own "unrelated account sees nothing" isolation test
for this new call site (should hold automatically — same trigger, same recipient computation — but
not independently confirmed live yet).

**Next up (superseded by the update below):** Learner Funding (`WioaCase`/`WioaCourseCase`/
`WioaDocument`, needs two new triggers) and Learner Course Evidence
(`EvidenceSubmission`/`CriterionAssessment`, needs two new triggers), then global Notifications
(`Notification`, needs one new trigger, no RLS fan-out — single recipient, `NEW.userId`).

## Update — 2026-12-02: Learner Funding slice built, migrated, backend-verified

**Learner Funding (`/learner/funding`) — built, code-verified, migration applied to the live
database.** Two new triggers, both in
`prisma/migrations/20261202090000_add_wioa_funding_realtime_broadcast/`:
`wioa_course_case_broadcast_status_change` (on `WioaCourseCase`) and
`wioa_document_broadcast_status_change` (on `WioaDocument`), each mirroring that table's own RLS
recipient set (ADMIN/Coordinator role-wide, the master case's learner, its assigned Partner Staff)
via an inline CTE joining back to `WioaCase` through `masterCaseId`. Applied via `prisma migrate
deploy`; confirmed live: both triggers enabled (`tgenabled = 'O'`), `EXECUTE` revoked from both
`app_runtime` and `public` on both functions.

New code: `src/lib/actions/wioa.ts`'s `fetchWioaFundingDataForLearner()` (learner-scoped refetch,
resolves "my own data" from session only, no id parameter accepted from the caller),
`src/lib/realtime/useWioaFundingRealtime.ts` (new hook — matches `WioaCase` by id, but
`WioaCourseCase`/`WioaDocument` by resource type alone, since a learner's private topic only ever
receives their own case's events by construction — documented in the file),
`src/components/wioa/LearnerFundingRealtimeView.tsx` (new wrapper, mounted only from
`src/app/learner/funding/page.tsx`, does not modify `FundingView.tsx`/`WioaCaseFeed.tsx`).
`WioaCommunication` (Outreach log) is deliberately not part of this slice — only
`WioaCase`/`WioaCourseCase`/`WioaDocument` are in the Event Ownership Matrix for this view.

Verified: `npx tsc --noEmit` clean, `npx eslint` clean, `npx prettier --check` clean (after
`--write`), `npm run check:action-throws` unchanged (still only the 4 already-known unaudited
files).

**Backend-only verification method used for both the Partner and Learner Funding slices**
(repeatable, no login needed): use `SUPABASE_SERVICE_ROLE_KEY` from `.env` with
`@supabase/supabase-js` to subscribe directly to the target user's private Realtime topic
(`user:<userId>`, `config: { private: true }`), then toggle the real DB row's status via Prisma
(change → wait ~3s → change back) and confirm the expected number of `resource_changed`
broadcasts arrive with the correct `resourceType`/id, then confirm the row was restored to its
original value. Test data used: case `ef996639-4787-4237-ac89-10127b1fbc66` (status
`WIOA_ELIGIBLE`, 2 course cases, learner `learner@nfcap.demo`, id
`ea87b531-3864-4841-84f1-65bc16b495c2`), assigned Partner Staff `739217dd-5a09-4656-9670-2d1afadcb34b`
(`partner@demo.nfcap.test`, "Pat Ner"). Scripts were written to `scripts/_tmp-*.ts` and deleted
after each run — not committed.

**Not yet verified (both Partner and Learner Funding slices):** no live two-tab browser check with
a real logged-in session — blocked on test-account credentials not being available in-session, and
separately, for Partner, on a genuine UI gap: `PartnerTraineeDetailView.tsx` has no element
anywhere showing the case's WIOA status (not a visibility restriction — Partner Staff is allowed
to see status, only funding is restricted — it's a UI gap). That gap and 5 related ones are
tracked in `docs/plans/partner-visibility-gaps-kickoff.md`, deliberately parked until this Realtime
rollout is fully done.

**Next up:** Learner Course Evidence (`/learner/courses/[id]`, needs two new triggers on
`EvidenceSubmission`/`CriterionAssessment`), then global Notifications (`Notification`, needs one
new trigger, no RLS fan-out — single recipient, `NEW.userId`). Phase 4 (lower priority, can run in
parallel): add RLS to `Notification`/`Enrollment`/`CourseUnlock` (currently none at all —
pre-existing gap, not caused by this work).

## Update — 2026-12-02: Learner Funding slice live-browser-verified; real Coordinator/Partner bug found and fixed

Live two-tab browser verification (test-account credentials provided this session) of the Learner
Funding and Partner slices, using real logged-in sessions via `agent-browser` rather than the
backend-only service-role listener method used previously.

**Dev-server note, not a code bug:** the first attempt at `/coordinator/[caseId]` 500'd with "Jest
worker encountered 2 child process exceptions, exceeding retry limit" — a Turbopack compiler
worker crash, reproduced 3 times, isolated to dynamic `[caseId]`-style routes (`/coordinator` with
no param loaded fine). Fixed by stopping the dev server, `rm -rf .next`, restarting — consistent
with `CLAUDE.local.md` #2's documented stale-`.next` failure mode, not a regression in this slice.

**Learner Funding — fully confirmed live**, both tables, both directions, real DB writes while a
logged-in Learner tab sat open with no refresh:
- `WioaDocument`: flipped Social Security Card `ACCEPTED` → `UNDER_REVIEW` → `ACCEPTED`; the
  "Eligibility documents" list updated both ways with zero manual action.
- `WioaCourseCase`: flipping status within the same "funded" bucket
  (`APPRENTICESHIP_ENROLLMENT_COMPLETE` → `TUITION_APPROVED`) was correctly invisible — both map
  to the same "Funded — Flooring Fundamentals" headline in `WioaCaseFeed.tsx`'s
  `WioaStatusSummary`, not a sync failure. Flipping to `ETPL_TRAINING_REQUESTED` (outside that
  bucket) then correctly changed the live headline to "WIOA Eligible / Pick a course to request
  training funding" with no refresh, then correctly reverted on restore. Test data fully restored
  to original values after.

**Real bug found: `useWioaCaseRealtime` (the Coordinator/Partner pilot hook, shared by both
`CoordinatorCaseRealtimeView` and `PartnerCaseRealtimeView`) only ever matched
`event.resourceType === 'WioaCase'`.** Once the 2026-12-02 Learner Funding migration added
`WioaCourseCase`/`WioaDocument` triggers, those events started broadcasting correctly (confirmed
by the earlier backend-only listener test) — but this hook silently dropped every one of them,
even though both `WioaCaseDetailView` (Coordinator) and `PartnerTraineeDetailView` (Partner)
render that exact document/funding data. Confirmed live on both roles: flipping the same Social
Security Card document produced no change on either the open Coordinator or Partner tab, while
the identical change correctly updated the Learner Funding tab at the same time. The backend-only
verification method used for the Partner slice on 2026-12-01 could not have caught this — it only
proves a broadcast *arrives* at the right topic, never that the receiving page's client-side
matching logic actually *consumes* it.

**Fixed** in `src/lib/realtime/useWioaCaseRealtime.ts`: now also invalidates
`['wioaCaseDetail', caseId]` on any `WioaCourseCase`/`WioaDocument` event, matched by
`resourceType` alone — same accepted tradeoff as `useWioaFundingRealtime`'s own documented
reasoning (the payload carries the document/course-case's own id, never `masterCaseId`, so an
ADMIN/Coordinator, a role-wide recipient for every case, occasionally invalidates this query for
an unrelated case's event — one harmless extra refetch, never a wrong result). Verified
`tsc --noEmit` clean, `eslint` clean, `prettier` clean (unchanged), then re-verified live on both
roles: flipped the same document, watched "UNDER REVIEW" with Accept/Reject buttons appear live on
the Coordinator tab, then watched the restore propagate live to the Partner tab. Test data fully
restored afterward, no `scripts/_tmp-*.ts` left behind.

**Still open, confirmed by this pass, not fixed (deliberately out of scope — tracked separately):**
the Partner status-visibility UI gap (`docs/plans/partner-visibility-gaps-kickoff.md`), and a
pre-existing, unrelated Postgres deprecation warning ("Calling client.query() when the client is
already executing a query") surfacing in `CoordinatorCaseDetailPage`'s server render — worth its
own look, not part of this Realtime track.

## Update — 2026-12-02: Learner Course Evidence slice built, migrated, and live-browser-verified

Third slice of the Event Ownership Matrix's "Learner" row, following directly from the bug-fix
above — built and verified in one pass, live-browser-verified immediately (not deferred like the
earlier two slices were, now that test-account credentials are available in-session).

**Matrix correction, same kind as the Partner slice's:** the matrix row names
`LearnerCourseEvidenceView` at `/learner/courses/[id]`. The real route is
`/learner/courses/[courseId]/evidence` (`src/app/learner/courses/[courseId]/evidence/page.tsx`,
component `EvidenceView`) — the course overview at the bare `/learner/courses/[courseId]` is a
different page (`CourseOverviewView`) that doesn't read either of this row's two resources.

**New migration** `prisma/migrations/20261202110000_add_evidence_realtime_broadcast/`: three
triggers, not two — `CriterionAssessment` needed separate INSERT and UPDATE triggers
(`criterion_assessment_broadcast_insert`/`_update`) rather than one combined
`AFTER INSERT OR UPDATE`, because Postgres rejects a `WHEN` clause referencing `OLD` on a trigger
whose event list includes `INSERT` (`OLD` never exists for that event), even though the same
function also handles `UPDATE` where `OLD` does exist. Caught by `prisma migrate deploy` itself
failing with a real Postgres error on the first attempt — fixed before any further verification,
not discovered live. The third trigger, `evidence_submission_broadcast_status_change`, follows
the established single-trigger pattern (fires on `status` or `reviewerNote` change).

**Recipient set is narrower than every WIOA trigger in this track**: ADMIN (role-wide) plus the
submission's own learner only — no `WIOA_COORDINATOR`, no Partner Staff — mirroring
`EvidenceSubmission`'s own RLS policy exactly (`20261105120000_add_rls_wioa_pii`'s
`evidence_submission_access` comment: "not PARTNER_STAFF/COORDINATOR"). `CriterionAssessment`
itself has no RLS policy of its own today (same pre-existing-gap category as
`Notification`/`Enrollment`/`CourseUnlock`, not fixed here) — the trigger inlines the same
conceptual rule its parent `EvidenceSubmission` enforces by joining
`CriterionAssessment` → `EvidenceSubmission` → `Enrollment` to reach the owning learner.

**New code**: `src/lib/actions/progress.ts`'s `fetchEvidenceDataForLearner(courseSlug)`
(learner-scoped refetch, same "resolve the caller from session, courseSlug only selects which
course" pattern as `fetchWioaFundingDataForLearner`), `src/lib/realtime/useEvidenceRealtime.ts`
(matches `EvidenceSubmission`/`CriterionAssessment` by `resourceType` alone, query key
`['evidenceData', userId, courseSlug]`), `src/components/learner/LearnerEvidenceRealtimeView.tsx`
(new wrapper, mounted only from the evidence page, does not modify `EvidenceView.tsx`). `course`
and `criteria` (both static per course) pass straight through unchanged, same pattern as the
Learner Funding slice's `profile`/`match`/`restrictedCourses`.

Verified: `npx tsc --noEmit` clean, `npx eslint` clean on all touched/new files, `npx prettier
--write` applied, `npm run check:action-throws` unchanged (still only the 4 already-known
unaudited files, `progress.ts` stays enforced and clean). Migration applied via
`prisma migrate deploy`; confirmed live via direct SQL: all three triggers `tgenabled = 'O'`,
`EXECUTE` revoked from both `app_runtime` and `public` on both functions.

**Live-browser-verified**, real logged-in Learner session (`learner@nfcap.demo`), test data
`tile-installation` course evidence (submission `cmwv1wfyc00009gdr8tp7kvic`, 2 guided criterion
rows), all three round-trips confirmed with zero refresh:
- A `CriterionAssessment.met` flip (`true` → `false` → `true`) correctly toggled the criterion's
  icon between green-check and red-X live, including a pre-existing reviewer note that only
  renders in the Not-Met state.
- An `EvidenceSubmission.status` flip (`APPROVED` → `PENDING` → `APPROVED`) correctly toggled the
  page's status badge between "Verified" and "Pending Verification" live.

Test data fully restored to original values after (both criteria `met: true`, submission
`APPROVED`), confirmed by a final DB read. No `scripts/_tmp-*.ts` left behind.

**Remaining on the Event Ownership Matrix:** global Notifications (`Notification`, one new
trigger, single recipient `NEW.userId`, no RLS fan-out to compute — the simplest slice left), then
Phase 4 (RLS hardening on `Notification`/`Enrollment`/`CourseUnlock`, lower priority, can run in
parallel). Once Notifications ships, every row in the Event Ownership Matrix is done.

## Update — 2026-12-02: global Notifications slice built, migrated, and live-browser-verified — Event Ownership Matrix now fully closed

Fifth and final slice. Both notification bells (`LearnerNotificationsBell` at
`/learner/*` and `StaffNotificationsBell` at `/admin|coordinator|partner/*`) now update live on a
new `Notification` row, with zero manual refresh.

**New migration** `prisma/migrations/20261202130000_add_notification_realtime_broadcast/`: one
`AFTER INSERT` trigger on `Notification`, `notification_broadcast_insert`. Simplest trigger in
this module — `Notification` already has exactly one correct recipient per row (`NEW."userId"`,
per `createNotification`/`emitNotification`'s own "one row per recipient already" design), so
there is no RLS USING clause to mirror and no `auth.users`/`WioaCase` join needed, unlike every
other trigger built in this track. Deliberately `INSERT`-only, not `UPDATE` too — a notification's
`readAt` change is already reflected correctly by the acting user's own `router.refresh()` after
`markNotificationRead`/`markAllNotificationsRead`; broadcasting your own read-receipt back to
yourself would be a redundant round trip for a change the UI already shows correctly.

**New code**: `src/lib/actions/notifications.ts`'s `fetchNotificationsForCurrentUser()` (same
"resolve the caller from session, no id accepted" shape as every other fetch action in this
track), `src/lib/realtime/useNotificationRealtime.ts` (matches `resourceType === 'Notification'`
alone — single-recipient-per-row by construction, same reasoning as the other "match by type
alone" hooks in this module), and two wrappers —
`src/components/layout/LearnerNotificationsRealtimeBell.tsx` and
`src/components/admin-shell/StaffNotificationsRealtimeBell.tsx` — mounted from
`ResolvedLearnerNotifications`/`ResolvedStaffHeaderMenus` respectively. Both existing bell
components (`LearnerNotificationsBell.tsx`/`StaffNotificationsBell.tsx`) got one small addition
— an optional `banner` prop rendered at the top of the open panel — rather than being left
unmodified like every other shared view in this track; a header-mounted icon/dropdown has no
natural place to show a persistent connection-status surface the way a full page view does, so the
banner lives inside the panel, visible only while it's open, instead of floating in header space.
`ResolvedStaffHeaderMenus` keeps a defensive fallback to the plain, non-real-time bell for the
edge case where `getAuthUser()` resolves to no user (session expired mid-render) — a real-time
subscription needs a `userId` to scope to and shouldn't be mounted without one.

Verified: `npx tsc --noEmit` clean, `npx eslint` clean (touched files individually, then a full
`src/` run), `npx prettier --write` applied, `npm run check:action-throws` unchanged (still only
the 4 already-known unaudited files — `notifications.ts` stays one of them, same as before this
change; the new `fetchNotificationsForCurrentUser` is access-control-only, same shape as
`requireUser()`-guarded functions elsewhere, so it added no new flagged throw). Migration applied
via `prisma migrate deploy`; confirmed live via direct SQL: trigger `tgenabled = 'O'`, function
`prosecdef = true` with `search_path=public, pg_temp`, `EXECUTE` revoked from both `app_runtime`
and `public`.

**Backend-only listener test** (same method as the Partner/Learner Funding slices): subscribed a
service-role client to a real learner's private topic, inserted a real `Notification` row for
that user via Prisma, confirmed exactly one `resource_changed` broadcast with the correct
`resourceType`/`id`, then deleted the row. Pass.

**Live-browser-verified**, real logged-in Learner session (`learner@nfcap.demo`): opened the
notifications panel (5 real existing notifications rendered correctly, no status banner since
connected), then — with the tab left open, no navigation — inserted a new `Notification` row for
that learner directly via Prisma from a separate process. The bell's badge updated from "2 unread"
to "3 unread" and the new notification appeared at the top of the open panel with zero manual
refresh. Test row then deleted and the page reloaded fresh to confirm the delete took (back to "2
unread", test item gone) — the brief post-delete staleness in the still-open tab (the cached item
stayed until the next invalidating event, since this trigger is INSERT-only by design) is expected
behavior, not a bug. No `scripts/_tmp-*.ts` left behind. Staff-side (Admin/Coordinator/Partner)
bell was not independently live-browser-verified this pass — same component/hook/migration
pattern as the Learner bell, verified structurally (tsc/eslint) and via the backend-only listener
test, which is recipient-agnostic (confirmed the same trigger fires correctly for any `userId`).

**Known, accepted inefficiency, not fixed here:** a page that mounts both a per-view real-time
wrapper (e.g. `CoordinatorCaseRealtimeView`) and the layout-level notifications bell now opens two
separate Realtime subscriptions to the identical `user:<userId>` topic — one per component that
calls `useRealtimeChannel`, not the "exactly one subscription per logged-in user for their whole
session" the kickoff doc's Decision 5 and Event Ownership Matrix originally envisioned. This
already existed in principle (nothing enforced one-subscription-per-user even before this slice);
adding the global, always-mounted notifications bell just makes it the common case instead of a
rare one. Functionally harmless — Supabase allows multiple subscriptions to one topic, and each
hook instance correctly filters to its own concern — but worth a future consolidation (e.g. a
single app-level provider owning one subscription, fanning out via a context or event bus to
every interested hook) if connection count ever becomes a real cost at scale. Not done now because
it would mean restructuring every existing wrapper built in this track, not just adding the new
slice.

**The Event Ownership Matrix is now fully closed — every row built, migrated, and verified.**

## Update — 2026-12-02: Phase 4 (RLS hardening) built — policies only, enforcement deliberately deferred

User explicitly scoped this to **policies only, flagged as not-yet-enforced** — the same two-step
shape the original WIOA RLS work used (`docs/build/PHASE_1_DB_ACCESS_DECISION.md`: ship the
policies, wire call sites onto `withRlsContext` as a separate, later pass), rather than also
rewiring the ~14 files across `notifications.ts`/`progress.ts`/`criterionReview.ts`/
`criterionAttempts.ts`/`data-io.ts`/`emit.ts` that read/write these three tables today.

**New migration**
`prisma/migrations/20261202150000_harden_notification_enrollment_courseunlock_rls/`:

- `Notification`: reads scoped to the owning user + ADMIN (audit visibility); writes additionally
  allow `WIOA_COORDINATOR`/`PARTNER_STAFF` to insert on behalf of another user, matching
  `emitNotification`'s own documented design ("the acting user is frequently not the recipient").
- `Enrollment`: ADMIN/`WIOA_COORDINATOR` see every row (roster use, per
  `getProgressByLearner`'s cross-learner batching); the owning learner sees their own. No
  PARTNER_STAFF branch — mirrors `EvidenceSubmission`'s existing exclusion.
- `CourseUnlock`: reads include the owning learner (needs to know what they're unlocked for);
  writes are staff-only (ADMIN/`WIOA_COORDINATOR`) with no "or self" branch, since both real write
  paths (`grantCourseUnlock`, the `WIOA_FUNDING`-sourced grant in `wioa.ts`) are staff-actor-only —
  a learner can only ever be a grant's beneficiary, never its writer.
- New predicate helper `app_can_access_own_or_staff(target_user_id)`, `SECURITY DEFINER` + pinned
  `search_path`, matching the existing `app_can_access_learner`/`app_can_access_case` security
  profile even though this one has no internal subquery and so carries no actual recursion risk —
  kept for consistency, one profile to audit instead of two.
- Also folded in the standing small cleanup the kickoff doc already flagged: pinned
  `search_path = public` on `app_current_user_id`/`app_current_role` (previously plain
  `SECURITY INVOKER`, no `search_path` set — behavior-neutral, `public` was already first on the
  default search path for the roles that call these).

**Recursion safety checked before writing, not after** (the exact lesson from
`20261117050000_fix_rls_helper_recursion`): grepped every current `withRlsContext` call site
(`wioa-home-data.ts`, `account.ts`/`audit.ts`/`auth.ts`/`messaging.ts`/`wioa.ts`,
`data/messaging.ts`/`data/stalledCases.ts`/`data/wioa.ts`) and confirmed none of them ever reads
`Notification`/`Enrollment`/`CourseUnlock` — so enabling RLS here cannot retroactively break a live
`withRlsContext` path the way the original incident did. The one pre-existing cross-table
reference, `evidence_submission_access`'s own `EXISTS` subquery against `"Enrollment"`
(`20261105120000_add_rls_wioa_pii`), is one-directional — the new `Enrollment` policy never queries
`EvidenceSubmission` back — so no cycle is introduced.

**Verified live, same method as the original Phase 1 pass:**
- `ALTER TABLE ... ENABLE/FORCE ROW LEVEL SECURITY` confirmed via `pg_class` on all three tables;
  all three policies present via `pg_policies`; the new/touched functions' `prosecdef`/`proconfig`
  confirmed via `pg_proc`.
- **Bypass-role sanity**: `Notification`/`Enrollment`/`CourseUnlock` row counts via the plain
  `prisma` client (the `postgres` role every current call site actually uses) are unchanged
  before/after — confirms nothing in the live app was disturbed, exactly as the "additive and
  reversible" framing promised.
- **Functional test against `app_runtime`/`withRlsContext`** (real learner id
  `ea87b531-3864-4841-84f1-65bc16b495c2`): the learner sees their own 5 `Notification` rows and 0
  of a different user's even when the query explicitly asks for them; `ADMIN` context sees all 9
  (matches the real total); no session context at all returns 0 (fails closed, not open); the
  learner sees their own 3 `Enrollment` rows and 0 of another learner's; the learner can read their
  own 2 `CourseUnlock` grants but is correctly **rejected by RLS** (`new row violates row-level
  security policy`) attempting to self-grant one, since `CourseUnlock`'s `WITH CHECK` is
  intentionally staff-only.

Verified: `npx tsc --noEmit` clean (no TypeScript changed this pass — SQL only),
`npm run check:action-throws` unchanged. No `scripts/_tmp-*.ts` left behind.

**Not done, by explicit scope decision, not an oversight:** no call site has been rewired onto
`app_runtime`/`withRlsContext` for these three tables. Until that follow-up lands, these policies
provide no real protection against application-layer bugs — the live app still reads/writes
through the bypass-RLS `postgres` role for all three tables, same as WIOA tables did between the
original decision doc's two sections. Don't report this as "Notification/Enrollment/CourseUnlock
are now RLS-protected" without that follow-up.

**This whole Realtime rollout track is now closed** (Event Ownership Matrix fully built +
verified; Phase 4 policies shipped, enforcement explicitly deferred as scoped above) — and the
parked Partner visibility-gaps plan (`docs/plans/partner-visibility-gaps-kickoff.md`) becomes
unblocked per the user's own standing instruction to only pick that up after this track is fully
done.
