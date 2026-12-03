-- Real-time Broadcast pilot — Coordinator WIOA case detail status updates
-- (docs/plans/realtime-sync-architecture-kickoff.md).
--
-- *** NOT YET APPLIED TO ANY LIVE ENVIRONMENT — DO NOT `prisma migrate deploy` BLINDLY. ***
-- Per CLAUDE.local.md #8 and the explicit instruction this migration was written under: this must
-- first be verified against the actual Supabase project —
--   1. Does `realtime.send(payload, event, topic, private)` exist on this project's Realtime
--      extension version, with this exact signature? (Not confirmed from this environment — no
--      live DB/dashboard access. Check via \df realtime.send or the Dashboard before applying.)
--   2. Is RLS already ENABLED (and ideally FORCE'd) on `realtime.messages` in this project?
--      *** This migration deliberately does NOT run ALTER TABLE ... ENABLE/FORCE ROW LEVEL
--      SECURITY on `realtime.messages` — do not add it blindly. *** If RLS is not already
--      enabled there, the policy below is inert (every authenticated client could read every
--      topic) and that is a staging-environment fact to check first, not something to fix by
--      guessing at an ALTER statement sight-unseen. Check with:
--        select relrowsecurity, relforcerowsecurity from pg_class
--          where oid = 'realtime.messages'::regclass;
--      If it comes back false, that's a separate, deliberate decision to make (and a separate
--      migration/ALTER to write with the real state in hand), not something this file assumes.
--   3. Empirically confirm transactionality — deliberately roll back a transaction that updates
--      WioaCase.status and confirm no Broadcast message is delivered (Open Item 3 in the kickoff
--      doc; this migration does not and cannot prove this on its own).
-- None of the above can be verified from a sandbox with no live Postgres/Supabase connection —
-- treat this file as prepared-but-unverified, exactly as PHASE_0 migrations were previously
-- walked into face-first before that lesson was written down.
--
-- Scope: this migration only adds a new trigger + trigger function + one RLS policy on
-- Supabase's own `realtime.messages` table. It does not touch any existing table's RLS policy,
-- does not touch `app_runtime`'s existing grants beyond an explicit REVOKE on the new function,
-- and does not touch `withRlsContext`/`app_current_user_id`/`app_current_role`.

-- 1. Private-topic Broadcast authorization. Supabase's Realtime Authorization for Broadcast
-- checks a SELECT policy against `realtime.messages`, scoped by `realtime.topic()`, once per
-- channel subscribe (cached for the life of the connection — see Decision 5 in the kickoff doc).
-- Each authenticated user may only read their own personal topic (`user:<their own id>`); no
-- WIOA-specific logic lives here, so any future module reusing the same `user:<userId>` topic
-- convention needs no additional policy.
drop policy if exists "private user topic select" on "realtime"."messages";

create policy "private user topic select"
on "realtime"."messages"
for select
to authenticated
using (
  realtime.topic() = ('user:' || (select auth.uid()::text))
);

-- 2. Hardened trigger function — WIOA-specific (this is the one piece of this pilot that is not
-- generic infrastructure; a future module adds its own trigger function rather than extending
-- this one). Recipient computation deliberately mirrors "WioaCase"'s own read policy exactly
-- (prisma/migrations/20261122170153_fix_wioa_case_select_self_reference/migration.sql) — any
-- learner, coordinator/admin, or the currently assigned partner staff member who could read this
-- case row today is exactly who is notified; no one else, and no broadening if that policy is
-- ever widened without this function being revisited too.
--
-- Hardening, matching and extending the existing app_can_access_case/app_can_access_learner
-- pattern (20261117050000_fix_rls_helper_recursion):
--   - SECURITY DEFINER + explicit SET search_path = public, pg_temp (that migration only set
--     `public`; this one additionally pins `pg_temp` per the kickoff doc's stricter requirement).
--   - EXECUTE revoked from PUBLIC and from app_runtime — Postgres fires trigger functions as part
--     of the table's own DML without requiring the writing role to hold a direct EXECUTE grant, so
--     this blocks a compromised app_runtime connection from calling the function directly to
--     forge events while leaving the real trigger path untouched.
--   - Payload is ids + a timestamp only (no PII, no row data) — the client always refetches
--     through the existing withRlsContext-protected data layer.
--
-- Change-detection lives in the trigger's own WHEN clause (below), not inside this function body
-- — Postgres evaluates WHEN before invoking the function at all, so an update to an unrelated
-- column (e.g. eligibilityDeterminationNotes, closureReason) never runs this function's body —
-- no auth.users scan, no realtime.send() calls — for a row-update this pilot doesn't care about.
create or replace function public.notify_wioa_case_status_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  recipient_id text;
  payload jsonb;
begin
  payload := jsonb_build_object(
    'resourceType', 'WioaCase',
    'id', NEW.id,
    'changedAt', NEW."updatedAt"
  );

  for recipient_id in
    -- Any ADMIN or WIOA_COORDINATOR may read any case today (role-based, not per-case
    -- assignment) — matches wioa_case_select's first USING clause exactly.
    select id::text
    from auth.users
    where (raw_app_meta_data ->> 'role') in ('ADMIN', 'WIOA_COORDINATOR')

    union

    -- The case's own learner — matches wioa_case_select's "learnerId = app_current_user_id()".
    select NEW."learnerId"

    union

    -- The currently assigned partner staff member only — matches wioa_case_select's
    -- "assignedPartnerStaffId = app_current_user_id()". Read from NEW, not OLD, so a
    -- just-unassigned staff member is correctly excluded from this event's recipients (per
    -- Decision 5: the recipient list is computed fresh at emission time, not cached).
    select NEW."assignedPartnerStaffId"
    where NEW."assignedPartnerStaffId" is not null
  loop
    perform realtime.send(payload, 'resource_changed', 'user:' || recipient_id, true);
  end loop;

  return NEW;
end;
$$;

revoke all on function public.notify_wioa_case_status_change() from public;
revoke all on function public.notify_wioa_case_status_change() from app_runtime;

drop trigger if exists wioa_case_broadcast_status_change on "WioaCase";

-- Only status or assignment changes are notification-worthy for this pilot; every other column
-- update on WioaCase (e.g. notes, non-status fields) is intentionally not broadcast — enforced
-- here, in the WHEN clause, rather than as a leading `if` inside the function body, so Postgres
-- skips invoking the function entirely for an irrelevant update.
create trigger wioa_case_broadcast_status_change
  after update on "WioaCase"
  for each row
  when (
    NEW.status is distinct from OLD.status
    or NEW."assignedPartnerStaffId" is distinct from OLD."assignedPartnerStaffId"
  )
  execute function public.notify_wioa_case_status_change();
