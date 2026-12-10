-- CreateEnum
CREATE TYPE "Weekday" AS ENUM ('MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY');

-- CreateEnum
CREATE TYPE "ScheduleBlockKind" AS ENUM ('LECTURE', 'HANDS_ON', 'REVIEW');

-- AlterTable
ALTER TABLE "Course" ADD COLUMN     "code" TEXT;

-- AlterTable
ALTER TABLE "Lesson" ADD COLUMN     "code" TEXT;

-- CreateTable
CREATE TABLE "LessonScheduleBlock" (
    "id" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "weekday" "Weekday" NOT NULL,
    "kind" "ScheduleBlockKind" NOT NULL,
    "minutes" INTEGER NOT NULL,
    "order" INTEGER NOT NULL,

    CONSTRAINT "LessonScheduleBlock_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LessonScheduleBlock_lessonId_idx" ON "LessonScheduleBlock"("lessonId");

-- AddForeignKey
ALTER TABLE "LessonScheduleBlock" ADD CONSTRAINT "LessonScheduleBlock_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;
