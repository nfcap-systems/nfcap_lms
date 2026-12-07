-- Real-time Broadcast — Batch 3 of the list/roster-page extension
-- (docs/plans/realtime-sync-architecture-kickoff.md, picked back up 2026-12-04).
--
-- Closes the last gap Batches 1/2 left: `/learner` (Home) and `/learner/my-learning` read
-- `getLearnerProgressMap`/`getCourseUnlocksForLearner` (Enrollment/CourseUnlock), and
-- `/admin/learners` reads the same via `getProgressByLearner` — none of the three ever had a
-- trigger, so a course unlock granted by a Coordinator/Admin in one tab, or a self-enroll in
-- another, never reached an already-open Home/My Learning/Admin roster tab without a refresh.
-- Same bug shape as the funding-request gap this whole track started from.
--
-- Both tables are INSERT-only for broadcast purposes: `enroll()`/`grantCourseUnlock()`
-- (src/lib/actions/progress.ts) use `upsert` with an empty `update: {}`, so a repeat call is a
-- genuine no-op on an existing row (nothing to tell anyone about) and only the first call ever
-- inserts; `data-io.ts`'s bulk `createMany` and `wioa.ts`'s `courseUnlock.create` are plain
-- inserts too. AFTER INSERT with no WHEN clause, same reasoning as
-- 20261204120000_add_appointment_communication_realtime_broadcast's Appointment/WioaCommunication
-- triggers.
--
-- Recipient computation is simpler than every prior trigger in this module: both tables carry
-- `learnerId` directly (no case join needed) — recipient is just that learner, plus every
-- ADMIN/WIOA_COORDINATOR role-wide (Admin's roster/dashboard, same role set Batch 1/2 used for
-- roster-wide visibility). No PARTNER_STAFF branch: unlike Appointment/WioaCommunication, these
-- two tables carry no per-case assignment to resolve one from, and Partner roster's own progress
-- display isn't in this batch's scope.
--
-- Hardening (SECURITY DEFINER, pinned search_path, EXECUTE revoked from PUBLIC and app_runtime)
-- and the `user:<userId>` topic convention are identical to every prior trigger in this module. No
-- new RLS policy on `realtime.messages` is needed — the existing "private user topic select"
-- policy already covers this shape.

-- 1. Enrollment — fires on self-enroll (enroll()) or a bulk import (data-io.ts).
create or replace function public.notify_enrollment_insert()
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
    'resourceType', 'Enrollment',
    'id', NEW.id,
    'changedAt', NEW."enrolledAt"
  );

  for recipient_id in
    select NEW."learnerId"

    union

    select id::text
    from auth.users
    where (raw_app_meta_data ->> 'role') in ('ADMIN', 'WIOA_COORDINATOR')
  loop
    perform realtime.send(payload, 'resource_changed', 'user:' || recipient_id, true);
  end loop;

  return NEW;
end;
$$;

revoke all on function public.notify_enrollment_insert() from public;
revoke all on function public.notify_enrollment_insert() from app_runtime;

drop trigger if exists enrollment_broadcast_insert on "Enrollment";

create trigger enrollment_broadcast_insert
  after insert on "Enrollment"
  for each row
  execute function public.notify_enrollment_insert();

-- 2. CourseUnlock — fires on an Admin's manual grant (grantCourseUnlock) or a WIOA-funding-driven
-- grant (src/lib/actions/wioa.ts).
create or replace function public.notify_course_unlock_insert()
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
    'resourceType', 'CourseUnlock',
    'id', NEW.id,
    'changedAt', NEW."grantedAt"
  );

  for recipient_id in
    select NEW."learnerId"

    union

    select id::text
    from auth.users
    where (raw_app_meta_data ->> 'role') in ('ADMIN', 'WIOA_COORDINATOR')
  loop
    perform realtime.send(payload, 'resource_changed', 'user:' || recipient_id, true);
  end loop;

  return NEW;
end;
$$;

revoke all on function public.notify_course_unlock_insert() from public;
revoke all on function public.notify_course_unlock_insert() from app_runtime;

drop trigger if exists course_unlock_broadcast_insert on "CourseUnlock";

create trigger course_unlock_broadcast_insert
  after insert on "CourseUnlock"
  for each row
  execute function public.notify_course_unlock_insert();
