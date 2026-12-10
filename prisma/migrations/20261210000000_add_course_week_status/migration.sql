-- CreateTable
CREATE TABLE "CourseWeekStatus" (
    "id" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "weekNumber" INTEGER NOT NULL,
    "classroomMet" BOOLEAN NOT NULL,
    "handsOnMet" BOOLEAN NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseWeekStatus_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CourseWeekStatus_enrollmentId_idx" ON "CourseWeekStatus"("enrollmentId");

-- CreateIndex
CREATE UNIQUE INDEX "CourseWeekStatus_enrollmentId_weekNumber_key" ON "CourseWeekStatus"("enrollmentId", "weekNumber");

-- AddForeignKey
ALTER TABLE "CourseWeekStatus" ADD CONSTRAINT "CourseWeekStatus_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "Enrollment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

