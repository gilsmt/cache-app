// biome-ignore-all lint/style/noExcessiveClassesPerFile: The factory must define its subclass with the base class to preserve inheritance and schema inference.
import * as z from "zod";
import { asRecord, isRecord } from "@/lib/common/object";

type SameInputAndOutput<Data extends z.ZodType> = [z.input<Data>] extends [
    z.output<Data>,
]
    ? [z.output<Data>] extends [z.input<Data>]
        ? unknown
        : never
    : never;

export abstract class TaggedError extends Error {
    abstract readonly data: unknown;
    abstract schema(): z.ZodType;
    abstract toObject(): { name: string; data: unknown };

    static create<Name extends string, Data extends z.ZodType>(
        name: Name,
        data: Data & SameInputAndOutput<Data>
    ) {
        const schema = z.object({
            data,
            name: z.literal(name),
        });
        type DataOutput = z.output<Data>;

        const result = class extends TaggedError {
            static readonly Schema = schema;
            readonly #schema = schema;
            readonly data: DataOutput;
            override readonly name: Name = name;

            constructor(payload: DataOutput, options?: ErrorOptions) {
                const _payload = asRecord(payload);
                const message =
                    typeof _payload?.message === "string"
                        ? _payload.message
                        : name;

                super(message, options);
                this.data = payload;
            }

            static isInstance(
                error: unknown
            ): error is InstanceType<typeof result> {
                if (!isRecord(error) || error.name !== name) {
                    return false;
                }
                return z.validate(schema, error);
            }

            schema() {
                return this.#schema;
            }

            toObject() {
                return { data: this.data, name };
            }
        };

        Object.defineProperty(result, "name", { value: name });
        return result;
    }

    static readonly Unknown = TaggedError.create(
        "UnknownError",
        z.object({
            message: z.string(),
        })
    );
}

export function parseTaggedErrorMessage(e: unknown): {
    message: string;
    operation?: string;
} {
    const record = isRecord(e) ? e : undefined;
    const data = record && isRecord(record.data) ? record.data : undefined;

    let errorMessage: string | undefined;
    if (typeof record?.message === "string") {
        errorMessage = record.message;
    } else if (e instanceof Error) {
        errorMessage = e.message;
    }

    return {
        message:
            (typeof data?.message === "string" && data.message) ||
            errorMessage ||
            "Unknown error",
        operation:
            typeof data?.operation === "string" ? data.operation : undefined,
    };
}

/**
 * Extracts a human-readable error message from a variety of error payloads.
 */
export function getErrorMessage(
    value: unknown,
    fallback = "An unexpected error occurred"
): string {
    if (typeof value === "string" && value.length > 0) {
        return value;
    }

    if (value instanceof Error) {
        return value.message;
    }

    if (isRecord(value)) {
        if (typeof value.message === "string" && value.message.length > 0) {
            return value.message;
        }

        if (typeof value.error === "string" && value.error.length > 0) {
            return value.error;
        }

        if (isRecord(value.data)) {
            return getErrorMessage(value.data, fallback);
        }
    }

    return fallback;
}
