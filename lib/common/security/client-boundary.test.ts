import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const ROOT_DIR = resolve(import.meta.dir, "../../..");
const SCAN_DIRS = ["app", "components", "lib"];
const SOURCE_FILE_PATTERN = /\.(?:ts|tsx)$/u;
const TEST_FILE_PATTERN = /\.test\.(?:ts|tsx)$/u;
const SERVER_FILE_PATTERN = /(?:^|\/)(?:api|service)\.(?:ts|tsx)$/u;
const SERVER_ENTRY_FILES = new Set(["env/server.ts", "prisma/index.ts"]);
const SERVER_SPECIFIERS = new Set([
    "next/cache",
    "next/headers",
    "next/server",
]);
const DIRECTIVE_SCAN_LENGTH = 512;

function collectSourceFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) {
            return collectSourceFiles(path);
        }
        if (
            entry.isFile() &&
            SOURCE_FILE_PATTERN.test(entry.name) &&
            !TEST_FILE_PATTERN.test(entry.name)
        ) {
            return [path];
        }
        return [];
    });
}

const sourceCache = new Map<string, string>();

function readSource(file: string): string {
    const cached = sourceCache.get(file);
    if (cached !== undefined) {
        return cached;
    }
    const source = readFileSync(file, "utf8");
    sourceCache.set(file, source);
    return source;
}

function hasDirective(file: string, directive: string): boolean {
    return readSource(file)
        .slice(0, DIRECTIVE_SCAN_LENGTH)
        .includes(`"${directive}"`);
}

function valueSpecifiers(source: string): string[] {
    const withoutTypeImports = source
        .replace(/typeof\s+import\s*\([^)]*\)/gu, "")
        .replace(/import\s+type\s+[\s\S]*?from\s*["'][^"']+["']\s*;?/gu, "")
        .replace(
            /import\s*\{([^}]*)\}\s*from\s*["'][^"']+["']\s*;?/gu,
            (statement: string, specifiers: string) => {
                const names = specifiers
                    .split(",")
                    .map((name) => name.trim())
                    .filter((name) => name.length > 0);
                return names.every((name) => name.startsWith("type "))
                    ? ""
                    : statement;
            }
        );
    return [
        ...withoutTypeImports.matchAll(
            /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/gu
        ),
    ].flatMap((match) => (match[1] === undefined ? [] : [match[1]]));
}

function resolveSpecifier(specifier: string, fromFile: string): string | null {
    let base: string | null = null;
    if (specifier.startsWith("@/")) {
        base = join(ROOT_DIR, specifier.slice(2));
    } else if (specifier.startsWith(".")) {
        base = resolve(join(fromFile, ".."), specifier);
    }
    if (base === null) {
        return null;
    }
    const candidates = [
        `${base}.ts`,
        `${base}.tsx`,
        join(base, "index.ts"),
        join(base, "index.tsx"),
    ];
    return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

function isServerSpecifier(specifier: string): boolean {
    return specifier.startsWith("node:") || SERVER_SPECIFIERS.has(specifier);
}

function isServerFile(file: string): boolean {
    const path = relative(ROOT_DIR, file).replaceAll("\\", "/");
    return SERVER_FILE_PATTERN.test(path) || SERVER_ENTRY_FILES.has(path);
}

function toRelativePath(file: string): string {
    return relative(ROOT_DIR, file).replaceAll("\\", "/");
}

function findClientBoundaryViolations(sourceFiles: string[]): string[] {
    const violations = new Set<string>();
    const specifiersCache = new Map<string, string[]>();
    const specifiersOf = (file: string): string[] => {
        const cached = specifiersCache.get(file);
        if (cached !== undefined) {
            return cached;
        }
        const specifiers = valueSpecifiers(readSource(file));
        specifiersCache.set(file, specifiers);
        return specifiers;
    };

    for (const entry of sourceFiles) {
        if (!hasDirective(entry, "use client")) {
            continue;
        }
        const visited = new Set<string>([entry]);
        const queue = [entry];
        for (const file of queue) {
            for (const specifier of specifiersOf(file)) {
                const resolved = resolveSpecifier(specifier, file);
                if (
                    resolved !== null &&
                    resolved !== entry &&
                    hasDirective(resolved, "use server")
                ) {
                    continue;
                }
                if (
                    isServerSpecifier(specifier) ||
                    (resolved !== null && isServerFile(resolved))
                ) {
                    violations.add(
                        `${toRelativePath(entry)} -> ${specifier} (imported by ${toRelativePath(file)})`
                    );
                }
                if (resolved !== null && !visited.has(resolved)) {
                    visited.add(resolved);
                    queue.push(resolved);
                }
            }
        }
    }
    return [...violations].sort();
}

describe("client boundary", () => {
    test("client components do not import server-only modules", () => {
        const sourceFiles = SCAN_DIRS.flatMap((dir) =>
            collectSourceFiles(join(ROOT_DIR, dir))
        );
        const clientFiles = sourceFiles.filter((file) =>
            hasDirective(file, "use client")
        );
        expect(sourceFiles.length).toBeGreaterThan(100);
        expect(clientFiles.length).toBeGreaterThan(0);
        expect(findClientBoundaryViolations(sourceFiles)).toEqual([]);
    });
});
