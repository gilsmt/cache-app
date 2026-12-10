export type RegisteredModelId = `${string}/${string}`;

export const DEFAULT_REGISTERED_MODEL: RegisteredModelId =
    "responses/gpt-6-luna";

export interface RegisteredModel {
    modelId: string;
    vendor: string;
}

export const REGISTERED_MODEL_PATTERN =
    /^[a-z0-9][a-z0-9-]*\/[a-z0-9._-]+(?:\/[a-z0-9._-]+)*(?::[a-z0-9._-]+)?$/iu;

export function parseRegisteredModel(value: string): RegisteredModel | null {
    if (!REGISTERED_MODEL_PATTERN.test(value)) {
        return null;
    }
    const separatorIndex = value.indexOf("/");
    if (separatorIndex <= 0 || separatorIndex === value.length - 1) {
        return null;
    }
    return {
        modelId: value.slice(separatorIndex + 1),
        vendor: value.slice(0, separatorIndex).toLowerCase(),
    };
}
