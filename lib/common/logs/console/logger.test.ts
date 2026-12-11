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
 * Log args at the given level with a silenced console spy and return the
 * formatted args, i.e. everything after the prefix and message.
 */
function formattedArgsFor(
    level: "error" | "info",
    ...args: unknown[]
): unknown[] {
    const spy = spyOn(console, level).mockImplementation(() => undefined);
    try {
        logger[level]("message", ...args);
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
    test("redacts sensitive keys inside logged objects", () => {
        const [formatted] = formattedArgsFor("info", {
            apiKey: "abc123",
            visible: "ok",
        });

        expect(JSON.parse(String(formatted))).toEqual({
            apiKey: "[REDACTED]",
            visible: "ok",
        });
    });

    test("bounds arrays to a sample before logging", () => {
        const [formatted] = formattedArgsFor("info", [1, 2, 3, 4, 5, 6]);

        expect(JSON.parse(String(formatted))).toEqual({
            length: 6,
            sample: [1, 2, 3, 4, 5],
            type: "array",
        });
    });

    test("stringifies errors with their stack in development", () => {
        const [formatted] = formattedArgsFor("error", new Error("boom"));
        const parsed: Record<string, unknown> = JSON.parse(String(formatted));

        expect(parsed).toMatchObject({ message: "boom", name: "Error" });
        expect(typeof parsed.stack).toBe("string");
    });

    test("handles circular references without throwing", () => {
        const value: Record<string, unknown> = { name: "root" };
        value.self = value;

        const [formatted] = formattedArgsFor("info", value);

        expect(JSON.parse(String(formatted))).toEqual({
            name: "root",
            self: "[Circular]",
        });
    });

    test("isolates throwing getters to their property", () => {
        const throwingGetter = {
            get boom() {
                throw new Error("boom");
            },
            visible: "ok",
        };

        expect(formattedArgsFor("info", throwingGetter)[0]).toBe(
            JSON.stringify(
                { boom: "[Unreadable property value]", visible: "ok" },
                null,
                2
            )
        );
    });
});
