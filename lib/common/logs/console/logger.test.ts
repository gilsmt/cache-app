import {
    afterEach,
    beforeEach,
    describe,
    expect,
    mock,
    spyOn,
    test,
} from "bun:test";
import type { RuntimeName } from "@/lib/common/environment";
import { createLogger } from "@/lib/common/logs/console/logger";

const logger = createLogger("logger-test");

/**
 * The environment flags that drive the logger's environment detection. The
 * flags are computed once at import time, so each scenario is applied with
 * mock.module, which rewrites the live bindings of the already-loaded modules.
 */
interface EnvironmentFlags {
    hasWindow: boolean;
    isDevelopment: boolean;
    isProduction: boolean;
    isTest: boolean;
    runtime: RuntimeName | "";
}

const DEV_ENV_FLAGS: EnvironmentFlags = {
    hasWindow: false,
    isDevelopment: true,
    isProduction: false,
    isTest: false,
    runtime: "node",
};

function mockEnvFlags(overrides: Partial<EnvironmentFlags> = {}) {
    mock.module("@/lib/common/environment", () => ({
        ...DEV_ENV_FLAGS,
        ...overrides,
    }));
}

beforeEach(() => {
    // Development is the only config with logging enabled, so pin it to keep
    // the suite hermetic regardless of the ambient NODE_ENV.
    mockEnvFlags();
});

afterEach(() => {
    mock.restore();
});

/**
 * Log emission is queued behind asynchronous entity redaction, so poll the
 * silenced console spy until the queued line lands (bounded: redaction of a
 * log line is sub-millisecond once the WASM backend is initialized).
 */
async function waitForConsoleCalls(
    spy: ReturnType<typeof spyOn>,
    expectedCalls: number
): Promise<void> {
    for (let attempt = 0; attempt < 1000; attempt += 1) {
        if (spy.mock.calls.length >= expectedCalls) {
            return;
        }
        await new Promise((resolve) => {
            setTimeout(resolve, 1);
        });
    }
    throw new Error(
        `Expected ${expectedCalls} console calls, got ${spy.mock.calls.length}`
    );
}

/**
 * Log args at the given level with a silenced console spy and return the
 * formatted args, i.e. everything after the prefix and message.
 */
async function formattedArgsFor(
    level: "error" | "info",
    ...args: unknown[]
): Promise<unknown[]> {
    const spy = spyOn(console, level).mockImplementation(() => undefined);
    try {
        logger[level]("message", ...args);
        await waitForConsoleCalls(spy, 1);
        const [firstCall] = spy.mock.calls;
        if (firstCall === undefined) {
            throw new Error(
                `Expected logger.${level} to write to console.${level}`
            );
        }
        return firstCall.slice(2);
    } finally {
        spy.mockRestore();
    }
}

describe("Logger argument formatting", () => {
    test("redacts sensitive keys inside logged objects", async () => {
        const [formatted] = await formattedArgsFor("info", {
            apiKey: "abc123",
            visible: "ok",
        });

        expect(JSON.parse(String(formatted))).toEqual({
            apiKey: "[REDACTED]",
            visible: "ok",
        });
    });

    test("bounds arrays to a sample before logging", async () => {
        const [formatted] = await formattedArgsFor("info", [1, 2, 3, 4, 5, 6]);

        expect(JSON.parse(String(formatted))).toEqual({
            length: 6,
            sample: [1, 2, 3, 4, 5],
            type: "array",
        });
    });

    test("stringifies errors with their stack in development", async () => {
        const [formatted] = await formattedArgsFor("error", new Error("boom"));
        const parsed: Record<string, unknown> = JSON.parse(String(formatted));

        expect(parsed).toMatchObject({ message: "boom", name: "Error" });
        expect(typeof parsed.stack).toBe("string");
    });

    test("handles circular references without throwing", async () => {
        const value: Record<string, unknown> = { name: "root" };
        value.self = value;

        const [formatted] = await formattedArgsFor("info", value);

        expect(JSON.parse(String(formatted))).toEqual({
            name: "root",
            self: "[Circular]",
        });
    });

    test("isolates throwing getters to their property", async () => {
        const throwingGetter = {
            get boom() {
                throw new Error("boom");
            },
            visible: "ok",
        };

        expect((await formattedArgsFor("info", throwingGetter))[0]).toBe(
            JSON.stringify(
                { boom: "[Unreadable property value]", visible: "ok" },
                null,
                2
            )
        );
    });

    test("redacts sensitive entities in the message, object values, and string args", async () => {
        const spy = spyOn(console, "info").mockImplementation(() => undefined);
        try {
            logger.info(
                "contact bob@example.com",
                { note: "from 203.0.113.7" },
                "raw alice@example.com"
            );
            logger.info("second line");
            await waitForConsoleCalls(spy, 2);

            const [firstCall, secondCall] = spy.mock.calls;
            // Queued emission preserves call order.
            expect(secondCall?.[1]).toBe("second line");

            const [, message, formattedObject, formattedString] =
                firstCall ?? [];
            expect(String(message)).not.toContain("bob@example.com");
            expect(String(message)).toContain("<Redacted email");
            expect(JSON.parse(String(formattedObject))).toEqual({
                note: expect.stringContaining("<Redacted IP address"),
            });
            expect(String(formattedString)).not.toContain("alice@example.com");
            expect(String(formattedString)).toContain("<Redacted email");
        } finally {
            spy.mockRestore();
        }
    });
});
