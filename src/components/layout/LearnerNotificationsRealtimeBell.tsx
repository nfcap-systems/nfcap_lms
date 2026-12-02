'use client';

import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { LearnerNotificationsBell } from './LearnerNotificationsBell';
import { useNotificationRealtime } from '@/lib/realtime/useNotificationRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import { fetchNotificationsForCurrentUser } from '@/lib/actions/notifications';
import type { Notification } from '@/lib/data/notifications';

interface LearnerNotificationsRealtimeBellProps {
  userId: string;
  initialNotifications: Notification[];
  initialUnreadCount: number;
}

/**
 * Real-time rollout, final slice of the Event Ownership Matrix
 * (`docs/plans/realtime-sync-architecture-kickoff.md`) — the learner bell
 * (`ResolvedLearnerNotifications`, mounted once per layout, every page). Deliberately does not
 * modify `LearnerNotificationsBell` beyond the small optional `banner` slot added alongside this
 * wrapper; `notifications`/`unreadCount` now come from a TanStack Query cache seeded from the
 * server-rendered initial props, invalidated by a matching Broadcast event.
 */
export function LearnerNotificationsRealtimeBell(props: LearnerNotificationsRealtimeBellProps) {
  return (
    <QueryProvider>
      <LearnerNotificationsRealtimeBellInner {...props} />
    </QueryProvider>
  );
}

function LearnerNotificationsRealtimeBellInner({
  userId,
  initialNotifications,
  initialUnreadCount,
}: LearnerNotificationsRealtimeBellProps) {
  const queryClient = useQueryClient();

  const { data, isError, error } = useQuery({
    queryKey: ['notifications', userId],
    queryFn: fetchNotificationsForCurrentUser,
    initialData: { notifications: initialNotifications, unreadCount: initialUnreadCount },
  });

  // Same re-sync gap as every other real-time wrapper in this module: the bell's own
  // mark-read/mark-all-read handlers call `router.refresh()`, which re-renders this component's
  // server-rendered ancestor (`ResolvedLearnerNotifications`) with fresh initial props, but
  // `useQuery`'s `initialData` is only consulted when the cache is empty — so a plain
  // `router.refresh()` alone would never reach this already-mounted query's cache without this.
  useEffect(() => {
    queryClient.setQueryData(['notifications', userId], {
      notifications: initialNotifications,
      unreadCount: initialUnreadCount,
    });
  }, [queryClient, userId, initialNotifications, initialUnreadCount]);

  const connectionStatus = useNotificationRealtime(userId);

  return (
    <LearnerNotificationsBell
      notifications={data.notifications}
      unreadCount={data.unreadCount}
      banner={
        <RealtimeStatusBanner
          connectionStatus={connectionStatus}
          isError={isError}
          error={error}
          fallbackMessage="Could not refresh notifications."
        />
      }
    />
  );
}
