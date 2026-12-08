-- CreateTable
CREATE TABLE "LessonTimeSpent" (
    "id" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "seconds" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LessonTimeSpent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LessonTimeSpent_enrollmentId_idx" ON "LessonTimeSpent"("enrollmentId");

-- CreateIndex
CREATE UNIQUE INDEX "LessonTimeSpent_enrollmentId_lessonId_key" ON "LessonTimeSpent"("enrollmentId", "lessonId");

-- AddForeignKey
ALTER TABLE "LessonTimeSpent" ADD CONSTRAINT "LessonTimeSpent_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "Enrollment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LessonTimeSpent" ADD CONSTRAINT "LessonTimeSpent_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;
