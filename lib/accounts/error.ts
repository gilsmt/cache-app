import * as z from "zod";
import { TaggedError } from "@/lib/common/error";

const AccountErrorData = z.object({
    code: z.enum(["deletion_disabled", "session_expired", "unauthenticated"]),
    message: z.string(),
    operation: z.string(),
});

export type AccountErrorCode = z.infer<typeof AccountErrorData>["code"];

export const AccountError = TaggedError.create(
    "AccountError",
    AccountErrorData
);
