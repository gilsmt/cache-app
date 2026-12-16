"use client";

import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { T, useGT } from "gt-next";
import { useLocalizeHref } from "gt-next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
    Dialog,
    DialogClose,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogPanel,
    DialogPopup,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { ErrorMessage } from "@/components/ui/error-message";
import { deleteAccountAction } from "@/lib/accounts/actions";
import { authClient } from "@/lib/auth/client";
import { createLogger } from "@/lib/common/logs/console/logger";

const log = createLogger("accounts:delete-account-dialog");

async function signOutDeletedAccount() {
    // Best effort: the account is already deleted, so sign-out failure must not block the redirect.
    try {
        const signOutResult = await authClient.signOut();

        if (signOutResult?.error) {
            log.error("signOut after account deletion failed", {
                code: signOutResult.error.code,
                status: signOutResult.error.status,
            });
        }
    } catch (error) {
        log.error("signOut after account deletion failed (network)", error);
    }
}

export function AccountDeleteDialogTrigger(
    props: React.ComponentProps<typeof DialogTrigger>
) {
    const gt = useGT();
    const router = useRouter();
    const localizeHref = useLocalizeHref();
    const confirmCheckboxId = React.useId();
    const [isOpen, setIsOpen] = React.useState(false);
    const [isConfirmed, setIsConfirmed] = React.useState(false);
    const [isPending, startTransition] = React.useTransition();
    const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
    const deleteSubmissionPendingRef = React.useRef(false);

    const handleConfirm = useStableCallback(() => {
        if (!isConfirmed || deleteSubmissionPendingRef.current) {
            return;
        }
        setErrorMessage(null);
        deleteSubmissionPendingRef.current = true;

        startTransition(async () => {
            try {
                const result = await deleteAccountAction();

                if (result.status === "error") {
                    setErrorMessage(result.message);
                    return;
                }

                await signOutDeletedAccount();
                router.push(localizeHref(result.redirect ?? "/signout"));
            } catch (error) {
                log.error("deleteAccountAction failed", error);
                setErrorMessage(
                    gt("We couldn't delete your account. Try again.")
                );
            } finally {
                deleteSubmissionPendingRef.current = false;
            }
        });
    });

    const handleOpenChange = useStableCallback((nextOpen: boolean) => {
        if (nextOpen || !deleteSubmissionPendingRef.current) {
            setIsOpen(nextOpen);
            if (!nextOpen) {
                setIsConfirmed(false);
                setErrorMessage(null);
            }
        }
    });

    return (
        <Dialog onOpenChange={handleOpenChange} open={isOpen}>
            <DialogTrigger {...props} />
            <DialogPopup aria-busy={isPending || undefined}>
                <DialogHeader>
                    <DialogTitle>
                        <T context="Delete account dialog title">
                            Delete account?
                        </T>
                    </DialogTitle>
                    <DialogDescription>
                        <T context="Delete account dialog description">
                            This cancels any active subscription and permanently
                            deletes the library, collections, and account data.
                            This cannot be undone.
                        </T>
                    </DialogDescription>
                </DialogHeader>
                <DialogPanel>
                    <label
                        className="text-foreground flex cursor-pointer items-center gap-2.5 text-sm leading-snug select-none has-data-disabled:cursor-not-allowed has-data-disabled:opacity-64"
                        htmlFor={confirmCheckboxId}
                    >
                        <Checkbox
                            checked={isConfirmed}
                            disabled={isPending}
                            id={confirmCheckboxId}
                            onCheckedChange={setIsConfirmed}
                        />
                        <span>
                            <T context="Delete account confirmation checkbox label">
                                I acknowledge that this permanently deletes my
                                account and want to proceed.
                            </T>
                        </span>
                    </label>
                </DialogPanel>
                <DialogFooter>
                    <DialogClose
                        disabled={isPending}
                        render={<Button variant="ghost" />}
                    >
                        <T context="Cancel button">Cancel</T>
                    </DialogClose>
                    <Button
                        disabled={!isConfirmed}
                        isLoading={isPending}
                        onClick={handleConfirm}
                        variant="destructive"
                    >
                        <T context="Confirm delete account button">
                            Delete account
                        </T>
                    </Button>
                </DialogFooter>
                <ErrorMessage className="px-6 pb-6">
                    {errorMessage}
                </ErrorMessage>
            </DialogPopup>
        </Dialog>
    );
}
