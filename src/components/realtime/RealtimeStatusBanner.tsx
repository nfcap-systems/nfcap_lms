'use client';

import type { RealtimeConnectionStatus } from '@/lib/realtime/useRealtimeChannel';

/** Minimal, non-blocking status surface, shared across every real-time wrapper view
 * (`docs/plans/realtime-sync-architecture-kickoff.md`'s Phase 3 rollout). Connection status
 * (`connecting`/`disconnected`) is deliberately never shown to the user — it's expected,
 * self-recovering backend state, not something a non-technical user should see or act on. A failed
 * data *fetch* still surfaces, since that means the page may be showing wrong/stale data. */
export function RealtimeStatusBanner({
  isError,
  error,
  fallbackMessage = 'Could not refresh this page.',
}: {
  connectionStatus: RealtimeConnectionStatus;
  isError: boolean;
  error: unknown;
  fallbackMessage?: string;
}) {
  if (!isError) return null;

  const message = error instanceof Error ? error.message : fallbackMessage;
  return (
    <div role="alert" style={{ fontSize: 13, color: '#b42318', marginBottom: 8 }}>
      {message} Showing the last successfully loaded data.
    </div>
  );
}
