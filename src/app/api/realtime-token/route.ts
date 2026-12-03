import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

/** Realtime channel-auth token endpoint for the Coordinator case-detail real-time pilot
 * (docs/plans/realtime-sync-architecture-kickoff.md, Open Item 2 — Option A). Returns the
 * caller's own existing Supabase session access token so the browser can call
 * `supabase.realtime.setAuth(...)` for a private Broadcast channel. Deliberately does not mint,
 * sign, or shorten any token — the httpOnly session cookie (`src/lib/supabase/session.ts`) stays
 * exactly as hardened in Phase 2; this only exposes, to the already-authenticated owner of that
 * cookie, the same access token value their own server-rendered requests already carry.
 *
 * Known limitation (recorded, not fixed here): the returned token's revocation window is the
 * token's own normal expiry, not something this endpoint controls — see the kickoff doc's Open
 * Item 2 for why a tighter option needs a separate product/ops decision. */

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, no-cache, must-revalidate' };

function unauthorized() {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE_HEADERS });
}

export async function GET() {
  const supabase = await createClient();

  // Matches this app's established authorization pattern (`getAuthUser()` in
  // `src/lib/supabase/server.ts`): `getUser()` revalidates against the Auth server rather than
  // only decoding the local cookie, so a deactivated/banned account (Phase 2's `ban_duration`
  // flow) can't keep minting fresh Realtime tokens off a session `getSession()` alone would still
  // consider locally valid.
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return unauthorized();
  }

  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();

  // Defensive consistency check — the access token handed out must belong to the just-revalidated
  // user, never to someone else's session.
  if (sessionError || !session || session.user.id !== user.id) {
    return unauthorized();
  }

  // Never log the token itself — only non-sensitive metadata, and only on the error paths above.
  return NextResponse.json(
    { accessToken: session.access_token, expiresAt: session.expires_at ?? null },
    { headers: NO_STORE_HEADERS },
  );
}
