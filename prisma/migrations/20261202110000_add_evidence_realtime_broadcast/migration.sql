-- Real-time Broadcast — Phase 3 rollout, Learner Course Evidence slice
-- (docs/plans/realtime-sync-architecture-kickoff.md, "Next up" after the Learner Funding slice).
--
-- Extends the already-verified mechanism (20261201100000_add_wioa_case_realtime_broadcast,
-- 20261202090000_add_wioa_funding_realtime_broadcast) to the two tables
-- `/learner/courses/[courseId]/evidence` reads live: `EvidenceSubmission` (overall submission
-- status, e.g. staff Approve/Reject) and `CriterionAssessment` (per-criterion Met/Not-Met
-- verdicts, set one at a time via setCriterionVerdict before the overall submission is
-- finalized — src/lib/actions/criterionReview.ts).
--
-- Recipient set is deliberately narrower than every WIOA trigger so far: ADMIN (role-wide) plus
-- the submission's own learner (via Enrollment) — no WIOA_COORDINATOR, no Partner Staff. This
-- mirrors EvidenceSubmission's own RLS policy exactly
-- (20261105120000_add_rls_wioa_pii/migration.sql's `evidence_submission_access`: "scoped to ADMIN
-- (review) and the owning learner (via Enrollment), not PARTNER_STAFF/COORDINATOR, matching
-- requireAdmin-gated review in src/lib/actions/progress.ts"). `CriterionAssessment` itself has no
-- RLS policy of its own today (a pre-existing gap, same category as Notification/Enrollment/
-- CourseUnlock noted in the kickoff doc's Decision 2 and Phase 4 — not fixed here, since Broadcast
-- never exposes raw rows via subscription regardless of whether the underlying table has RLS) —
-- this trigger's own recipient computation inlines the same conceptual rule its parent
-- EvidenceSubmission enforces, joining CriterionAssessment -> EvidenceSubmission -> Enrollment to
-- reach it, same inlining style every prior trigger in this module uses.
--
-- Payload shape, hardening (SECURITY DEFINER, search_path pinned, EXECUTE revoked from PUBLIC and
-- app_runtime, WHEN-clause change detection), and the `user:<userId>` private-topic convention are
-- all identical to the prior triggers — no new RLS policy on `realtime.messages` is needed; the
-- existing `"private user topic select"` policy already covers every topic of this shape.

-- 1. EvidenceSubmission — fires on a status change (staff Approve/Reject) or the overall
-- reviewer note changing. Not fired on INSERT: a new submission is the learner's own action on
-- their own already-open page, with no cross-session recipient who needs a push for it.
create or replace function public.notify_evidence_submission_status_change()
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
    'resourceType', 'EvidenceSubmission',
    'id', NEW.id,
    'changedAt', now()
  );

  for recipient_id in
    select id::text
    from auth.users
    where (raw_app_meta_data ->> 'role') = 'ADMIN'

    union

    select e."learnerId"
    from "Enrollment" e
    where e.id = NEW."enrollmentId"
  loop
    perform realtime.send(payload, 'resource_changed', 'user:' || recipient_id, true);
  end loop;

  return NEW;
end;
$$;

revoke all on function public.notify_evidence_submission_status_change() from public;
revoke all on function public.notify_evidence_submission_status_change() from app_runtime;

drop trigger if exists evidence_submission_broadcast_status_change on "EvidenceSubmission";

create trigger evidence_submission_broadcast_status_change
  after update on "EvidenceSubmission"
  for each row
  when (
    NEW.status is distinct from OLD.status
    or NEW."reviewerNote" is distinct from OLD."reviewerNote"
  )
  execute function public.notify_evidence_submission_status_change();

-- 2. CriterionAssessment — fires on insert (first verdict recorded for a criterion) or when the
-- verdict itself (met) or its reviewer note changes; a photo-annotation-only update
-- (annotationData, reviewer-only tooling never surfaced to the learner) deliberately does not
-- fire this trigger.
create or replace function public.notify_criterion_assessment_status_change()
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
    'resourceType', 'CriterionAssessment',
    'id', NEW.id,
    'changedAt', now()
  );

  for recipient_id in
    select id::text
    from auth.users
    where (raw_app_meta_data ->> 'role') = 'ADMIN'

    union

    select e."learnerId"
    from "EvidenceSubmission" es
    join "Enrollment" e on e.id = es."enrollmentId"
    where es.id = NEW."evidenceSubmissionId"
  loop
    perform realtime.send(payload, 'resource_changed', 'user:' || recipient_id, true);
  end loop;

  return NEW;
end;
$$;

revoke all on function public.notify_criterion_assessment_status_change() from public;
revoke all on function public.notify_criterion_assessment_status_change() from app_runtime;

-- Two separate triggers, not one combined "after insert or update" trigger: Postgres rejects a
-- WHEN clause that references OLD on a trigger whose event list includes INSERT, since OLD never
-- exists for that event — even though this same trigger also handles UPDATE, where OLD does
-- exist. The INSERT trigger has no WHEN (every first verdict is real); the UPDATE trigger's WHEN
-- does the met/reviewerNote change-detection.
drop trigger if exists criterion_assessment_broadcast_insert on "CriterionAssessment";
drop trigger if exists criterion_assessment_broadcast_update on "CriterionAssessment";

create trigger criterion_assessment_broadcast_insert
  after insert on "CriterionAssessment"
  for each row
  execute function public.notify_criterion_assessment_status_change();

create trigger criterion_assessment_broadcast_update
  after update on "CriterionAssessment"
  for each row
  when (
    NEW.met is distinct from OLD.met
    or NEW."reviewerNote" is distinct from OLD."reviewerNote"
  )
  execute function public.notify_criterion_assessment_status_change();
