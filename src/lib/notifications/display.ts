import type { NotificationType } from '@/generated/prisma/enums';
import type { IconName } from '@/components/icons';

/** Shared by both notification panels (NOTIF-1) — a plain lookup, not UI, so it doesn't collapse
 * the two panels back into one shared component the way `NotificationsMenu` was. */
export function notificationTypeIcon(type: NotificationType): IconName {
  switch (type) {
    case 'EVIDENCE_REVIEWED':
      return 'check';
    case 'CASE_STATUS_CHANGED':
      return 'clipboard';
    case 'MESSAGE_RECEIVED':
    case 'DISCUSSION_REPLY':
      return 'message-circle';
    case 'ANNOUNCEMENT_PUBLISHED':
      return 'alert-circle';
    case 'DEADLINE_UPCOMING':
      return 'clock';
    case 'COHORT_UPDATE':
      return 'users';
    case 'WIOA_FOLLOW_UP_NEEDED':
      return 'clipboard';
    case 'APPOINTMENT_RESCHEDULED':
      return 'clock';
    case 'SESSION_UPCOMING':
      return 'calendar';
    default:
      // shortcut: TS doesn't prove this switch exhaustive over NotificationType's indexed-access
      // type (pre-existing, not just a side effect of adding SESSION_UPCOMING) — upgrade to a
      // `satisfies Record<NotificationType, ...>` lookup if that ever gets fixed upstream.
      return 'bell';
  }
}
