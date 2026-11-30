-- Distinguishes the one orientation deadline (its own highlighted action card on the learner's
-- Home) from every other cohort deadline (grouped into "Upcoming Deadlines"). Defaults to GENERAL
-- so every existing CohortDeadline row keeps behaving exactly as it does today.

-- CreateEnum
CREATE TYPE "CohortDeadlineKind" AS ENUM ('ORIENTATION', 'GENERAL');

-- AlterTable
ALTER TABLE "CohortDeadline" ADD COLUMN "kind" "CohortDeadlineKind" NOT NULL DEFAULT 'GENERAL';
