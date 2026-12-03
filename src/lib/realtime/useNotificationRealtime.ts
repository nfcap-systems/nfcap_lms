'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRealtimeChannel, type RealtimeConnectionStatus } from './useRealtimeChannel';
import type { RealtimeResourceEvent } from './types';

/** Phase 3 rollout, final slice of the Event Ownership Matrix — global Notifications
 * (`docs/plans/realtime-sync-architecture-kickoff.md`). Matched by `resourceType` alone, no id
 * check — the trigger behind this (`20261202130000_add_notification_realtime_broadcast`) sends to
 * exactly one recipient per row, `NEW.userId`, so any `Notification` event arriving on *this*
 * user's own private topic is necessarily their own notification by construction. */
export function useNotificationRealtime(userId: string | null): RealtimeConnectionStatus {
  const queryClient = useQueryClient();

  return useRealtimeChannel(userId, (event: RealtimeResourceEvent) => {
    if (event.resourceType === 'Notification') {
      queryClient.invalidateQueries({ queryKey: ['notifications', userId] });
    }
  });
}
