'use client';

import { useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { REALTIME_RESOURCE_EVENT, type RealtimeResourceEvent } from './types';

// Re-authenticate this far ahead of the token's real expiry, so a client that's been open for a
// while never relies on an already-expired token surviving a reconnect.
const TOKEN_REFRESH_MARGIN_MS = 60_000;
const MIN_REFRESH_DELAY_MS = 10_000;

// Bounded exponential backoff for both token-fetch failures and channel-level reconnect
// failures — never retries forever, and never hammers the token endpoint on a persistent failure.
const RETRY_BASE_DELAY_MS = 2_000;
const RETRY_MAX_DELAY_MS = 60_000;
const RETRY_MAX_ATTEMPTS = 6;

export type RealtimeConnectionStatus = 'connecting' | 'connected' | 'disconnected';

interface RealtimeTokenResponse {
  accessToken: string;
  expiresAt: number | null;
}

async function fetchRealtimeToken(): Promise<RealtimeTokenResponse | null> {
  try {
    const res = await fetch('/api/realtime-token', { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as RealtimeTokenResponse;
  } catch {
    // Network error fetching the token — treated the same as "not authenticated yet"; the
    // bounded retry below covers recovery.
    return null;
  }
}

function retryDelayMs(attempt: number): number {
  return Math.min(RETRY_BASE_DELAY_MS * 2 ** attempt, RETRY_MAX_DELAY_MS);
}

/**
 * Subscribes the current user to their own private Broadcast topic (`user:<userId>`) and invokes
 * `onEvent` for every `resource_changed` message received on it — generic, reusable
 * infrastructure (`docs/plans/realtime-sync-architecture-kickoff.md` Decision 5), not specific to
 * any one LMS module. One subscription per logged-in user for the lifetime of the component that
 * mounts this hook; callers (e.g. `useWioaCaseRealtime`) filter `event.resourceType`/`event.id`
 * themselves and decide what to invalidate.
 *
 * Returns the current connection status so a caller can surface it to the user instead of
 * silently going stale.
 *
 * Token/connection handling (Open Items 2 and 4 in the kickoff doc, hardened per the
 * pre-deployment review):
 * - The access token is fetched from `/api/realtime-token` and held only in this hook's closure —
 *   never written to `localStorage`, `sessionStorage`, or any cookie.
 * - The channel is never subscribed to until `supabase.realtime.setAuth(...)` has resolved for a
 *   successfully-fetched token — a failed or still-pending auth attempt never reaches
 *   `channel.subscribe()`.
 * - Both a failed token fetch and a channel-level error/timeout/close trigger the same bounded
 *   exponential backoff (`RETRY_MAX_ATTEMPTS` attempts, capped delay) rather than retrying forever
 *   or retrying in a tight loop; after the cap is hit, status settles on `'disconnected'` rather
 *   than silently stalling.
 * - A token is also proactively refreshed ahead of its own expiry, independent of the retry path.
 */
export function useRealtimeChannel(
  userId: string | null,
  onEvent: (event: RealtimeResourceEvent) => void,
): RealtimeConnectionStatus {
  const onEventRef = useRef(onEvent);
  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  // Initial value doubles as the "userId changed" reset: every status transition after mount
  // happens from inside an async callback (token fetch, setAuth, the subscribe status callback,
  // or a retry timer) rather than synchronously in the effect body, since this codebase's lint
  // rules (React Compiler-compatible `react-hooks/*`) forbid a direct synchronous `setState` call
  // in an effect. Known minor consequence, not a correctness bug: if `userId` ever changed after
  // a previous `userId` had already settled on `'disconnected'` (not expected on this pilot's one
  // page, where `userId` is fixed for the view's lifetime), the displayed status would briefly
  // keep showing the old value until the new `userId`'s first async callback resolves.
  const [status, setStatus] = useState<RealtimeConnectionStatus>('connecting');

  useEffect(() => {
    // No user to connect as — nothing to set up; the hook's return value below derives
    // `'disconnected'` directly from `userId` rather than syncing it into state here.
    if (!userId) return;

    let cancelled = false;
    let retryAttempt = 0;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const supabase = createClient();
    let channel: ReturnType<typeof supabase.channel> | undefined;

    // Ahead-of-expiry token refresh on an already-healthy, still-joined channel — re-authenticates
    // the live connection in place via setAuth() alone, no rejoin needed. Only safe to call this
    // while the channel is actually connected; an error/close path below goes through connect()
    // instead, never this.
    async function refreshAuth(): Promise<void> {
      if (cancelled) return;
      const token = await fetchRealtimeToken();
      if (cancelled || !token) return;
      await supabase.realtime.setAuth(token.accessToken);
      if (cancelled) return;
      scheduleProactiveRefresh(token.expiresAt);
    }

    function scheduleProactiveRefresh(expiresAt: number | null) {
      if (refreshTimer) clearTimeout(refreshTimer);
      if (!expiresAt) return;
      const refreshInMs = Math.max(
        expiresAt * 1000 - Date.now() - TOKEN_REFRESH_MARGIN_MS,
        MIN_REFRESH_DELAY_MS,
      );
      refreshTimer = setTimeout(() => void refreshAuth(), refreshInMs);
    }

    function scheduleRetry() {
      if (retryTimer) clearTimeout(retryTimer);
      if (retryAttempt >= RETRY_MAX_ATTEMPTS) {
        setStatus('disconnected');
        return;
      }
      const delay = retryDelayMs(retryAttempt);
      retryAttempt += 1;
      setStatus('connecting');
      retryTimer = setTimeout(() => void connect(), delay);
    }

    // Creates a brand-new channel and subscribes it from scratch. Used for the initial connect
    // and for every retry after CHANNEL_ERROR/TIMED_OUT/CLOSED.
    //
    // Found live-testing this slice (demo2@test.demo missing a second, real coordinator-driven
    // document-accept event after correctly receiving a first one): reusing the same channel
    // object after an error is a silent no-op in @supabase/realtime-js, not a safe retry.
    // RealtimeChannel.subscribe() only performs the join handshake when
    // `channelAdapter.isClosed()` is true (dist/main/RealtimeChannel.js:140) — but a
    // CHANNEL_ERROR leaves the channel in the `errored` state, not `closed`
    // (phoenix/channelAdapter.js:74-75 ties isClosed() to CHANNEL_STATES.closed specifically), so
    // the previous version's "just call setAuth() again, subscribed stays true, never re-subscribe"
    // approach left the channel permanently stuck: no further SUBSCRIBED callback ever fired
    // (nothing left sets status back to 'connected'), yet scheduleRetry() kept firing on every
    // subsequent CHANNEL_ERROR, refetching a token each time for a channel that could never
    // actually rejoin — exactly the "stuck 'Reconnecting live updates…' banner, growing
    // /api/realtime-token fetch count, silently missing every event after the first disconnect"
    // symptom confirmed live. A fresh channel is the only reliable recovery.
    async function connect(): Promise<void> {
      if (cancelled) return;

      const token = await fetchRealtimeToken();
      if (cancelled) return;

      if (!token) {
        scheduleRetry();
        return;
      }

      await supabase.realtime.setAuth(token.accessToken);
      if (cancelled) return;

      if (channel) supabase.removeChannel(channel);
      channel = supabase.channel(`user:${userId}`, { config: { private: true } });

      channel
        .on('broadcast', { event: REALTIME_RESOURCE_EVENT }, (message) => {
          onEventRef.current(message.payload as RealtimeResourceEvent);
        })
        .subscribe((subscribeStatus) => {
          if (cancelled) return;
          if (subscribeStatus === 'SUBSCRIBED') {
            retryAttempt = 0;
            setStatus('connected');
            scheduleProactiveRefresh(token.expiresAt);
          } else if (
            subscribeStatus === 'CHANNEL_ERROR' ||
            subscribeStatus === 'TIMED_OUT' ||
            subscribeStatus === 'CLOSED'
          ) {
            scheduleRetry();
          }
        });
    }

    void connect();

    return () => {
      cancelled = true;
      if (refreshTimer) clearTimeout(refreshTimer);
      if (retryTimer) clearTimeout(retryTimer);
      if (channel) supabase.removeChannel(channel);
    };
  }, [userId]);

  return userId ? status : 'disconnected';
}
