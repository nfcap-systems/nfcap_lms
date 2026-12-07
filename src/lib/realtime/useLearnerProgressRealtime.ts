'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRealtimeChannel, type RealtimeConnectionStatus } from './useRealtimeChannel';
import type { RealtimeResourceEvent } from './types';

/** Realtime rollout, Batch 3 (`docs/plans/realtime-sync-architecture-kickoff.md`) — the last gap
 * Batches 1/2 left: a course unlock or self-enroll never reached an already-open `/learner`,
 * `/learner/my-learning`, or `/admin/learners` tab. Matches by `resourceType` alone, same accepted
 * tradeoff as every other list-level hook in this module (`useWioaCaseListRealtime`) — the
 * recipient list is already scoped at emission time (the row's own learner, plus every
 * ADMIN/WIOA_COORDINATOR role-wide), so an occasional extra refetch for an unrelated learner's
 * event is harmless. */
export function useLearnerProgressRealtime(
  userId: string | null,
  queryKey: readonly unknown[],
): RealtimeConnectionStatus {
  const queryClient = useQueryClient();

  return useRealtimeChannel(userId, (event: RealtimeResourceEvent) => {
    if (event.resourceType === 'Enrollment' || event.resourceType === 'CourseUnlock') {
      queryClient.invalidateQueries({ queryKey });
    }
  });
}
