-- AlterTable
ALTER TABLE "Lesson" ADD COLUMN     "handsOnMinutes" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "LessonTimeSpent" ADD COLUMN     "handsOnSeconds" INTEGER NOT NULL DEFAULT 0;
