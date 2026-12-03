/** Shape of every Broadcast payload sent by any trigger-backed real-time module
 * (`docs/plans/realtime-sync-architecture-kickoff.md` — "Security hardening requirements"
 * section). Deliberately resource-agnostic and minimal: ids + a timestamp only, never row data —
 * the client always refetches through the existing authorized server-side path. New modules
 * reuse this exact shape rather than inventing their own. */
export interface RealtimeResourceEvent {
  resourceType: string;
  id: string;
  changedAt: string;
}

/** The one Broadcast event name every module's trigger function sends — a generic "something
 * about this resource changed" signal; `resourceType`/`id` in the payload tell the client what to
 * do with it. Keeps the channel/event layer reusable across future LMS modules, not WIOA-specific. */
export const REALTIME_RESOURCE_EVENT = 'resource_changed';
