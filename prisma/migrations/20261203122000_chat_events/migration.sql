BEGIN;

CREATE TYPE "AutomationTrigger" AS ENUM ('schedule', 'event');

ALTER TYPE "ChatMessageRole" RENAME TO "ChatEventRole";
ALTER TABLE "chat_message" RENAME TO "chat_event";
ALTER TABLE "chat_event" RENAME CONSTRAINT "chat_message_pkey" TO "chat_event_pkey";
ALTER TABLE "chat_event" RENAME CONSTRAINT "chat_message_chatId_fkey" TO "chat_event_chatId_fkey";
ALTER INDEX "chat_message_chatId_sequence_idx" RENAME TO "chat_event_chatId_sequence_idx";
ALTER SEQUENCE "chat_message_sequence_seq" RENAME TO "chat_event_sequence_seq";

ALTER TABLE "chat_event" ADD COLUMN "updatedAt" TIMESTAMP(3);
UPDATE "chat_event" SET "updatedAt" = "createdAt";
ALTER TABLE "chat_event" ALTER COLUMN "updatedAt" SET NOT NULL;

COMMIT;
