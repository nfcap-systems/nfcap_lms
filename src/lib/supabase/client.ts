import { createBrowserClient } from '@supabase/ssr';

/** Fetches the Realtime auth token from our own session (see
 * `src/app/api/realtime-token/route.ts`). Exported so `useRealtimeChannel.ts` can also call it
 * directly for its own retry/backoff bookkeeping — this is the one function both places need to
 * agree on. */
export async function fetchRealtimeToken(): Promise<string | null> {
  try {
    const res = await fetch('/api/realtime-token', { cache: 'no-store' });
    if (!res.ok) return null;
    const { accessToken } = (await res.json()) as { accessToken: string };
    return accessToken;
  } catch {
    return null;
  }
}

/**
 * This client is never signed in via its own `.auth` methods — the session cookie it would
 * otherwise read is deliberately `httpOnly` (Phase 2 hardening). Without the `accessToken` option
 * below, `@supabase/supabase-js`'s `SupabaseClient` constructor starts its own
 * `auth.onAuthStateChange` listener (`_listenForAuthEvents`), which fires `INITIAL_SESSION` with
 * no session (since it can't see the httpOnly cookie) and calls `this.realtime.setAuth(undefined)`
 * — silently resetting Realtime's auth back to the anon key sometime after our own
 * `useRealtimeChannel.ts` has already set it to the real user token and joined a private channel.
 * Found live: the channel joins successfully, then a stray `access_token` push carrying the anon
 * JWT (`"role":"anon"`) arrives moments later and the server closes the channel with "You do not
 * have permissions to read from this Channel topic" — the exact cause of the Coordinator/Learner
 * pages' live updates never arriving in this project's local dev testing.
 *
 * Passing `accessToken` makes `settings.accessToken` truthy, which skips `_listenForAuthEvents()`
 * entirely (see `node_modules/@supabase/supabase-js/src/SupabaseClient.ts`) and hands Realtime's
 * own token refresh to this callback instead — `@supabase/realtime-js`'s `RealtimeClient` already
 * calls it itself on connect and reconnect, so `useRealtimeChannel.ts` no longer needs to call
 * `supabase.realtime.setAuth()` manually at all. Accessing `.auth` on this client now throws by
 * design (same SDK file) — fine, since nothing here ever does.
 */
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { accessToken: fetchRealtimeToken },
  );
}
