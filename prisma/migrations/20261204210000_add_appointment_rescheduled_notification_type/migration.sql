-- Companion to 20261204200000_add_appointment_superseded_at: the learner gets an in-app
-- notification when their orientation is rescheduled. Neither CASE_STATUS_CHANGED (this isn't a
-- status transition) nor WIOA_FOLLOW_UP_NEEDED (that's a staleness flag raised while status stays
-- put, per its own comment) fits. Kept as its own migration, not combined with the column-add
-- migration above, so `ALTER TYPE ... ADD VALUE` never shares a transaction with other DDL.
ALTER TYPE "NotificationType" ADD VALUE 'APPOINTMENT_RESCHEDULED';
