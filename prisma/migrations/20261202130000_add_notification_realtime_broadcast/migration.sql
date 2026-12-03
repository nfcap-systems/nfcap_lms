-- Real-time Broadcast — Phase 3 rollout, global Notifications slice (the last row on the Event
-- Ownership Matrix, docs/plans/realtime-sync-architecture-kickoff.md).
--
-- Simplest trigger in this module so far: `Notification` has exactly one correct recipient per
-- row (`NEW."userId"`) — it is already the per-recipient fan-out (`createNotification`/
-- `emitNotification` write one row per intended reader, see src/lib/actions/notifications.ts's own
-- comment: "one row per recipient already (not broadcast)"), so there is no RLS USING clause to
-- mirror and no `auth.users`/`WioaCase` join needed, unlike every other trigger in this module.
--
-- Fires on INSERT only (a new notification arriving is the only event this slice's two bells care
-- about — `markNotificationRead`/`markAllNotificationsRead` update `readAt` on existing rows, but
-- the read/unread state those two UI surfaces show already updates optimistically via their own
-- `router.refresh()` after the acting user's own action; a second broadcast call for your own
-- read-receipt would be a redundant round trip for a change the UI already reflects correctly).
--
-- Hardening (SECURITY DEFINER, search_path pinned, EXECUTE revoked from PUBLIC and app_runtime)
-- and the `user:<userId>` private-topic convention are identical to every other trigger in this
-- module — no new RLS policy on `realtime.messages` is needed; the pilot migration's
-- `"private user topic select"` policy already covers this topic shape.
create or replace function public.notify_notification_created()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  payload jsonb;
begin
  payload := jsonb_build_object(
    'resourceType', 'Notification',
    'id', NEW.id,
    'changedAt', NEW."createdAt"
  );

  perform realtime.send(payload, 'resource_changed', 'user:' || NEW."userId", true);

  return NEW;
end;
$$;

revoke all on function public.notify_notification_created() from public;
revoke all on function public.notify_notification_created() from app_runtime;

drop trigger if exists notification_broadcast_insert on "Notification";

create trigger notification_broadcast_insert
  after insert on "Notification"
  for each row
  execute function public.notify_notification_created();
