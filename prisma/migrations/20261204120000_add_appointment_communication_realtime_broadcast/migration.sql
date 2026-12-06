-- Real-time Broadcast — Batch 2 of the list/roster-page extension
-- (docs/plans/realtime-sync-architecture-kickoff.md, picked back up 2026-12-04).
--
-- The case-detail pages (`/coordinator/[caseId]`, `/partner/[caseId]`) already render
-- `WioaCaseDetail.appointments` and the Outreach log (`getWioaCommunications`), but neither
-- `Appointment` nor `WioaCommunication` ever had a trigger — the existing `useWioaCaseRealtime`
-- hook only matches `WioaCase`/`WioaCourseCase`/`WioaDocument`, so scheduling an appointment or
-- logging a note/outreach in one tab never reached another open tab on the same case, same bug
-- shape as the funding-request gap this track started from.
--
-- Both tables are INSERT-only in the app today (grepped every write site in
-- src/lib/actions/wioa.ts: `tx.appointment.create`/`tx.wioaCommunication.create`, no `.update`/
-- `.delete` anywhere) — so, unlike `WioaCourseCase`/`WioaDocument`, these triggers fire
-- `AFTER INSERT` only, with no `WHEN` column-change clause needed.
--
-- Recipient computation, hardening (SECURITY DEFINER, pinned search_path, EXECUTE revoked from
-- PUBLIC and app_runtime), and the `user:<userId>` topic convention are identical to every prior
-- trigger in this module — both resolve through the same master-case join
-- (`masterCaseId` -> `WioaCase`) as `WioaCourseCase`/`WioaDocument`'s own triggers
-- (20261202090000_add_wioa_funding_realtime_broadcast). No new RLS policy on `realtime.messages`
-- is needed — the existing `"private user topic select"` policy already covers this shape.

-- 1. Appointment — fires when staff schedules a new intake/eligibility appointment.
create or replace function public.notify_appointment_insert()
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
    'resourceType', 'Appointment',
    'id', NEW.id,
    'changedAt', NEW."createdAt"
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

revoke all on function public.notify_appointment_insert() from public;
revoke all on function public.notify_appointment_insert() from app_runtime;

drop trigger if exists appointment_broadcast_insert on "Appointment";

create trigger appointment_broadcast_insert
  after insert on "Appointment"
  for each row
  execute function public.notify_appointment_insert();

-- 2. WioaCommunication — fires on a new outreach-log row (email/call/note), e.g. a Partner Staff
-- follow-up note or a Coordinator-sent reminder.
create or replace function public.notify_wioa_communication_insert()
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
    'resourceType', 'WioaCommunication',
    'id', NEW.id,
    'changedAt', NEW."sentAt"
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

revoke all on function public.notify_wioa_communication_insert() from public;
revoke all on function public.notify_wioa_communication_insert() from app_runtime;

drop trigger if exists wioa_communication_broadcast_insert on "WioaCommunication";

create trigger wioa_communication_broadcast_insert
  after insert on "WioaCommunication"
  for each row
  execute function public.notify_wioa_communication_insert();
