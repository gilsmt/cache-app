import { ARTIFACT_LINK_URL_BYTES_MAX } from "@/lib/artifacts/link";
import { buildRecoverableArtifactFilter } from "@/lib/artifacts/trash";
import { chunk, compareCodeUnitStrings } from "@/lib/common/array";
import { ITEM_KIND_LINK } from "@/lib/common/constants";
import { tryParseUrl } from "@/lib/common/url";
import { prisma } from "@/prisma";
import { Prisma } from "@/prisma/client/client";

const IMPORT_BATCH_SIZE = 250;
const IMPORT_TIMEOUT_MS = 30_000;

export interface ArtifactImportInput {
    caption?: string | null;
    postedAt?: Date | null;
    sourceMetadata?: Prisma.InputJsonObject | null;
    url: string;
}

export async function importArtifactLinks(args: {
    items: readonly ArtifactImportInput[];
    tx?: Pick<Prisma.TransactionClient, "artifact">;
    userId: string;
}) {
    const rows = new Map<
        string,
        Prisma.ArtifactCreateManyInput & { url: string }
    >();
    let skippedCount = 0;

    for (const item of args.items) {
        const url = tryParseUrl(item.url);
        if (
            !url ||
            (url.protocol !== "http:" && url.protocol !== "https:") ||
            Buffer.byteLength(url.href, "utf8") > ARTIFACT_LINK_URL_BYTES_MAX
        ) {
            skippedCount += 1;
            continue;
        }
        if (!rows.has(url.href)) {
            rows.set(url.href, {
                caption: item.caption?.trim() || null,
                kind: ITEM_KIND_LINK,
                postedAt: item.postedAt ?? null,
                sourceMetadata: item.sourceMetadata ?? Prisma.DbNull,
                url: url.href,
                userId: args.userId,
            });
        }
    }

    const createdItemIds: string[] = [];
    if (rows.size > 0) {
        const sorted = [...rows.values()].sort((left, right) =>
            compareCodeUnitStrings(left.url, right.url)
        );
        async function insertRows(
            tx: Pick<Prisma.TransactionClient, "artifact">
        ) {
            for (const data of chunk(sorted, IMPORT_BATCH_SIZE)) {
                const created = await tx.artifact.createManyAndReturn({
                    data,
                    select: { id: true, url: true },
                    skipDuplicates: true,
                });
                if (created.length === 0) {
                    continue;
                }

                // Check after reserving the live URLs so a concurrent trash
                // remains respected if the insert had to wait for it.
                const trashed = await tx.artifact.findMany({
                    select: { url: true },
                    where: {
                        ...buildRecoverableArtifactFilter(args.userId),
                        url: {
                            in: created.flatMap(({ url }) => url ?? []),
                        },
                    },
                });
                const trashedUrls = new Set(trashed.map((item) => item.url));
                const blockedIds: string[] = [];
                for (const { id, url } of created) {
                    if (trashedUrls.has(url)) {
                        blockedIds.push(id);
                        continue;
                    }
                    createdItemIds.push(id);
                }
                if (blockedIds.length > 0) {
                    await tx.artifact.deleteMany({
                        where: {
                            id: { in: blockedIds },
                            userId: args.userId,
                        },
                    });
                }
            }
        }

        if (args.tx) {
            await insertRows(args.tx);
        } else {
            await prisma.$transaction(insertRows, {
                timeout: IMPORT_TIMEOUT_MS,
            });
        }
    }
    return {
        importedCount: createdItemIds.length,
        skippedCount,
        createdItemIds,
    };
}
