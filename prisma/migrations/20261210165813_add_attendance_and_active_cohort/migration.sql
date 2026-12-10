-- AlterTable
ALTER TABLE "Cohort" ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "LessonTimeSpent" ADD COLUMN     "handsOnMarkedAt" TIMESTAMP(3),
ADD COLUMN     "handsOnMarkedByAdminId" TEXT;
