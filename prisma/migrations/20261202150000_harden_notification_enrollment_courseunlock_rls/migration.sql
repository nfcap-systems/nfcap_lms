-- Phase 4 hardening (docs/plans/realtime-sync-architecture-kickoff.md) — RLS on the three tables
-- that have had none at all since they were created: `Notification`, `Enrollment`,
-- `CourseUnlock`. Pre-existing gap, not caused by the Realtime rollout; surfaced while building
-- that work's Notifications slice.
--
-- SCOPE, DELIBERATELY NARROW — policies only, enforcement NOT wired up this pass:
--
-- Every current reader/writer of these three tables (src/lib/actions/notifications.ts,
-- src/lib/actions/progress.ts, src/lib/data/progress.ts, src/lib/data/criterionReview.ts,
-- src/lib/data/criterionAttempts.ts, src/lib/actions/data-io.ts, src/lib/notifications/emit.ts,
-- src/lib/actions/wioa-notifications.ts) goes through the plain `prisma` client
-- (src/lib/prisma.ts), which connects as the `postgres` role. Per
-- docs/build/PHASE_1_DB_ACCESS_DECISION.md, that role has BYPASSRLS and owns every table, so it
-- ignores every policy below unconditionally — exactly the same state WIOA/PII tables were in
-- between that decision doc's "What's been built" and "wiring real call sites" sections. This
-- migration is additive and reversible, and breaks nothing, for the same reason: nothing reads
-- through app_runtime/withRlsContext for these tables yet, so there is no existing behavior to
-- disturb. **These policies provide no real protection until a follow-up pass rewires the call
-- sites above onto `withRlsContext`** — do not report this as "Notification/Enrollment/
-- CourseUnlock are now RLS-protected" without that follow-up; report it as "policies are in
-- place, enforcement is a separate, not-yet-scheduled pass," the same honest framing the WIOA
-- decision doc used for itself.
--
-- RECURSION SAFETY (checked before writing this, per the lesson in
-- prisma/migrations/20261117050000_fix_rls_helper_recursion): confirmed by grep that nothing
-- using withRlsContext today (src/app/learner/wioa-home-data.ts, src/lib/actions/{account,audit,
-- auth,messaging,wioa}.ts, src/lib/data/{messaging,stalledCases,wioa}.ts) ever reads
-- Notification/Enrollment/CourseUnlock — so turning RLS on here cannot retroactively break any
-- live `withRlsContext` call path. The one existing cross-table reference,
-- `evidence_submission_access`'s EXISTS-against-"Enrollment" subquery
-- (20261105120000_add_rls_wioa_pii), is one-directional — Enrollment's own new policy below never
-- queries EvidenceSubmission back — so no cycle is introduced either.
--
-- New predicate helper mirrors the existing style (app_can_access_learner/app_can_access_case):
-- SECURITY DEFINER + pinned search_path, even though this one has no internal subquery and so
-- carries no actual recursion risk — kept for consistency with every other RLS predicate helper
-- in this codebase, so a future auditor checks one security profile, not two.
CREATE OR REPLACE FUNCTION app_can_access_own_or_staff(target_user_id text) RETURNS boolean AS $$
  SELECT
    app_current_role() IN ('ADMIN', 'WIOA_COORDINATOR')
    OR app_current_user_id() = target_user_id;
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

-- Cleanup also scoped to this pass (noted as a "worth a small separate cleanup" item in the
-- kickoff doc's "Security hardening requirements" section): app_current_user_id/app_current_role
-- were left as plain SECURITY INVOKER with no search_path pinned when first added
-- (20261105120000_add_rls_wioa_pii) — lower risk than the self-referencing predicate helpers given
-- their trivial bodies (no subquery, nothing to hijack via search_path), but inconsistent with
-- every other function in this module. Pinning them now for the same "one security profile"
-- reason as app_can_access_own_or_staff above; behavior is unchanged (`public` is already first
-- on the default search_path for these roles).
ALTER FUNCTION app_current_user_id() SET search_path = public;
ALTER FUNCTION app_current_role() SET search_path = public;

-- 1. Notification — a personal inbox, not a shared roster. Reads stay scoped to the owning user
-- (plus ADMIN, for audit/support visibility — no broader staff role needs to browse another
-- user's notification feed). Writes are intentionally broader than reads: `createNotification`
-- (src/lib/actions/notifications.ts) is gated to ADMIN/WIOA_COORDINATOR actors writing on behalf
-- of another user by design, and that file's own comment on `emitNotification` is explicit that
-- a system-generated notification's acting user "is frequently not the recipient and often isn't
-- ADMIN/WIOA_COORDINATOR at all" (e.g. a Partner Staff action triggering a learner-facing
-- notification) — so WITH CHECK also allows PARTNER_STAFF to insert a row for someone else,
-- matching that documented design intent rather than guessing a narrower rule that would block a
-- real, intended caller once this is ever wired to app_runtime.
ALTER TABLE "Notification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Notification" FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_access ON "Notification"
  USING (app_current_role() = 'ADMIN' OR "userId" = app_current_user_id())
  WITH CHECK (
    app_current_role() IN ('ADMIN', 'WIOA_COORDINATOR', 'PARTNER_STAFF')
    OR "userId" = app_current_user_id()
  );

-- 2. Enrollment — mirrors the existing LearnerProfile-style rule (app_can_access_learner) minus
-- the PARTNER_STAFF branch: ADMIN/WIOA_COORDINATOR see every row (src/lib/data/progress.ts's
-- getProgressByLearner batches across learners for admin/coordinator rosters), the owning learner
-- sees their own. Unlike EvidenceSubmission (ADMIN-only plus the owning learner, no coordinator
-- branch), Enrollment itself is plain course-progress metadata, not submitted evidence content,
-- so WIOA_COORDINATOR gets the same roster-wide visibility ADMIN does. `enroll()`
-- (src/lib/actions/progress.ts) is self-service (`requireUser()`, writes `learnerId: user.id`) —
-- no admin-assignment write path exists for this table today, but WITH CHECK still allows
-- ADMIN/WIOA_COORDINATOR for symmetry with the read policy and in case one is added later, same
-- reasoning as every other table in this module.
ALTER TABLE "Enrollment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Enrollment" FORCE ROW LEVEL SECURITY;
CREATE POLICY enrollment_access ON "Enrollment"
  USING (app_can_access_own_or_staff("learnerId"))
  WITH CHECK (app_can_access_own_or_staff("learnerId"));

-- 3. CourseUnlock — both real write paths (`grantCourseUnlock` in src/lib/actions/progress.ts,
-- and the `WIOA_FUNDING`-sourced grant in src/lib/actions/wioa.ts's funding-status advance) are
-- staff-only (ADMIN / WIOA_COORDINATOR actor, never the learner themselves) — a learner can only
-- ever be the read-side beneficiary of a grant, never its writer, so WITH CHECK is staff-only
-- (no "or the learner themselves" branch, unlike Enrollment/Notification above). Reads still
-- include the learner, who needs to see their own unlock grants to know which courses they can
-- access (CourseAccessCard / src/lib/data/progress.ts's CourseUnlockRecord).
ALTER TABLE "CourseUnlock" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CourseUnlock" FORCE ROW LEVEL SECURITY;
CREATE POLICY course_unlock_access ON "CourseUnlock"
  USING (app_can_access_own_or_staff("learnerId"))
  WITH CHECK (app_current_role() IN ('ADMIN', 'WIOA_COORDINATOR'));
