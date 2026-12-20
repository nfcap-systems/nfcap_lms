-- Saved AI assistant chats (docs/plans/ai-chat-history-design.md). Owner-only: no ADMIN/staff
-- branch. All app access goes through withRlsContext (app_runtime role); the retention sweep uses
-- the postgres role, which bypasses RLS by design.

-- CreateEnum
CREATE TYPE "AiMessageRole" AS ENUM ('USER', 'ASSISTANT');

-- CreateTable
CREATE TABLE "AiConversation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "courseId" TEXT,
    "lessonId" TEXT,
    "title" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiMessage" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "role" "AiMessageRole" NOT NULL,
    "content" TEXT NOT NULL,
    "meta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AiConversation_userId_updatedAt_idx" ON "AiConversation"("userId", "updatedAt");

-- CreateIndex
CREATE INDEX "AiMessage_conversationId_createdAt_idx" ON "AiMessage"("conversationId", "createdAt");

-- AddForeignKey
ALTER TABLE "AiMessage" ADD CONSTRAINT "AiMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AiConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security. app_runtime already has table grants via default privileges
-- (20261105120000_add_rls_wioa_pii).
ALTER TABLE "AiConversation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AiConversation" FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_conversation_owner ON "AiConversation"
  USING ("userId" = app_current_user_id())
  WITH CHECK ("userId" = app_current_user_id());

-- One-way subquery into AiConversation (which never reads AiMessage back): no recursion risk.
ALTER TABLE "AiMessage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AiMessage" FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_message_owner ON "AiMessage"
  USING (EXISTS (
    SELECT 1 FROM "AiConversation" c
    WHERE c.id = "conversationId" AND c."userId" = app_current_user_id()
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "AiConversation" c
    WHERE c.id = "conversationId" AND c."userId" = app_current_user_id()
  ));
