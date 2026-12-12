import { T } from "gt-next";
import { ChevronUp } from "lucide-react";
import { connection } from "next/server";
import type * as React from "react";
import { SelfHostProvider } from "@/components/billing/subscription";
import { HoverHotkeySurfaceProvider } from "@/components/ui/hover-hotkey-surface";
import { PageShell } from "@/components/ui/page-shell";
import { ShortcutsDialog } from "@/components/ui/shortcuts";
import { SidebarProvider } from "@/components/ui/sidebar";
import { ToTopButton } from "@/components/ui/to-top-button";
import { serverEnv } from "@/env/server";

async function getSelfHostedMode() {
    await connection();
    return serverEnv.SELF_HOSTED;
}

export default function ApplicationLayout({
    children,
}: React.PropsWithChildren) {
    return (
        <SelfHostProvider selfHostedMode={getSelfHostedMode()}>
            <PageShell className="flex-1 gap-8 lg:flex-row lg:justify-between">
                <SidebarProvider>
                    <HoverHotkeySurfaceProvider>
                        <ShortcutsDialog>{children}</ShortcutsDialog>
                    </HoverHotkeySurfaceProvider>
                </SidebarProvider>
                <ToTopButton>
                    <ChevronUp
                        aria-hidden
                        className="size-4.5"
                        focusable="false"
                    />
                    <T>Back to top</T>
                </ToTopButton>
            </PageShell>
        </SelfHostProvider>
    );
}
