import { describe, expect, test } from "bun:test";
import {
    canonicalLinkUrl,
    isHttpUrl,
    parseDisplayUrl,
    parseStandaloneUrl,
    tryParseUrl,
} from "@/lib/common/url";

describe("tryParseUrl", () => {
    test("resolves a relative value against a base", () => {
        expect(tryParseUrl("/path", "https://example.com")?.href).toBe(
            "https://example.com/path"
        );
    });

    test("returns null for invalid input without throwing", () => {
        expect(tryParseUrl("not a url :::")).toBeNull();
    });

    test("falls back to the constructor when URL.parse is missing", () => {
        const originalParse = URL.parse;
        Object.defineProperty(URL, "parse", {
            configurable: true,
            value: undefined,
            writable: true,
        });
        try {
            expect(tryParseUrl("https://example.com/")?.href).toBe(
                "https://example.com/"
            );
            expect(tryParseUrl("not a url :::")).toBeNull();
        } finally {
            Object.defineProperty(URL, "parse", {
                configurable: true,
                value: originalParse,
                writable: true,
            });
        }
    });
});

describe("url helpers use the non-throwing parser", () => {
    test("isHttpUrl keeps its contract", () => {
        expect(isHttpUrl("https://example.com")).toBe(true);
        expect(isHttpUrl("javascript:alert(1)")).toBe(false);
        expect(isHttpUrl("not a url :::")).toBe(false);
    });

    test("parseDisplayUrl keeps its contract", () => {
        expect(parseDisplayUrl("https://www.example.com/x")).toBe(
            "example.com"
        );
        expect(parseDisplayUrl("not a url :::")).toBe("not a url :::");
    });

    test("parseStandaloneUrl still rejects non-http schemes", () => {
        expect(parseStandaloneUrl("javascript:alert(1)")).toBeNull();
        expect(parseStandaloneUrl("https://example.com/article")?.href).toBe(
            "https://example.com/article"
        );
    });

    test("parseStandaloneUrl accepts mixed-case HTTP and HTTPS schemes", () => {
        expect(parseStandaloneUrl("HtTp://example.com/Article")?.href).toBe(
            "http://example.com/Article"
        );
        expect(
            parseStandaloneUrl("HTTPS://example.com/Article?tag=News")?.href
        ).toBe("https://example.com/Article?tag=News");
    });

    test("parseStandaloneUrl rejects non-http schemes that omit //", () => {
        expect(parseStandaloneUrl("mailto:user@example.com")).toBeNull();
        expect(parseStandaloneUrl("magnet:?xt=urn:btih:0123456789")).toBeNull();
        expect(parseStandaloneUrl("tel:12345")).toBeNull();
        expect(parseStandaloneUrl("C:/Users/test/file.txt")).toBeNull();
    });

    test("parseStandaloneUrl keeps scheme-less host:port input", () => {
        expect(parseStandaloneUrl("example.com:8080/article")?.href).toBe(
            "https://example.com:8080/article"
        );
        expect(parseStandaloneUrl("localhost:3000")?.href).toBe(
            "https://localhost:3000/"
        );
    });

    test("parseStandaloneUrl accepts scheme-less URLs containing another scheme", () => {
        expect(
            parseStandaloneUrl("google.com/search?q=https://example.com")?.href
        ).toBe("https://google.com/search?q=https://example.com");
    });

    test("canonicalLinkUrl drops tracking params and fragments by default", () => {
        expect(
            canonicalLinkUrl(
                "https://www.example.com/a?utm_source=x&b=2#/route"
            )
        ).toBe("example.com/a?b=2");
        expect(canonicalLinkUrl("not a url :::")).toBeNull();
    });
});
