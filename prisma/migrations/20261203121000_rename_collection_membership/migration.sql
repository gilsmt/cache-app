BEGIN;

ALTER TABLE "_CollectionToArtifact" RENAME TO "collection_membership";
ALTER TABLE "collection_membership" RENAME COLUMN "A" TO "artifactId";
ALTER TABLE "collection_membership" RENAME COLUMN "B" TO "collectionId";

ALTER TABLE "collection_membership" RENAME CONSTRAINT "_CollectionToArtifact_AB_pkey" TO "collection_membership_pkey";
ALTER TABLE "collection_membership" RENAME CONSTRAINT "_CollectionToArtifact_A_fkey" TO "collection_membership_userId_artifactId_fkey";
ALTER TABLE "collection_membership" RENAME CONSTRAINT "_CollectionToArtifact_B_fkey" TO "collection_membership_userId_collectionId_fkey";
ALTER INDEX "_CollectionToArtifact_B_index" RENAME TO "collection_membership_collectionId_idx";

COMMIT;
