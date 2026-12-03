'use client';

import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { StaffNotificationsBell } from './StaffNotificationsBell';
import { useNotificationRealtime } from '@/lib/realtime/useNotificationRealtime';
import { RealtimeStatusBanner } from '@/components/realtime/RealtimeStatusBanner';
import { fetchNotificationsForCurrentUser } from '@/lib/actions/notifications';
import type { Notification } from '@/lib/data/notifications';

interface StaffNotificationsRealtimeBellProps {
  userId: string;
  initialNotifications: Notification[];
  initialUnreadCount: number;
}

/**
 * Real-time rollout, final slice of the Event Ownership Matrix
 * (`docs/plans/realtime-sync-architecture-kickoff.md`) — the staff bell
 * (`ResolvedStaffHeaderMenus`, mounted once per staff layout — /admin, /coordinator, /partner).
 * Same shape as `LearnerNotificationsRealtimeBell`; deliberately does not modify
 * `StaffNotificationsBell` beyond the small optional `banner` slot added alongside this wrapper.
 */
export function StaffNotificationsRealtimeBell(props: StaffNotificationsRealtimeBellProps) {
  return (
    <QueryProvider>
      <StaffNotificationsRealtimeBellInner {...props} />
    </QueryProvider>
  );
}

function StaffNotificationsRealtimeBellInner({
  userId,
  initialNotifications,
  initialUnreadCount,
}: StaffNotificationsRealtimeBellProps) {
  const queryClient = useQueryClient();

  const { data, isError, error } = useQuery({
    queryKey: ['notifications', userId],
    queryFn: fetchNotificationsForCurrentUser,
    initialData: { notifications: initialNotifications, unreadCount: initialUnreadCount },
  });

  // Same re-sync gap as every other real-time wrapper in this module — see
  // LearnerNotificationsRealtimeBell's identical comment.
  useEffect(() => {
    queryClient.setQueryData(['notifications', userId], {
      notifications: initialNotifications,
      unreadCount: initialUnreadCount,
    });
  }, [queryClient, userId, initialNotifications, initialUnreadCount]);

  const connectionStatus = useNotificationRealtime(userId);

  return (
    <StaffNotificationsBell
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
