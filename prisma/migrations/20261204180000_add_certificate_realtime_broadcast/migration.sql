-- Real-time Broadcast — Batch 6 (Learner surfaces: /learner/explore, /learner/portfolio,
-- /learner/certificates, /learner/profile) of the list/roster-page extension
-- (docs/plans/realtime-sync-architecture-kickoff.md, picked back up 2026-12-04).
--
-- `getCredentialsForLearner` (src/lib/data/credentials.ts) reads `Certificate`, which never had a
-- trigger — a certificate issued/retracted by an Admin reviewing evidence in one tab never reached
-- an already-open Portfolio/Certificates/Profile tab without a refresh. Same bug shape as every
-- prior gap in this track.
--
-- Certificate is written three ways (grepped every site in src/lib/actions/progress.ts and
-- credentials.ts): `tx.certificate.upsert` on approval (insert on first approval, update on a
-- second approval of the same enrollment), `tx.certificate.deleteMany` when an approved submission
-- is flipped back to rejected (retraction), and `prisma.certificate.update` to set/clear
-- `publicSlug` (share/unshare) — the last one is a same-tab, same-user action already reflected
-- optimistically by its own return value, so it doesn't need a broadcast. AFTER INSERT and AFTER
-- DELETE only; no trigger on UPDATE.
--
-- Certificate carries no learnerId directly — joins through `enrollmentId` -> Enrollment, same
-- shape as every case-scoped trigger in this module joining through `masterCaseId`. Recipient set
-- matches Enrollment/CourseUnlock's (20261204150000): the owning learner, plus every
-- ADMIN/WIOA_COORDINATOR role-wide (Admin's learner-detail page reads the same credentials, even
-- though wiring it into that page's live query is a separate batch's scope).
--
-- Hardening (SECURITY DEFINER, pinned search_path, EXECUTE revoked from PUBLIC and app_runtime)
-- and the `user:<userId>` topic convention are identical to every prior trigger in this module. No
-- new RLS policy on `realtime.messages` is needed — the existing "private user topic select"
-- policy already covers this shape.

create or replace function public.notify_certificate_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  recipient_id text;
  payload jsonb;
  row_record record;
begin
  row_record := case when TG_OP = 'DELETE' then OLD else NEW end;

  payload := jsonb_build_object(
    'resourceType', 'Certificate',
    'id', row_record.id,
    'changedAt', now()
  );

  for recipient_id in
    select e."learnerId"
    from "Enrollment" e
    where e.id = row_record."enrollmentId"

    union

    select id::text
    from auth.users
    where (raw_app_meta_data ->> 'role') in ('ADMIN', 'WIOA_COORDINATOR')
  loop
    perform realtime.send(payload, 'resource_changed', 'user:' || recipient_id, true);
  end loop;

  return row_record;
end;
$$;

revoke all on function public.notify_certificate_change() from public;
revoke all on function public.notify_certificate_change() from app_runtime;

drop trigger if exists certificate_broadcast_insert on "Certificate";
drop trigger if exists certificate_broadcast_delete on "Certificate";

create trigger certificate_broadcast_insert
  after insert on "Certificate"
  for each row
  execute function public.notify_certificate_change();

create trigger certificate_broadcast_delete
  after delete on "Certificate"
  for each row
  execute function public.notify_certificate_change();
