-- Learner acknowledgment of CohortDeadline — reuses the shared ReadReceipt pattern already used
-- for Announcement/MessageThread read state instead of a new table (every existing reader
-- filters by subjectType, confirmed before adding this value — see src/lib/data/announcements.ts
-- and src/lib/data/messaging.ts).
-- AlterEnum
ALTER TYPE "ReadReceiptSubjectType" ADD VALUE 'COHORT_DEADLINE';
