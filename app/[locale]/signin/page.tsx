import { T } from "gt-next";
import Link from "gt-next/link";
import { getGT, getLocale } from "gt-next/server";
import type { Metadata } from "next";
import { buildPageMetadata } from "@/app/metadata";
import { AuthCallbackErrorAlert } from "@/components/auth/callback-error";
import { SignInButton } from "@/components/auth/sign-in";
import { BrandIcon } from "@/components/brand/icon";
import { PageShell } from "@/components/ui/page-shell";
import { getServerSession } from "@/lib/auth/session";
import {
    CHANGELOG_URL,
    GITHUB_URL,
    SUPPORT_ADDRESS,
} from "@/lib/common/constants";

export const instant = false;

export async function generateMetadata(): Promise<Metadata> {
    const locale = await getLocale();
    const gt = await getGT();

    return {
        ...buildPageMetadata({
            description: gt`Sign in to access your bookmark library.`,
            locale,
            path: "/signin",
            title: gt`Sign in`,
        }),
        robots: {
            follow: false,
            index: false,
        },
    };
}

export default async function SignInPage() {
    const session = await getServerSession();

    return (
        <PageShell>
            <div className="flex flex-1 items-center justify-center">
                <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5">
                    <BrandIcon className="h-auto w-10" fetchPriority="high" />
                    <div className="flex w-full flex-col gap-2">
                        <h1 className="text-foreground text-2xl font-medium tracking-tight">
                            Cache App
                        </h1>
                        <p className="text-muted-foreground text-base">
                            <T>Sign up or log in to continue</T>
                        </p>
                    </div>
                    <SignInButton
                        errorCallbackPath="/signin"
                        hasServerSession={!!session}
                    />
                    <AuthCallbackErrorAlert context="sign-in" />
                </div>
            </div>
            <div className="flex flex-wrap justify-center gap-4 pb-5 md:gap-6">
                <Link
                    className="text-muted-foreground hover:text-foreground text-sm transition-colors"
                    href={CHANGELOG_URL}
                    rel="noopener noreferrer"
                    target="_blank"
                >
                    <T>Changelog</T>
                </Link>
                <Link
                    className="text-muted-foreground hover:text-foreground text-sm transition-colors"
                    href={`mailto:${SUPPORT_ADDRESS}`}
                    rel="noopener noreferrer"
                    target="_blank"
                >
                    <T>Support</T>
                </Link>
                <Link
                    className="text-muted-foreground hover:text-foreground text-sm transition-colors"
                    href={GITHUB_URL}
                    rel="noopener noreferrer"
                    target="_blank"
                >
                    <T>GitHub</T>
                </Link>
            </div>
        </PageShell>
    );
}
