'use client';

import type { RealtimeConnectionStatus } from '@/lib/realtime/useRealtimeChannel';

/** Minimal, non-blocking status surface, shared across every real-time wrapper view
 * (`docs/plans/realtime-sync-architecture-kickoff.md`'s Phase 3 rollout) — a failed background
 * refetch or a degraded Realtime connection never silently hides behind the last successfully
 * loaded data. Extracted from the Coordinator pilot once a third call site needed it; deliberately
 * plain inline styling rather than pulling in this project's design tokens, matching the pilot's
 * own original choice. */
export function RealtimeStatusBanner({
  connectionStatus,
  isError,
  error,
  fallbackMessage = 'Could not refresh this page.',
}: {
  connectionStatus: RealtimeConnectionStatus;
  isError: boolean;
  error: unknown;
  fallbackMessage?: string;
}) {
  if (isError) {
    const message = error instanceof Error ? error.message : fallbackMessage;
    return (
      <div role="alert" style={{ fontSize: 13, color: '#b42318', marginBottom: 8 }}>
        {message} Showing the last successfully loaded data.
      </div>
    );
  }

  if (connectionStatus === 'connected') return null;

  const label =
    connectionStatus === 'connecting'
      ? 'Reconnecting live updates…'
      : 'Live updates unavailable — showing the last loaded data.';

  return (
    <div
      role="status"
      aria-live="polite"
      style={{ fontSize: 13, color: '#9a6700', marginBottom: 8 }}
    >
      {label}
    </div>
  );
}
