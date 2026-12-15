import { LocaleSelector, T } from "gt-next";
import Link from "gt-next/link";
import { BrandCopyright } from "@/components/brand/copyright";
import { BrandMark } from "@/components/brand/mark";
import { GDPRIcon } from "@/components/ui/icons";
import {
    CHANGELOG_URL,
    DOCS_URL,
    SUPPORT_ADDRESS,
} from "@/lib/common/constants";

export function Footer() {
    return (
        <footer className="content-auto">
            <div className="relative mx-auto mt-auto grid h-auto w-full max-w-5xl grid-cols-12 gap-x-[min(2.25vw,32px)] pt-30 lg:top-0">
                <div className="relative z-20 col-span-full mx-auto grid w-full grid-cols-12 flex-col gap-6 gap-x-[min(2.25vw,32px)]">
                    <div className="col-span-full flex flex-col gap-4">
                        <div className="text-foreground col-span-full flex h-full flex-row flex-wrap items-center gap-6 text-[0.8rem] leading-[1.22] tracking-[-3%]">
                            <div className="flex flex-row flex-wrap gap-6 [&_a]:opacity-50 [&_a]:transition-opacity [&_a]:duration-300 [&_a:focus-visible]:opacity-100 [&_a:hover]:opacity-100 [&:has(a:hover,a:focus-visible)_a]:opacity-25 [&:has(a:hover,a:focus-visible)_a:focus-visible]:opacity-100 [&:has(a:hover,a:focus-visible)_a:hover]:opacity-100">
                                <LocaleSelector
                                    className="text-muted-foreground"
                                    id="language-selector"
                                    name="language"
                                />
                                <Link
                                    className="underline"
                                    href={DOCS_URL}
                                    rel="noopener noreferrer"
                                    target="_blank"
                                >
                                    <p>Docs</p>
                                </Link>
                                <Link
                                    className="underline"
                                    href="/llms.txt"
                                    rel="noopener noreferrer"
                                    target="_blank"
                                >
                                    <p>llms.txt</p>
                                </Link>
                                <Link
                                    className="underline"
                                    href={CHANGELOG_URL}
                                    rel="noopener noreferrer"
                                    target="_blank"
                                >
                                    <p>
                                        <T>Changelog</T>
                                    </p>
                                </Link>
                                <Link
                                    className="underline"
                                    href={`mailto:${SUPPORT_ADDRESS}`}
                                    rel="noopener noreferrer"
                                    target="_blank"
                                >
                                    <p>
                                        <T>Support</T>
                                    </p>
                                </Link>
                                <Link
                                    className="underline"
                                    href="/legal/terms-of-service"
                                    rel="noopener noreferrer"
                                    target="_blank"
                                >
                                    <p>
                                        <T>Terms of Service</T>
                                    </p>
                                </Link>
                                <Link
                                    className="underline"
                                    href="/legal/privacy-policy"
                                    rel="noopener noreferrer"
                                    target="_blank"
                                >
                                    <p>
                                        <T>Privacy</T>
                                    </p>
                                </Link>
                                <Link
                                    className="underline"
                                    href="/security"
                                    rel="noopener noreferrer"
                                    target="_blank"
                                >
                                    <p>
                                        <T>Security</T>
                                    </p>
                                </Link>
                                <Link
                                    className="underline"
                                    href="/github"
                                    rel="noopener noreferrer"
                                    target="_blank"
                                >
                                    <p>GitHub</p>
                                </Link>
                            </div>
                            <BrandCopyright className="opacity-50" />
                            <GDPRIcon className="opacity-50" />
                        </div>
                    </div>
                    <div className="text-foreground relative col-span-full flex flex-col items-start justify-between font-sans text-xs leading-[1.22] tracking-[-3%] opacity-50">
                        <span className="opacity-90">
                            <T context="Disclaimer">
                                Third-party platforms you connect through the
                                Service operate independently of Cache. Cache
                                does not control their policies, enforcement, or
                                access decisions, including availability
                                changes. You are responsible for complying with
                                each platform's terms and policies. Cache is not
                                liable for any loss arising from your
                                relationship with those platforms or your use of
                                the Service in connection with them.
                            </T>
                        </span>
                        <div className="relative inset-x-0 h-25 w-full overflow-clip sm:h-25 md:h-50">
                            <BrandMark className="mx-auto flex justify-center overflow-clip mask-[linear-gradient(to_top,transparent_50%,rgba(0,0,0,0.5)_65%,black_140%)]" />
                        </div>
                    </div>
                </div>
            </div>
        </footer>
    );
}
