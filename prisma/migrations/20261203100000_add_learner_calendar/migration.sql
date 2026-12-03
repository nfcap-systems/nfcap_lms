-- Learner Calendar (docs/plans/learner-calendar-kickoff.md): CourseSession + PersonalCalendarEvent,
-- plus NotificationType.SESSION_UPCOMING. Generated via `prisma migrate diff` (no local/shadow DB
-- in this environment) — UNAPPLIED. Run `prisma migrate deploy` against staging before any code
-- that depends on these tables/columns reaches a live environment (CLAUDE.local.md #8).

-- CreateEnum
CREATE TYPE "SessionType" AS ENUM ('VIRTUAL_CLASS', 'IN_PERSON_CLASS');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'SESSION_UPCOMING';

-- CreateTable
CREATE TABLE "CourseSession" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "cohortId" TEXT,
    "type" "SessionType" NOT NULL DEFAULT 'VIRTUAL_CLASS',
    "title" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "timezone" TEXT NOT NULL,
    "meetingLink" TEXT,
    "location" TEXT,
    "recurrenceGroupId" TEXT,
    "createdBy" TEXT NOT NULL,
    "canceledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourseSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonalCalendarEvent" (
    "id" TEXT NOT NULL,
    "learnerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PersonalCalendarEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CourseSession_courseId_startsAt_idx" ON "CourseSession"("courseId", "startsAt");

-- CreateIndex
CREATE INDEX "CourseSession_cohortId_startsAt_idx" ON "CourseSession"("cohortId", "startsAt");

-- CreateIndex
CREATE INDEX "CourseSession_recurrenceGroupId_idx" ON "CourseSession"("recurrenceGroupId");

-- CreateIndex
CREATE INDEX "PersonalCalendarEvent_learnerId_startsAt_idx" ON "PersonalCalendarEvent"("learnerId", "startsAt");

-- AddForeignKey
ALTER TABLE "CourseSession" ADD CONSTRAINT "CourseSession_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseSession" ADD CONSTRAINT "CourseSession_cohortId_fkey" FOREIGN KEY ("cohortId") REFERENCES "Cohort"("id") ON DELETE SET NULL ON UPDATE CASCADE;

