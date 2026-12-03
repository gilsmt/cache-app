BEGIN;

LOCK TABLE "library_item", "collection", "_CollectionToArtifact" IN SHARE ROW EXCLUSIVE MODE;

ALTER TABLE "_CollectionToArtifact" ADD COLUMN "userId" TEXT;

UPDATE "_CollectionToArtifact" AS membership
SET "userId" = artifact."userId"
FROM "library_item" AS artifact, "collection" AS collection
WHERE artifact."id" = membership."A"
    AND collection."id" = membership."B"
    AND artifact."userId" = collection."userId";

DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM "_CollectionToArtifact" WHERE "userId" IS NULL) THEN
        RAISE EXCEPTION 'Resolve memberships with different artifact and collection owners before migrating.';
    END IF;
END $$;

CREATE UNIQUE INDEX "library_item_userId_id_key" ON "library_item"("userId", "id");
CREATE UNIQUE INDEX "collection_userId_id_key" ON "collection"("userId", "id");

ALTER TABLE "_CollectionToArtifact"
    ALTER COLUMN "userId" SET NOT NULL,
    DROP CONSTRAINT "_CollectionToArtifact_A_fkey",
    DROP CONSTRAINT "_CollectionToArtifact_B_fkey",
    ADD CONSTRAINT "_CollectionToArtifact_A_fkey" FOREIGN KEY ("userId", "A")
        REFERENCES "library_item"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "_CollectionToArtifact_B_fkey" FOREIGN KEY ("userId", "B")
        REFERENCES "collection"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
