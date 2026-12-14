"use client";

import { Progress as ProgressPrimitive } from "@base-ui/react/progress";
import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { cn } from "cn";
import { useGT } from "gt-next";
import { Pause, Play, Square, Volume2 } from "lucide-react";
import * as React from "react";
import {
    formatSpeechDuration,
    getNextSpeechRate,
    useSpeechSynthesis,
} from "@/components/hooks/use-speech-synthesis";
import type { ButtonProps } from "@/components/ui/button";
import { Button } from "@/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "@/components/ui/popover";
import { ProgressIndicator, ProgressTrack } from "@/components/ui/progress";

export interface ReadAloudButtonProps
    extends Omit<ButtonProps, "children" | "onClick" | "value"> {
    align?: React.ComponentProps<typeof PopoverPopup>["align"];
    getSpeechText?: (value: string) => string;
    label?: string;
    side?: React.ComponentProps<typeof PopoverPopup>["side"];
    value: string;
}

export function ReadAloudButton({
    value,
    getSpeechText,
    label,
    align = "start",
    side,
    disabled,
    size = "icon-xs",
    variant = "ghost",
    ...buttonProps
}: ReadAloudButtonProps) {
    const gt = useGT();
    const {
        elapsedSeconds,
        estimatedDurationSeconds,
        isPaused,
        isSpeaking,
        isSupported,
        pause,
        progressPercent,
        rate,
        resume,
        setRate,
        speak,
        spokenWordIndex,
        status,
        stop,
        words,
    } = useSpeechSynthesis();
    const [openForValue, setOpenForValue] = React.useState<string | null>(null);
    const spokenValueRef = React.useRef<string | null>(null);
    const transcriptRef = React.useRef<HTMLParagraphElement | null>(null);
    const isOpen = openForValue === value;
    const isActive = isSpeaking || isPaused;

    React.useEffect(() => {
        if (
            spokenValueRef.current !== null &&
            spokenValueRef.current !== value
        ) {
            stop();
            spokenValueRef.current = null;
        }
    }, [value, stop]);

    React.useEffect(() => {
        if (!isSpeaking || spokenWordIndex < 0) {
            return;
        }
        const activeWord =
            transcriptRef.current?.children.item(spokenWordIndex);
        if (!activeWord || typeof activeWord.scrollIntoView !== "function") {
            return;
        }
        const prefersReducedMotion =
            globalThis.window.matchMedia?.("(prefers-reduced-motion: reduce)")
                ?.matches ?? false;
        activeWord.scrollIntoView({
            behavior: prefersReducedMotion ? "auto" : "smooth",
            block: "nearest",
        });
    }, [isSpeaking, spokenWordIndex]);

    const startSpeakingValue = useStableCallback((): boolean => {
        const speakableText = (
            getSpeechText ? getSpeechText(value) : value
        ).trim();
        if (speakableText.length === 0) {
            return false;
        }
        spokenValueRef.current = value;
        speak(speakableText);
        return true;
    });

    const handleOpenChange = useStableCallback((nextOpen: boolean) => {
        if (!nextOpen) {
            setOpenForValue(null);
            return;
        }
        if (status === "idle" && !startSpeakingValue()) {
            return;
        }
        setOpenForValue(value);
    });

    const handleTogglePlayback = useStableCallback(() => {
        if (status === "playing") {
            pause();
            return;
        }
        if (status === "paused") {
            resume();
            return;
        }
        startSpeakingValue();
    });

    const handleRateChange = useStableCallback(() => {
        setRate(getNextSpeechRate(rate));
    });

    const handleStop = useStableCallback(() => {
        stop();
        spokenValueRef.current = null;
        setOpenForValue(null);
    });

    if (!isSupported) {
        return null;
    }

    const triggerLabel = isActive
        ? gt("Read aloud controls")
        : (label ?? gt("Read aloud"));

    let toggleLabel = gt("Play");
    if (isSpeaking) {
        toggleLabel = gt("Pause reading");
    } else if (isPaused) {
        toggleLabel = gt("Resume reading");
    }

    const elapsed = formatSpeechDuration(elapsedSeconds);
    const duration = formatSpeechDuration(estimatedDurationSeconds);

    return (
        <Popover onOpenChange={handleOpenChange} open={isOpen}>
            <PopoverTrigger
                render={
                    <Button
                        type="button"
                        {...buttonProps}
                        aria-label={triggerLabel}
                        disabled={disabled || value.trim().length === 0}
                        size={size}
                        title={triggerLabel}
                        variant={variant}
                    />
                }
            >
                {isPaused ? (
                    <Pause aria-hidden className="text-foreground size-3.5" />
                ) : (
                    <Volume2
                        aria-hidden
                        className={cn(
                            "size-3.5",
                            isSpeaking ? "text-info" : "text-muted-foreground"
                        )}
                    />
                )}
            </PopoverTrigger>
            <PopoverPopup
                align={align}
                aria-label={gt("Read aloud controls")}
                className="w-80 max-w-sm p-3.5"
                side={side}
            >
                <div
                    className="flex w-full flex-col gap-3"
                    data-slot="read-aloud"
                >
                    {words.length > 0 ? (
                        <p
                            className="max-h-44 overflow-y-auto pr-1 text-[13.5px] leading-relaxed"
                            ref={transcriptRef}
                        >
                            {words.map((word, index) => {
                                const isSpoken = index < spokenWordIndex;
                                const isCurrent =
                                    isActive && index === spokenWordIndex;
                                let wordToneClassName = "text-foreground/75";
                                if (isSpoken) {
                                    wordToneClassName = "text-muted-foreground";
                                } else if (isCurrent) {
                                    wordToneClassName =
                                        "bg-info/15 text-foreground -mx-0.5 rounded-xs px-0.5";
                                }

                                return (
                                    <span
                                        className={cn(
                                            "transition-colors duration-200 motion-reduce:transition-none",
                                            wordToneClassName
                                        )}
                                        // biome-ignore lint/suspicious/noArrayIndexKey: Word positions are fixed for a given utterance and words may repeat.
                                        key={`${index}:${word}`}
                                    >
                                        {word}
                                        {index < words.length - 1 ? " " : ""}
                                    </span>
                                );
                            })}
                        </p>
                    ) : null}

                    <div className="flex items-center gap-2">
                        <Button
                            aria-label={toggleLabel}
                            className="size-8 shrink-0 rounded-full sm:size-7"
                            onClick={handleTogglePlayback}
                            size="icon-sm"
                            title={toggleLabel}
                            type="button"
                            variant="secondary"
                        >
                            {isSpeaking ? (
                                <Pause aria-hidden className="size-3.5" />
                            ) : (
                                <Play
                                    aria-hidden
                                    className="size-3.5 translate-x-px"
                                />
                            )}
                        </Button>

                        <ProgressPrimitive.Root
                            aria-label={gt("Read aloud progress")}
                            aria-valuetext={gt("{elapsed} of {duration}", {
                                duration,
                                elapsed,
                            })}
                            className="flex min-w-0 flex-1 items-center"
                            data-slot="read-aloud-progress"
                            max={100}
                            min={0}
                            value={progressPercent}
                        >
                            <ProgressTrack className="bg-foreground/[0.08] inset-ring-border h-[3px] w-full overflow-hidden rounded-full inset-ring forced-colors:outline">
                                <ProgressIndicator className="bg-info h-full rounded-full transition-[width] duration-200 ease-linear forced-color-adjust-none motion-reduce:transition-none" />
                            </ProgressTrack>
                        </ProgressPrimitive.Root>

                        <span className="text-muted-foreground shrink-0 font-mono text-[11px] tracking-tight tabular-nums">
                            {`${elapsed} / ${duration}`}
                        </span>

                        <Button
                            aria-label={gt(
                                "Playback speed, currently {rate} times",
                                { rate }
                            )}
                            className="text-muted-foreground hover:text-foreground shrink-0 rounded-full px-2 font-mono text-[11px] tracking-tight tabular-nums"
                            onClick={handleRateChange}
                            size="xs"
                            type="button"
                            variant="secondary"
                        >
                            {`${rate}×`}
                        </Button>

                        <Button
                            aria-label={gt("Stop reading")}
                            className="text-muted-foreground hover:text-foreground shrink-0 rounded-full"
                            onClick={handleStop}
                            size="icon-xs"
                            title={gt("Stop reading")}
                            type="button"
                            variant="ghost"
                        >
                            <Square
                                aria-hidden
                                className="size-3 fill-current"
                            />
                        </Button>
                    </div>
                </div>
            </PopoverPopup>
        </Popover>
    );
}
