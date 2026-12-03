'use client';

import { useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { REALTIME_RESOURCE_EVENT, type RealtimeResourceEvent } from './types';

// Bounded exponential backoff for channel-level reconnect failures — never retries forever, and
// never hammers the server on a persistent failure.
const RETRY_BASE_DELAY_MS = 2_000;
const RETRY_MAX_DELAY_MS = 60_000;
const RETRY_MAX_ATTEMPTS = 6;

export type RealtimeConnectionStatus = 'connecting' | 'connected' | 'disconnected';

function retryDelayMs(attempt: number): number {
  return Math.min(RETRY_BASE_DELAY_MS * 2 ** attempt, RETRY_MAX_DELAY_MS);
}

type EventListener = (event: RealtimeResourceEvent) => void;
type StatusListener = (status: RealtimeConnectionStatus) => void;

interface SharedConnection {
  status: RealtimeConnectionStatus;
  eventListeners: Set<EventListener>;
  statusListeners: Set<StatusListener>;
  refCount: number;
  cancelled: boolean;
  retryAttempt: number;
  retryTimer: ReturnType<typeof setTimeout> | undefined;
  generation: number;
  channel: ReturnType<ReturnType<typeof createClient>['channel']> | undefined;
}

// Keyed by userId — every consumer on the same page that wants this user's private topic shares
// the one real channel subscription for it, rather than each opening its own. Private Broadcast
// topics are one-per-user by design (`docs/plans/realtime-sync-architecture-kickoff.md` Decision
// 5: every resource type this app syncs rides the same `user:<userId>` topic), and
// `@supabase/realtime-js` only allows one joined channel per topic per socket — a second
// independent join to the same topic on the same socket (e.g. the notifications bell mounted in
// the layout, alongside a page-specific view like `/learner/funding`, both calling this hook for
// the same userId) makes the server supersede/close whichever joined first. That close looked
// like a real failure to the hook that owned it, so its own retry re-joined and knocked the
// *other* one off instead — found live: `/api/realtime-token` hit in a tight sub-2-second loop
// forever, neither consumer ever settling on `'connected'`, with no actual server-side error at
// any point (confirmed via WebSocket-level instrumentation — every join got a clean `phx_reply
// ok`; the very next cycle's `phx_close` was simply the other consumer's own deliberate
// `removeChannel`). One shared connection per userId removes the conflict at its source.
const connections = new Map<string, SharedConnection>();

function getOrCreateConnection(userId: string): SharedConnection {
  const existing = connections.get(userId);
  if (existing) return existing;

  const supabase = createClient();
  const conn: SharedConnection = {
    status: 'connecting',
    eventListeners: new Set(),
    statusListeners: new Set(),
    refCount: 0,
    cancelled: false,
    retryAttempt: 0,
    retryTimer: undefined,
    generation: 0,
    channel: undefined,
  };

  function setStatus(status: RealtimeConnectionStatus) {
    conn.status = status;
    conn.statusListeners.forEach((listener) => listener(status));
  }

  function scheduleRetry() {
    if (conn.retryTimer) clearTimeout(conn.retryTimer);
    if (conn.retryAttempt >= RETRY_MAX_ATTEMPTS) {
      setStatus('disconnected');
      return;
    }
    const delay = retryDelayMs(conn.retryAttempt);
    conn.retryAttempt += 1;
    setStatus('connecting');
    conn.retryTimer = setTimeout(() => void connect(), delay);
  }

  // Creates a brand-new channel and subscribes it from scratch. Used for the initial connect and
  // for every retry after CHANNEL_ERROR/TIMED_OUT/CLOSED.
  //
  // Found live-testing this slice (demo2@test.demo missing a second, real coordinator-driven
  // document-accept event after correctly receiving a first one): reusing the same channel object
  // after an error is a silent no-op in @supabase/realtime-js, not a safe retry.
  // RealtimeChannel.subscribe() only performs the join handshake when
  // `channelAdapter.isClosed()` is true (dist/main/RealtimeChannel.js:140) — but a CHANNEL_ERROR
  // leaves the channel in the `errored` state, not `closed` (phoenix/channelAdapter.js:74-75 ties
  // isClosed() to CHANNEL_STATES.closed specifically), so calling setAuth() again on the same
  // channel without resubscribing left the channel permanently stuck. A fresh channel is the only
  // reliable recovery — which is why `generation` below matters: removing the old channel to
  // create the new one makes the *old* channel's own still-wired-up subscribe callback fire with
  // `CLOSED` (that's what a graceful leave looks like from inside the channel being left), and
  // without the generation check that would be indistinguishable from a real failure.
  function connect(): void {
    if (conn.cancelled) return;

    conn.generation += 1;
    const connectGeneration = conn.generation;

    if (conn.channel) supabase.removeChannel(conn.channel);
    conn.channel = supabase.channel(`user:${userId}`, { config: { private: true } });

    conn.channel
      .on('broadcast', { event: REALTIME_RESOURCE_EVENT }, (message) => {
        const payload = message.payload as RealtimeResourceEvent;
        conn.eventListeners.forEach((listener) => listener(payload));
      })
      .subscribe((subscribeStatus) => {
        if (conn.cancelled || connectGeneration !== conn.generation) return;
        if (subscribeStatus === 'SUBSCRIBED') {
          conn.retryAttempt = 0;
          setStatus('connected');
        } else if (
          subscribeStatus === 'CHANNEL_ERROR' ||
          subscribeStatus === 'TIMED_OUT' ||
          subscribeStatus === 'CLOSED'
        ) {
          scheduleRetry();
        }
      });
  }

  connections.set(userId, conn);
  connect();
  return conn;
}

function releaseConnection(userId: string): void {
  const conn = connections.get(userId);
  if (!conn) return;
  conn.refCount -= 1;
  if (conn.refCount > 0) return;

  conn.cancelled = true;
  if (conn.retryTimer) clearTimeout(conn.retryTimer);
  if (conn.channel) createClient().removeChannel(conn.channel);
  connections.delete(userId);
}

/**
 * Subscribes the current user to their own private Broadcast topic (`user:<userId>`) and invokes
 * `onEvent` for every `resource_changed` message received on it — generic, reusable
 * infrastructure (`docs/plans/realtime-sync-architecture-kickoff.md` Decision 5), not specific to
 * any one LMS module. Every caller for the same `userId` (e.g. a page's own view plus the
 * notifications bell mounted alongside it in the layout) shares one real connection — see the
 * `connections` map above for why that's required, not just an optimization. Callers (e.g.
 * `useWioaCaseRealtime`) filter `event.resourceType`/`event.id` themselves and decide what to
 * invalidate.
 *
 * Returns the current connection status so a caller can surface it to the user instead of
 * silently going stale.
 *
 * Token/connection handling (Open Items 2 and 4 in the kickoff doc, hardened per the
 * pre-deployment review):
 * - The access token comes from `/api/realtime-token` via the `accessToken` callback configured
 *   on the client in `src/lib/supabase/client.ts` — `@supabase/realtime-js`'s `RealtimeClient`
 *   calls that callback itself on every connect/reconnect, so this hook never calls
 *   `supabase.realtime.setAuth()` directly. (It used to — see that file's own comment for why that
 *   was actively wrong: without the `accessToken` option, the SDK's own `onAuthStateChange`
 *   listener fires `INITIAL_SESSION` with no session, since it can't read our httpOnly cookie, and
 *   resets Realtime's auth to the anon key moments after this hook had already set it correctly.)
 * - A channel-level error/timeout/close triggers bounded exponential backoff (`RETRY_MAX_ATTEMPTS`
 *   attempts, capped delay) rather than retrying forever or retrying in a tight loop; after the cap
 *   is hit, status settles on `'disconnected'` rather than silently stalling.
 */
export function useRealtimeChannel(
  userId: string | null,
  onEvent: (event: RealtimeResourceEvent) => void,
): RealtimeConnectionStatus {
  const onEventRef = useRef(onEvent);
  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  const [status, setStatus] = useState<RealtimeConnectionStatus>('connecting');

  useEffect(() => {
    if (!userId) return;

    const stableListener: EventListener = (event) => onEventRef.current(event);
    const conn = getOrCreateConnection(userId);
    conn.refCount += 1;
    conn.eventListeners.add(stableListener);
    conn.statusListeners.add(setStatus);
    setStatus(conn.status);

    return () => {
      conn.eventListeners.delete(stableListener);
      conn.statusListeners.delete(setStatus);
      releaseConnection(userId);
    };
  }, [userId]);

  return userId ? status : 'disconnected';
}
