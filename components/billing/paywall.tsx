"use client";

import { T, Var } from "gt-next";
import { ArrowUpRight, CheckIcon } from "lucide-react";
import {
    CloudHostOnly,
    SubscriptionUpgradeButton,
} from "@/components/billing/subscription";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
    Dialog,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogPanel,
    DialogPopup,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { CrownFilledIcon } from "@/components/ui/icons";

export function InlinePaywallBanner() {
    return (
        <CloudHostOnly>
            <Alert className="grid-cols-[calc(var(--spacing)*10)_1fr_auto]">
                <Badge>PRO</Badge>
                <AlertTitle className="inline-flex items-center text-sm">
                    <T>Upgrade for full access to Cache and all integrations</T>
                    &nbsp;—&nbsp;
                    <SubscriptionUpgradeButton
                        className="p-0 underline"
                        size="sm"
                        variant="link"
                    >
                        <T>Get Pro</T>
                        <ArrowUpRight className="text-muted-foreground ml-auto inline-block size-4 shrink-0" />
                    </SubscriptionUpgradeButton>
                </AlertTitle>
            </Alert>
        </CloudHostOnly>
    );
}

interface BlockPaywallBannerProps {
    length: number;
}

export function BlockPaywallBanner({ length }: BlockPaywallBannerProps) {
    return (
        <CloudHostOnly>
            <aside className="sticky top-0 z-20 -mx-2 sm:-mx-4">
                <div className="bg-background rounded-b-lg px-6 pt-28 pb-10 shadow-xl/10 sm:px-10">
                    <div className="mx-auto flex max-w-2xl flex-col items-center justify-center gap-y-10 text-center">
                        <div className="flex flex-col items-center gap-y-5">
                            <h1 className="text-3xl font-semibold md:text-4xl">
                                <T>
                                    Access all <Var>{length}</Var> bookmarks.
                                </T>
                            </h1>
                            <T>
                                <p className="text-muted-foreground max-w-xl text-sm text-balance sm:text-base">
                                    Keep exploring the whole library, unlock
                                    full browsing &amp; pro features from{" "}
                                    <span className="text-foreground font-semibold">
                                        8€/month
                                    </span>{" "}
                                    — cancel anytime.
                                </p>
                            </T>
                            <div className="flex flex-col items-center gap-2">
                                <SubscriptionUpgradeButton
                                    billingFrequency="monthly"
                                    className="mx-auto w-fit rounded-full"
                                    size="xl"
                                >
                                    <T>Get Pro Monthly</T>
                                    <ArrowUpRight className="text-muted-foreground ml-auto inline-block size-4 shrink-0" />
                                </SubscriptionUpgradeButton>
                                <SubscriptionUpgradeButton
                                    billingFrequency="yearly"
                                    className="text-muted-foreground hover:text-foreground mx-auto w-fit text-sm underline underline-offset-2"
                                    size="sm"
                                    variant="link"
                                >
                                    <T>or save with yearly billing</T>
                                </SubscriptionUpgradeButton>
                            </div>
                        </div>
                    </div>
                </div>
            </aside>
        </CloudHostOnly>
    );
}

interface PaywallDialogProps
    extends React.ComponentProps<typeof DialogTrigger> {
    onOpenChange?: (open: boolean) => void;
    open?: boolean;
}

export function PaywallDialog({
    onOpenChange,
    open,
    ...props
}: PaywallDialogProps) {
    return (
        <Dialog onOpenChange={onOpenChange} open={open}>
            {props.render !== undefined || props.children !== undefined ? (
                <DialogTrigger {...props} />
            ) : null}
            <DialogPopup>
                <DialogPanel className="p-0!">
                    <DialogHeader>
                        <span className="bg-primary/10 text-primary flex size-12 items-center justify-center rounded-full">
                            <CrownFilledIcon aria-hidden className="size-6" />
                        </span>
                        <DialogTitle>Cache Pro</DialogTitle>
                        <DialogDescription>
                            <T>
                                Upgrade to enable automations that run on your
                                library on a schedule and automate your
                                day-to-day.
                            </T>
                        </DialogDescription>
                    </DialogHeader>
                    <ul className="flex flex-col gap-3 px-6 py-1">
                        <li className="flex items-center gap-2 text-sm">
                            <CheckIcon className="size-4" />
                            <span>
                                <T>Unlimited library entries</T>
                            </span>
                        </li>
                        <li className="flex items-center gap-2 text-sm">
                            <CheckIcon className="size-4" />
                            <span>
                                <T>Unlimited agentic automations</T>
                            </span>
                        </li>
                        <li className="flex items-center gap-2 text-sm">
                            <CheckIcon className="size-4" />
                            <span>
                                <T>Access to all integrations</T>
                            </span>
                        </li>
                        <li className="flex items-center gap-2 text-sm">
                            <CheckIcon className="size-4" />
                            <span>
                                <T>20x more AI usage</T>
                            </span>
                        </li>
                        <li className="flex items-center gap-2 text-sm">
                            <CheckIcon className="size-4" />
                            <span>
                                <T>Priority feedback channel</T>
                            </span>
                        </li>
                    </ul>
                </DialogPanel>
                <DialogFooter className="sm:flex-col-reverse">
                    <SubscriptionUpgradeButton
                        billingFrequency="yearly"
                        className="text-muted-foreground hover:text-foreground mx-auto w-fit text-sm underline underline-offset-2"
                        size="sm"
                        variant="link"
                    >
                        <T>Save with yearly billing</T>
                    </SubscriptionUpgradeButton>
                    <SubscriptionUpgradeButton
                        billingFrequency="monthly"
                        className="w-full"
                        size="lg"
                        variant="default"
                    >
                        <T>Get Cache Pro</T>
                    </SubscriptionUpgradeButton>
                </DialogFooter>
            </DialogPopup>
        </Dialog>
    );
}
