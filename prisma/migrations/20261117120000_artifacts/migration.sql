BEGIN;

LOCK TABLE "library_item", "comment", "_CollectionToLibraryItem", "collection" IN SHARE ROW EXCLUSIVE MODE;

-- Structural folders must not silently discard authored content during migration.
DO $$ BEGIN
    IF EXISTS (
        SELECT 1 FROM "library_item" item
        LEFT JOIN "comment" ON "comment"."libraryItemId" = item."id"
        WHERE item."kind" = 'folder'
          AND ("comment"."id" IS NOT NULL OR item."favoritedAt" IS NOT NULL)
    ) THEN
        RAISE EXCEPTION 'A structural folder has authored content. Resolve its comment or favorite before migrating.';
    END IF;
END $$;

DELETE FROM "library_item" WHERE "kind" = 'folder';

-- Match the writer's URL serialization for bare ASCII HTTP(S) origins.
WITH normalized_origins AS (
    SELECT item."id",
           lower(parts[1] COLLATE "C") || '://' || lower(parts[2] COLLATE "C") || '/' AS url
    FROM "library_item" AS item
    CROSS JOIN LATERAL regexp_match(
        item."url" COLLATE "C", '^(https?)://((?:[a-z0-9-]+\.)*[a-z][a-z0-9-]*\.?)(?::(80|443))?/?$', 'i'
    ) AS parts
    WHERE item."kind" = 'bookmark'
      AND parts[2] COLLATE "C" !~* '(^|\.)xn--'
      AND (parts[3] IS NULL OR (parts[3] = '80') = (lower(parts[1] COLLATE "C") = 'http'))
)
UPDATE "library_item" AS item
SET "url" = normalized_origins.url
FROM normalized_origins
WHERE item."id" = normalized_origins."id" AND item."url" <> normalized_origins.url;

UPDATE "library_item"
SET "sourceMetadata" = "sourceMetadata" - 'device'
WHERE "source" = 'chrome_bookmarks'
  AND jsonb_typeof("sourceMetadata") = 'object'
  AND "sourceMetadata" ? 'device';

UPDATE "library_item" AS item
SET "sourceMetadata" = (CASE WHEN jsonb_typeof(item."sourceMetadata") = 'object'
    THEN item."sourceMetadata" ELSE '{}'::jsonb END - 'chromeImported') || '{"integrationImported":true}'::jsonb
WHERE item."sourceMetadata" @> '{"chromeImported":true}'::jsonb
   OR (
       item."kind" = 'bookmark' AND (
           item."source" IN ('instagram', 'tiktok', 'youtube_watch_later')
           OR (item."source" = 'chrome_bookmarks' AND (
               NOT starts_with(item."externalId", 'cache_pasted_url:')
               OR EXISTS (
                   SELECT 1 FROM unnest(item."sourceAliasIds") AS alias(id)
                   WHERE NOT starts_with(alias.id, 'cache_pasted_url:')
               )
           ))
       )
   );

DROP INDEX "comment_libraryItemId_key";

CREATE TEMP TABLE artifact_merge ON COMMIT DROP AS
WITH published_items AS (
    SELECT DISTINCT membership."B" AS artifact_id
    FROM "_CollectionToLibraryItem" AS membership
    JOIN "collection" AS collection ON collection."id" = membership."A"
    WHERE collection."shareId" IS NOT NULL AND collection."sharedAt" IS NOT NULL
)
SELECT "id" AS duplicate_id, keeper_id
FROM (
    SELECT item."id", first_value(item."id") OVER same_url AS keeper_id
    FROM "library_item" AS item
    LEFT JOIN published_items ON published_items.artifact_id = item."id"
    WHERE item."kind" = 'bookmark' AND item."deletedAt" IS NULL
    WINDOW same_url AS (
        PARTITION BY item."userId", item."url"
        ORDER BY (published_items.artifact_id IS NULL),
                 (NULLIF(btrim(item."caption"), '') IS NULL),
                 NOT (
                     item."source" = 'other' OR
                     (item."source" = 'chrome_bookmarks' AND starts_with(item."externalId", 'cache_pasted_url:'))
                 ),
                 item."createdAt", item."id"
    )
) ranked
WHERE "id" <> keeper_id;

UPDATE "comment" AS comment
SET "libraryItemId" = duplicate.keeper_id
FROM artifact_merge AS duplicate
WHERE comment."libraryItemId" = duplicate.duplicate_id;

WITH merged_items AS (
    SELECT duplicate_id AS item_id, keeper_id
    FROM artifact_merge
    UNION ALL
    SELECT DISTINCT keeper_id, keeper_id
    FROM artifact_merge
),
captions_to_hide AS (
    -- Keep the caption public only when every published collection already showed it.
    SELECT merged.keeper_id
    FROM merged_items AS merged
    JOIN "library_item" AS item ON item."id" = merged.item_id
    JOIN "library_item" AS keeper ON keeper."id" = merged.keeper_id
    JOIN "_CollectionToLibraryItem" AS membership ON membership."B" = item."id"
    JOIN "collection" AS collection ON collection."id" = membership."A"
    WHERE collection."shareId" IS NOT NULL AND collection."sharedAt" IS NOT NULL
      AND NULLIF(btrim(keeper."caption"), '') IS NOT NULL
    GROUP BY merged.keeper_id
    HAVING count(DISTINCT collection."id") FILTER (WHERE item."caption" = keeper."caption")
        < count(DISTINCT collection."id")
),
hidden_captions AS (
    UPDATE "library_item" AS keeper SET "caption" = NULL
    FROM captions_to_hide AS hidden
    WHERE keeper."id" = hidden.keeper_id
    RETURNING keeper."id"
),
private_captions AS (
    SELECT DISTINCT ON (merged.keeper_id, item."caption")
        merged.keeper_id, item."userId", item."caption", item."createdAt", item."updatedAt"
    FROM merged_items AS merged
    JOIN "library_item" AS item ON item."id" = merged.item_id
    JOIN "library_item" AS keeper ON keeper."id" = merged.keeper_id
    LEFT JOIN hidden_captions AS hidden ON hidden."id" = keeper."id"
    WHERE NULLIF(btrim(item."caption"), '') IS NOT NULL
      AND (hidden."id" IS NOT NULL OR item."caption" IS DISTINCT FROM keeper."caption")
    ORDER BY merged.keeper_id, item."caption", item."createdAt", item."id"
)
INSERT INTO "comment" ("id", "userId", "libraryItemId", "contentText", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, "userId", keeper_id, "caption", "createdAt", "updatedAt"
FROM private_captions;

INSERT INTO "_CollectionToLibraryItem" ("A", "B")
SELECT membership."A", duplicate.keeper_id
FROM artifact_merge AS duplicate
JOIN "_CollectionToLibraryItem" AS membership ON membership."B" = duplicate.duplicate_id
ON CONFLICT DO NOTHING;

UPDATE "library_item" AS keeper
SET "favoritedAt" = GREATEST(keeper."favoritedAt", merged.favorited_at),
    "sourceMetadata" = CASE WHEN merged.imported
        THEN (CASE WHEN jsonb_typeof(keeper."sourceMetadata") = 'object'
            THEN keeper."sourceMetadata" ELSE '{}'::jsonb END) || '{"integrationImported":true}'::jsonb
        ELSE keeper."sourceMetadata" END
FROM (
    SELECT duplicate.keeper_id, MAX(item."favoritedAt") AS favorited_at,
           bool_or(item."sourceMetadata" @> '{"integrationImported":true}'::jsonb) AS imported
    FROM artifact_merge AS duplicate
    JOIN "library_item" AS item ON item."id" = duplicate.duplicate_id
    GROUP BY duplicate.keeper_id
) AS merged
WHERE keeper."id" = merged.keeper_id;

DELETE FROM "library_item" AS item
USING artifact_merge AS duplicate
WHERE item."id" = duplicate.duplicate_id;

ALTER TABLE "library_item"
    ALTER COLUMN "url" DROP NOT NULL,
    ADD COLUMN "contentMarkdown" TEXT;

UPDATE "library_item"
SET "postedAt" = "scrapedAt"
WHERE "postedAt" IS NULL
  AND "scrapedAt" IS NOT NULL
  AND jsonb_typeof("sourceMetadata" -> 'googlePhotos') = 'object';

-- Preserve plain text as literal Markdown and make each stored newline a hard break.
UPDATE "library_item"
SET "url" = NULL, "caption" = NULL, "contentMarkdown" = replace(
    regexp_replace(
        replace(
            regexp_replace(COALESCE("noteContentText", '') COLLATE "C", '([[:punct:]])', $escape$\\\1$escape$, 'g'),
            chr(9), '&#9;'
        ),
        E'(^|\n) ', $indent$\1&#32;$indent$, 'g'
    ),
    chr(10), chr(92) || chr(10)
)
WHERE "kind" = 'note';

CREATE TYPE "ArtifactKind" AS ENUM ('link', 'document');
ALTER TABLE "library_item"
    ALTER COLUMN "kind" DROP DEFAULT,
    ALTER COLUMN "kind" TYPE "ArtifactKind" USING (
        CASE WHEN "kind" = 'bookmark' THEN 'link' ELSE 'document' END
    )::"ArtifactKind",
    DROP COLUMN "source",
    DROP COLUMN "externalId",
    DROP COLUMN "browserProfileId",
    DROP COLUMN "parentExternalId",
    DROP COLUMN "sourceAliasIds",
    DROP COLUMN "sourceDeviceId",
    DROP COLUMN "sourceDeviceName",
    DROP COLUMN "scrapedAt",
    DROP COLUMN "linkReachability",
    DROP COLUMN "linkCheckedAt",
    DROP COLUMN "noteContentHtml",
    DROP COLUMN "noteContentState",
    DROP COLUMN "noteContentText",
    ADD CONSTRAINT "artifact_content_check" CHECK (
        (
            "kind" = 'link' AND "url" IS NOT NULL AND length(btrim("url")) > 0
            AND "contentMarkdown" IS NULL
        ) OR (
            "kind" = 'document' AND "url" IS NULL AND "caption" IS NULL
            AND "contentMarkdown" IS NOT NULL
        )
    );

DROP TYPE "LibraryItemKind";
DROP TYPE "LibraryItemSource";
DROP TYPE "LibraryItemLinkReachability";

ALTER TABLE "comment" RENAME COLUMN "libraryItemId" TO "artifactId";
ALTER TABLE "comment" RENAME CONSTRAINT "comment_libraryItemId_fkey" TO "comment_artifactId_fkey";
CREATE INDEX "comment_artifactId_createdAt_id_idx" ON "comment"("artifactId", "createdAt", "id");

CREATE UNIQUE INDEX "artifact_saved_url_key" ON "library_item"("userId", "url")
    WHERE "deletedAt" IS NULL AND octet_length("url") <= 2048;
CREATE INDEX "library_item_userId_createdAt_id_idx" ON "library_item"("userId", "createdAt", "id");

-- Prisma's implicit relation columns follow model-name order: Artifact precedes Collection.
CREATE TABLE "_CollectionToArtifact" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,
    CONSTRAINT "_CollectionToArtifact_AB_pkey" PRIMARY KEY ("A", "B"),
    CONSTRAINT "_CollectionToArtifact_A_fkey" FOREIGN KEY ("A") REFERENCES "library_item"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "_CollectionToArtifact_B_fkey" FOREIGN KEY ("B") REFERENCES "collection"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "_CollectionToArtifact" ("A", "B") SELECT "B", "A" FROM "_CollectionToLibraryItem";
CREATE INDEX "_CollectionToArtifact_B_index" ON "_CollectionToArtifact"("B");
DROP TABLE "_CollectionToLibraryItem";

COMMIT;
