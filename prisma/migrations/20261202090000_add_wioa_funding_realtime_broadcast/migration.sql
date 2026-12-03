-- Real-time Broadcast — Phase 3 rollout, Learner Funding slice
-- (docs/plans/realtime-sync-architecture-kickoff.md, "Next up" after the Partner slice).
--
-- Extends the already-verified pilot mechanism (20261201100000_add_wioa_case_realtime_broadcast,
-- applied and live-verified 2026-12-01) to two more tables the Learner Funding page
-- (`/learner/funding`) reads live: `WioaCourseCase` (per-course funding status) and
-- `WioaDocument` (eligibility document status, e.g. staff Accept/Reject). `WioaCase` itself
-- already broadcasts and already includes the learner as a recipient — no change needed there.
--
-- Recipient computation deliberately mirrors each table's own RLS USING clause exactly, same as
-- the pilot: `wioa_course_case_access`/`wioa_document_access` both resolve through
-- `app_can_access_master_case(masterCaseId)` (any ADMIN/WIOA_COORDINATOR, the master case's own
-- learner, or its currently assigned Partner Staff member) — see
-- 20261125120000_split_wioa_eligibility_and_funding/migration.sql for that function's definition,
-- unchanged here. Both new trigger functions inline that same recipient set (rather than calling
-- `app_can_access_master_case`, which answers "can the *current* session access this case" using
-- `app_current_user_id()`/`app_current_role()` — not useful here, where we need every eligible
-- recipient, not just the caller) — same inlining style the pilot's own trigger function uses,
-- not a new shared helper, so each trigger function stays self-contained and independently
-- auditable per the existing module's convention.
--
-- Payload shape, hardening (SECURITY DEFINER, search_path pinned, EXECUTE revoked from PUBLIC and
-- app_runtime, WHEN-clause change detection), and the `user:<userId>` private-topic convention
-- are all identical to the pilot — no new RLS policy on `realtime.messages` is needed; the
-- existing `"private user topic select"` policy from the pilot migration already covers every
-- topic of this shape, this module's or any other's.

-- 1. WioaCourseCase — fires on a funding-status change (staff advancing the pipeline, e.g.
-- ETPL_TRAINING_REQUESTED -> TUITION_APPROVED). `assignedPartnerStaffId` lives on the master case,
-- not here (docs/plans/wioa-spec-alignment-kickoff.md #1's split), so there is no second
-- change-detection column the way WioaCase's own trigger watches `assignedPartnerStaffId` too.
create or replace function public.notify_wioa_course_case_status_change()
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
    'resourceType', 'WioaCourseCase',
    'id', NEW.id,
    'changedAt', NEW."updatedAt"
  );

  for recipient_id in
    select id::text
    from auth.users
    where (raw_app_meta_data ->> 'role') in ('ADMIN', 'WIOA_COORDINATOR')

    union

    select wc."learnerId"
    from "WioaCase" wc
    where wc.id = NEW."masterCaseId"

    union

    select wc."assignedPartnerStaffId"
    from "WioaCase" wc
    where wc.id = NEW."masterCaseId" and wc."assignedPartnerStaffId" is not null
  loop
    perform realtime.send(payload, 'resource_changed', 'user:' || recipient_id, true);
  end loop;

  return NEW;
end;
$$;

revoke all on function public.notify_wioa_course_case_status_change() from public;
revoke all on function public.notify_wioa_course_case_status_change() from app_runtime;

drop trigger if exists wioa_course_case_broadcast_status_change on "WioaCourseCase";

create trigger wioa_course_case_broadcast_status_change
  after update on "WioaCourseCase"
  for each row
  when (NEW.status is distinct from OLD.status)
  execute function public.notify_wioa_course_case_status_change();

-- 2. WioaDocument — fires on a document-status change (most commonly a staff Accept/Reject
-- review, but also the learner's own upload MISSING -> UPLOADED; harmless to also notify the
-- learner's own topic for their own action, same as the pilot never special-cased "the actor is
-- also a recipient"). `WioaDocument` has no `updatedAt` column (schema comment: "Never deleted on
-- re-upload... status moves back to UNDER_REVIEW"), so the payload uses `now()` instead of a row
-- timestamp — the client never reads this value for anything but ordering/dedup, same as every
-- other module's payload (ids + a timestamp only, no PII, no row data).
create or replace function public.notify_wioa_document_status_change()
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
    'resourceType', 'WioaDocument',
    'id', NEW.id,
    'changedAt', now()
  );

  for recipient_id in
    select id::text
    from auth.users
    where (raw_app_meta_data ->> 'role') in ('ADMIN', 'WIOA_COORDINATOR')

    union

    select wc."learnerId"
    from "WioaCase" wc
    where wc.id = NEW."masterCaseId"

    union

    select wc."assignedPartnerStaffId"
    from "WioaCase" wc
    where wc.id = NEW."masterCaseId" and wc."assignedPartnerStaffId" is not null
  loop
    perform realtime.send(payload, 'resource_changed', 'user:' || recipient_id, true);
  end loop;

  return NEW;
end;
$$;

revoke all on function public.notify_wioa_document_status_change() from public;
revoke all on function public.notify_wioa_document_status_change() from app_runtime;

drop trigger if exists wioa_document_broadcast_status_change on "WioaDocument";

create trigger wioa_document_broadcast_status_change
  after update on "WioaDocument"
  for each row
  when (NEW.status is distinct from OLD.status)
  execute function public.notify_wioa_document_status_change();
