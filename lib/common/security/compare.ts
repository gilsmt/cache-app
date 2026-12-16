import { createHmac, timingSafeEqual } from "node:crypto";

const HMAC_KEY = "safeCompare";

/** Hashing normalizes inputs to equal length, so the comparison stays constant-time across lengths. */
export function safeCompare(first: string, second: string): boolean {
    const hashedFirst = createHmac("sha256", HMAC_KEY).update(first).digest();
    const hashedSecond = createHmac("sha256", HMAC_KEY).update(second).digest();
    return timingSafeEqual(hashedFirst, hashedSecond);
}
