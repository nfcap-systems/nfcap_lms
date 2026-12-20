-- Lesson discussion (docs/plans/lesson-discussion-plan.md). No RLS: access is checked in the
-- server actions, same as LessonFile; nothing here is PII.
ALTER TYPE "NotificationType" ADD VALUE 'DISCUSSION_REPLY';

CREATE TABLE "DiscussionPost" (
    "id" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "parentId" TEXT,
    "title" TEXT,
    "body" TEXT NOT NULL,
    "hiddenAt" TIMESTAMP(3),
    "hiddenBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DiscussionPost_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DiscussionLike" (
    "postId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    CONSTRAINT "DiscussionLike_pkey" PRIMARY KEY ("postId","userId")
);

CREATE INDEX "DiscussionPost_lessonId_createdAt_idx" ON "DiscussionPost"("lessonId", "createdAt");
CREATE INDEX "DiscussionPost_parentId_idx" ON "DiscussionPost"("parentId");

ALTER TABLE "DiscussionPost" ADD CONSTRAINT "DiscussionPost_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DiscussionPost" ADD CONSTRAINT "DiscussionPost_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "DiscussionPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DiscussionLike" ADD CONSTRAINT "DiscussionLike_postId_fkey" FOREIGN KEY ("postId") REFERENCES "DiscussionPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
