import "server-only";
import type { ArtifactWithCollections } from "@/lib/artifacts/record";
import {
    ARTIFACT_COLLECTIONS_INCLUDE,
    toArtifactWithCollections,
} from "@/lib/artifacts/record";
import { ITEM_KIND_DOCUMENT } from "@/lib/common/constants";
import { createLogger } from "@/lib/common/logs/console/logger";
import type { UnsupportedConstructReport } from "@/lib/common/markdown";
import { prepareDocumentMarkdown } from "@/lib/common/markdown";
import {
    normalizeCollectionName,
    normalizeWhitespace,
} from "@/lib/common/string";

import {
    MARKDOWN_FILE_SIZE_SKIP_MESSAGE,
    MAX_MARKDOWN_FILE_SIZE_BYTES,
} from "@/lib/integrations/sources/markdown/quotas";
import { prisma } from "@/prisma";
import type { Prisma } from "@/prisma/client/client";

const PATH_TRAVERSAL = /(?:^|\/|\\|%2f)\.\.(?:\/|\\|%2f|$)/iu;
const LEADING_SLASH = /^[/\\]+/u;
const WINDOWS_DRIVE = /^[A-Za-z]:[/\\]/u;
const FOLDER_SEPARATOR = /[/\\]/u;
const MD_EXT = /\.md$/iu;
const MAX_RELATIVE_PATH_LENGTH = 512;
const PATH_LENGTH_SKIP_MESSAGE = `File paths can be up to ${MAX_RELATIVE_PATH_LENGTH} characters.`;

const log = createLogger("integrations:markdown:service");

const TEXT_ENCODER = new TextEncoder();

export interface MarkdownBatchEntry {
    markdown: string;
    relativePath: string;
}

export interface MarkdownImportResult {
    createdCount: number;
    errors: Array<{ relativePath: string; message: string }>;
    failedCount: number;
    items: ArtifactWithCollections[];
    skipped: Array<{ relativePath: string; message: string }>;
    skippedCount: number;
    unsupportedReport: UnsupportedConstructReport;
}

export interface ImportedNoteProvenance {
    folderPath: string;
    importedAt: string;
    originalPath: string;
}

export function normalizeMarkdownPath(
    path: string
): { ok: true; normalized: string } | { ok: false; message: string } {
    const trimmed = path.trim();
    if (trimmed.length === 0) {
        return { message: "Path is empty.", ok: false };
    }

    if (trimmed.length > MAX_RELATIVE_PATH_LENGTH) {
        return { message: PATH_LENGTH_SKIP_MESSAGE, ok: false };
    }

    if (PATH_TRAVERSAL.test(trimmed)) {
        return { message: "Path traversal is not allowed.", ok: false };
    }

    if (LEADING_SLASH.test(trimmed) || WINDOWS_DRIVE.test(trimmed)) {
        return { message: "Path must be relative.", ok: false };
    }

    const normalized = `${trimmed
        .replace(/\\/gu, "/")
        .replace(/\/+/gu, "/")
        .replace(MD_EXT, "")}.md`;

    return { normalized, ok: true };
}

export function splitFolderPath(relativePath: string): {
    folderPath: string;
    fileName: string;
} {
    const normalized = relativePath.replace(/\\/gu, "/");
    const lastSlash = normalized.lastIndexOf("/");
    if (lastSlash === -1) {
        return { fileName: normalized, folderPath: "" };
    }
    const folderPath = normalized.slice(0, lastSlash);
    return { fileName: normalized.slice(lastSlash + 1), folderPath };
}

export function folderPathToCollectionName(folderPath: string): string {
    const segments: string[] = [];
    for (const rawSegment of folderPath.split(FOLDER_SEPARATOR)) {
        const segment = normalizeWhitespace(rawSegment);
        if (segment) {
            segments.push(segment);
        }
    }
    return segments.join(" / ");
}

async function resolveFolderCollectionId(
    tx: Prisma.TransactionClient,
    userId: string,
    folderPath: string
): Promise<string | null> {
    const normalized = normalizeCollectionName(
        folderPathToCollectionName(folderPath)
    );
    if (normalized.name.length === 0) {
        return null;
    }

    const collection = await tx.collection.upsert({
        create: {
            name: normalized.name,
            nameKey: normalized.nameKey,
            userId,
        },
        select: { id: true },
        update: {},
        where: {
            userId_nameKey: {
                nameKey: normalized.nameKey,
                userId,
            },
        },
    });
    return collection.id;
}

function createImportedNote(args: {
    userId: string;
    contentMarkdown: string;
    provenance: ImportedNoteProvenance;
}): Promise<ArtifactWithCollections> {
    const { userId, contentMarkdown, provenance } = args;

    return prisma.$transaction(async (tx) => {
        const collectionId = await resolveFolderCollectionId(
            tx,
            userId,
            provenance.folderPath
        );
        const item = await tx.artifact.create({
            data: {
                caption: null,
                memberships: collectionId
                    ? { create: { collectionId } }
                    : undefined,
                kind: ITEM_KIND_DOCUMENT,
                contentMarkdown,
                sourceMetadata: {
                    folderPath: provenance.folderPath,
                    importedAt: provenance.importedAt,
                    originalPath: provenance.originalPath,
                },
                userId,
            },
            include: ARTIFACT_COLLECTIONS_INCLUDE,
        });

        if (collectionId) {
            await tx.collection.updateMany({
                data: { updatedAt: new Date() },
                where: { id: collectionId, userId },
            });
        }

        return toArtifactWithCollections(item);
    });
}

export async function importMarkdownFiles(args: {
    userId: string;
    files: MarkdownBatchEntry[];
}): Promise<MarkdownImportResult & { smartCollectionItemIds: string[] }> {
    const { userId, files } = args;

    const result: MarkdownImportResult = {
        createdCount: 0,
        errors: [],
        failedCount: 0,
        items: [],
        skipped: [],
        skippedCount: 0,
        unsupportedReport: {
            htmlCount: 0,
            imageCount: 0,
            tableCount: 0,
            taskListCount: 0,
        },
    };
    const newItemIds: string[] = [];

    for (const file of files) {
        try {
            const pathResult = normalizeMarkdownPath(file.relativePath);
            if (!pathResult.ok) {
                result.skippedCount += 1;
                result.skipped.push({
                    message: pathResult.message,
                    relativePath: file.relativePath,
                });
                continue;
            }

            if (
                TEXT_ENCODER.encode(file.markdown).length >
                MAX_MARKDOWN_FILE_SIZE_BYTES
            ) {
                result.skippedCount += 1;
                result.skipped.push({
                    message: MARKDOWN_FILE_SIZE_SKIP_MESSAGE,
                    relativePath: file.relativePath,
                });
                continue;
            }

            const { folderPath } = splitFolderPath(pathResult.normalized);

            const { unsupported, contentMarkdown } = prepareDocumentMarkdown(
                file.markdown
            );
            result.unsupportedReport.imageCount += unsupported.imageCount;
            result.unsupportedReport.tableCount += unsupported.tableCount;
            result.unsupportedReport.htmlCount += unsupported.htmlCount;
            result.unsupportedReport.taskListCount += unsupported.taskListCount;

            const provenance: ImportedNoteProvenance = {
                folderPath,
                importedAt: new Date().toISOString(),
                originalPath: file.relativePath,
            };

            const item = await createImportedNote({
                contentMarkdown,
                provenance,
                userId,
            });
            result.items.push(item);
            result.createdCount += 1;
            newItemIds.push(item.id);
        } catch (error) {
            log.error("Failed to import markdown file", {
                error,
                relativePath: file.relativePath,
            });
            result.failedCount += 1;
            result.errors.push({
                message: "We couldn't import this file.",
                relativePath: file.relativePath,
            });
        }
    }

    return { ...result, smartCollectionItemIds: newItemIds };
}
