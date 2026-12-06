'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRealtimeChannel, type RealtimeConnectionStatus } from './useRealtimeChannel';
import type { RealtimeResourceEvent } from './types';

/** Generic invalidator for aggregate pages that read more tables than any single resource-scoped
 * hook already covers (Admin Dashboard, Review Queue, Learner Detail) — same triggers, same
 * `user:<userId>` topic as every other hook in this module, just a caller-supplied resourceType
 * set against one query key, instead of a new bespoke hook per page. */
export function useResourceSetRealtime(
  userId: string | null,
  resourceTypes: readonly string[],
  queryKey: readonly unknown[],
): RealtimeConnectionStatus {
  const queryClient = useQueryClient();

  return useRealtimeChannel(userId, (event: RealtimeResourceEvent) => {
    if (resourceTypes.includes(event.resourceType)) {
      queryClient.invalidateQueries({ queryKey });
    }
  });
}
