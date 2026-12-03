import * as z from "zod";
import { TaggedError } from "@/lib/common/error";

export const ArtifactError = TaggedError.create(
    "ArtifactError",
    z.object({
        code: z.enum([
            "not_found",
            "conflict",
            "idempotency_conflict",
            "deleted",
            "invalid_url",
            "url_too_long",
            "link_trashed",
        ]),
        message: z.string(),
        operation: z.string(),
    })
);
