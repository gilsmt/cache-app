BEGIN;

-- A globally unique parent id still needs a unique owner/id pair for a
-- composite foreign key. Validate existing rows in the same transaction.
CREATE UNIQUE INDEX "automation_userId_id_key" ON "automation" ("userId", "id");
CREATE UNIQUE INDEX "automation_run_userId_id_key" ON "automation_run" ("userId", "id");

ALTER TABLE "comment"
    DROP CONSTRAINT "comment_artifactId_fkey",
    ADD CONSTRAINT "comment_userId_artifactId_fkey" FOREIGN KEY ("userId", "artifactId")
        REFERENCES "library_item" ("userId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "automation"
    DROP CONSTRAINT "automation_collectionId_fkey",
    ADD CONSTRAINT "automation_userId_collectionId_fkey" FOREIGN KEY ("userId", "collectionId")
        REFERENCES "collection" ("userId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "automation_run"
    DROP CONSTRAINT "automation_run_automationId_fkey",
    ADD CONSTRAINT "automation_run_userId_automationId_fkey" FOREIGN KEY ("userId", "automationId")
        REFERENCES "automation" ("userId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Each run has exactly one owner, so the pair still permits at most one chat per run.
CREATE UNIQUE INDEX "chat_userId_automationRunId_key" ON "chat" ("userId", "automationRunId");
ALTER TABLE "chat"
    DROP CONSTRAINT "chat_automationRunId_fkey",
    ADD CONSTRAINT "chat_userId_automationRunId_fkey" FOREIGN KEY ("userId", "automationRunId")
        REFERENCES "automation_run" ("userId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
DROP INDEX "chat_automationRunId_key";

-- A composite SET NULL would also clear the required userId. Detach just
-- the optional link before the FK check, including on PostgreSQL 12–14.
CREATE FUNCTION detach_collection_automations() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE "automation" SET "collectionId" = NULL
    WHERE "userId" = OLD."userId" AND "collectionId" = OLD."id";
    RETURN OLD;
END;
$$;

CREATE TRIGGER detach_collection_automations BEFORE DELETE ON "collection"
    FOR EACH ROW EXECUTE FUNCTION detach_collection_automations();

CREATE FUNCTION detach_run_chat() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE "chat" SET "automationRunId" = NULL
    WHERE "userId" = OLD."userId" AND "automationRunId" = OLD."id";
    RETURN OLD;
END;
$$;

CREATE TRIGGER detach_run_chat BEFORE DELETE ON "automation_run"
    FOR EACH ROW EXECUTE FUNCTION detach_run_chat();

COMMIT;
