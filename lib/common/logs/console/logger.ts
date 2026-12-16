import type { RuntimeName } from "@/lib/common/environment";
import {
    hasWindow,
    isDevelopment,
    isProduction,
    isTest,
    runtime,
} from "@/lib/common/environment";
import { formatLogValue } from "@/lib/common/logs/format";

/**
 * LogLevel values define the severity levels for logging
 *
 * DEBUG: Detailed information, typically useful only for diagnosing problems
 * INFO: Confirmation that things are working as expected
 * WARN: Indication that something unexpected happened
 * ERROR: Error events that might still allow the application to continue running
 */
const LOG_LEVEL = {
    DEBUG: "DEBUG",
    ERROR: "ERROR",
    INFO: "INFO",
    WARN: "WARN",
} as const;

type LogLevel = (typeof LOG_LEVEL)[keyof typeof LOG_LEVEL];

interface LogSpan {
    stop: () => void;
    [Symbol.dispose]: () => void;
}

type NodeEnvironment = "development" | "production" | "test";

const DISABLED_LOG_CONFIG = {
    colorize: false,
    enabled: false,
    minimumLevel: LOG_LEVEL.ERROR,
};

/**
 * Configuration for different environments
 *
 * enabled: Whether logging is enabled at all
 * minimumLevel: The minimum log level that will be displayed
 *          (e.g., INFO will show INFO, WARN, and ERROR, but not DEBUG)
 * colorize: Whether to apply color formatting to logs
 */
const LOG_CONFIG = {
    development: {
        colorize: true,
        enabled: true,
        minimumLevel: LOG_LEVEL.DEBUG,
    },
    // Production keeps warnings and errors. No aggregator reads this stream,
    // so the platform log stream is the only surface an operator has. Routes
    // report partial failures they swallow and still return 200 for at WARN,
    // so dropping that level would hide them. The stack is dropped (see
    // stringifyLogValue), sensitive keys are redacted by formatLogValue, and
    // message/string values are entity-redacted before emission.
    production: {
        colorize: false,
        enabled: true,
        minimumLevel: LOG_LEVEL.WARN,
    },
    test: DISABLED_LOG_CONFIG,
};

type LogConfig = (typeof LOG_CONFIG)[keyof typeof LOG_CONFIG];

const LOG_LEVEL_INDEX: Record<LogLevel, number> = {
    [LOG_LEVEL.DEBUG]: 0,
    [LOG_LEVEL.ERROR]: 3,
    [LOG_LEVEL.INFO]: 1,
    [LOG_LEVEL.WARN]: 2,
};

const ANSI_RESET = "\u001b[0m";
const ANSI_COLOR_BY_LEVEL: Record<LogLevel, string> = {
    DEBUG: "\u001b[34m",
    ERROR: "\u001b[31m",
    INFO: "\u001b[32m",
    WARN: "\u001b[33m",
};
const ANSI_CYAN = "\u001b[36m";
const ANSI_GRAY = "\u001b[90m";

/**
 * Serializes asynchronous redaction + emission so log lines keep call order
 * even though entity redaction is async. The stored promise never rejects:
 * a failed emission falls back to a PII-free placeholder line.
 */
const MAX_PENDING_LOG_EMISSIONS = 256;
let pendingLogEmission: Promise<void> = Promise.resolve();
let pendingLogCount = 0;

const getNodeEnvironment = (): NodeEnvironment => {
    if (isProduction) {
        return "production";
    }
    if (isTest) {
        return "test";
    }
    if (isDevelopment) {
        return "development";
    }
    // An unrecognized NODE_ENV uses production logging: warnings and errors,
    // without development-only error stacks.
    return "production";
};

function getEnvironmentRuntime(): RuntimeName | "" | "browser" {
    if (hasWindow) {
        return "browser";
    }
    return runtime;
}

function getLogConfigForEnvironment(): LogConfig {
    const environmentRuntime = getEnvironmentRuntime();
    if (environmentRuntime === "browser") {
        return DISABLED_LOG_CONFIG;
    }
    const nodeEnvironment = getNodeEnvironment();
    return {
        ...LOG_CONFIG[nodeEnvironment],
        colorize:
            nodeEnvironment === "development" && environmentRuntime === "node",
    };
}

function colorizeLogPart(value: string, color: string) {
    return `${color}${value}${ANSI_RESET}`;
}

function stringifyLogValue(value: unknown, isDev: boolean) {
    try {
        return JSON.stringify(
            formatLogValue(value, { includeErrorStack: isDev }),
            null,
            isDev ? 2 : 0
        );
    } catch {
        return "[Unserializable Object]";
    }
}

export class Logger {
    readonly #module: string;

    constructor(module: string) {
        this.#module = module;
    }

    static #shouldLog(level: LogLevel, config: LogConfig): boolean {
        if (!config.enabled) {
            return false;
        }

        return LOG_LEVEL_INDEX[level] >= LOG_LEVEL_INDEX[config.minimumLevel];
    }

    static #formatArgs(args: unknown[], isDev: boolean): unknown[] {
        return args.map((argument) => {
            if (argument === null || argument === undefined) {
                return argument;
            }
            if (typeof argument === "object") {
                return stringifyLogValue(argument, isDev);
            }
            return argument;
        });
    }

    #log(level: LogLevel, message: string, ...args: unknown[]) {
        const config = getLogConfigForEnvironment();

        if (!Logger.#shouldLog(level, config)) {
            return;
        }

        const isDev = getNodeEnvironment() === "development";
        const timestamp = new Date().toISOString();
        const prefix = config.colorize
            ? `${colorizeLogPart(`[${timestamp}]`, ANSI_GRAY)} ${colorizeLogPart(`[${level}]`, ANSI_COLOR_BY_LEVEL[level])} ${colorizeLogPart(`[${this.#module}]`, ANSI_CYAN)}`
            : `[${timestamp}] [${level}] [${this.#module}]`;
        const formattedArgs = Logger.#formatArgs(args, isDev);

        const emit = async () => {
            // Loaded lazily: this module is imported by client components,
            // where logging is disabled, so the WASM-backed redactor must
            // stay out of the eagerly evaluated client bundle graph.
            const { sanitizeLogSafe } = await import(
                "@/lib/common/logs/sanitize"
            );
            const safeMessage = await sanitizeLogSafe(message);
            const safeArgs = await Promise.all(
                formattedArgs.map((argument) =>
                    typeof argument === "string"
                        ? sanitizeLogSafe(argument)
                        : argument
                )
            );

            switch (level) {
                case LOG_LEVEL.DEBUG:
                    console.debug(prefix, safeMessage, ...safeArgs);
                    break;
                case LOG_LEVEL.INFO:
                    console.info(prefix, safeMessage, ...safeArgs);
                    break;
                case LOG_LEVEL.WARN:
                    console.warn(prefix, safeMessage, ...safeArgs);
                    break;
                case LOG_LEVEL.ERROR:
                    console.error(prefix, safeMessage, ...safeArgs);
                    break;
                default:
                    throw new Error(`Unknown log level: ${level}`);
            }
        };

        if (pendingLogCount >= MAX_PENDING_LOG_EMISSIONS) {
            console.error(prefix, "[Log dropped: redaction queue full]");
            return;
        }

        pendingLogCount += 1;
        pendingLogEmission = pendingLogEmission
            .then(emit)
            .catch(() => {
                console.error(prefix, "[Redaction failed]");
            })
            .finally(() => {
                pendingLogCount -= 1;
            });
    }

    debug(message: string, ...args: unknown[]) {
        this.#log(LOG_LEVEL.DEBUG, message, ...args);
    }

    info(message: string, ...args: unknown[]) {
        this.#log(LOG_LEVEL.INFO, message, ...args);
    }

    warn(message: string, ...args: unknown[]) {
        this.#log(LOG_LEVEL.WARN, message, ...args);
    }

    error(message: string, ...args: unknown[]) {
        this.#log(LOG_LEVEL.ERROR, message, ...args);
    }

    /**
     * Measure and log the duration of an operation.
     * Logs a started event immediately and a completed event with duration on stop.
     *
     * Usage:
     * const span = logger.time("sync invoices", { tenantId })
     * try { ... } finally { span.stop() }
     *
     * With TS 5.2+ you can also use `using` to auto-dispose:
     * using _ = logger.time("sync invoices", { tenantId })
     */
    time(message: string, meta: Record<string, unknown> = {}): LogSpan {
        if (!Logger.#shouldLog(LOG_LEVEL.INFO, getLogConfigForEnvironment())) {
            const noop = () => undefined;
            return { stop: noop, [Symbol.dispose]: noop };
        }
        const start = performance.now();
        this.info(message, { status: "started", ...meta });
        const stop = () => {
            this.info(message, {
                durationMs: performance.now() - start,
                status: "completed",
                ...meta,
            });
        };
        return {
            stop,
            [Symbol.dispose]: stop,
        };
    }
}

export function createLogger(module: string): Logger {
    return new Logger(module);
}
