import { useStableCallback } from "@base-ui/utils/useStableCallback";
import * as React from "react";
import { canUseDOM } from "@/lib/common/dom";
import { createLogger } from "@/lib/common/logs/console/logger";
import { clamp } from "@/lib/common/number";

const SPEECH_CHUNK_MAX_LENGTH = 220;
const SENTENCE_TERMINATOR_PATTERN = /[.!?;:]$/u;
const WHITESPACE_PATTERN = /\s+/gu;
const ESTIMATED_WORDS_PER_MINUTE = 165;
const SPEECH_RATE_STORAGE_KEY = "cache:speech-rate";

const SPEECH_RATES = [0.75, 1, 1.25, 1.5, 2] as const;

export type SpeechRate = (typeof SPEECH_RATES)[number];

const DEFAULT_SPEECH_RATE: SpeechRate = 1;

type SpeechSynthesisStatus = "idle" | "playing" | "paused";

interface SpeechChunk {
    endWordIndex: number;
    startWordIndex: number;
    text: string;
    wordCharOffsets: readonly number[];
}

interface UseSpeechSynthesisResult {
    elapsedSeconds: number;
    estimatedDurationSeconds: number;
    isPaused: boolean;
    isSpeaking: boolean;
    isSupported: boolean;
    pause: () => void;
    progressPercent: number;
    rate: SpeechRate;
    resume: () => void;
    setRate: (rate: SpeechRate) => void;
    speak: (text: string) => void;
    spokenWordIndex: number;
    status: SpeechSynthesisStatus;
    stop: () => void;
    words: readonly string[];
}

const log = createLogger("speech:synthesis");

function getSpeechSynthesis(): SpeechSynthesis | null {
    if (
        !(
            canUseDOM &&
            "speechSynthesis" in globalThis.window &&
            "SpeechSynthesisUtterance" in globalThis.window
        )
    ) {
        return null;
    }
    return globalThis.window.speechSynthesis;
}

function parseSpeechRate(raw: string | null): SpeechRate | null {
    if (raw === null) {
        return null;
    }
    const parsed = Number(raw);
    return SPEECH_RATES.find((candidate) => candidate === parsed) ?? null;
}

function readStoredSpeechRate(): SpeechRate | null {
    if (!canUseDOM) {
        return null;
    }
    try {
        return parseSpeechRate(
            globalThis.window.localStorage.getItem(SPEECH_RATE_STORAGE_KEY)
        );
    } catch {
        return null;
    }
}

function writeStoredSpeechRate(rate: SpeechRate): void {
    if (!canUseDOM) {
        return;
    }
    try {
        globalThis.window.localStorage.setItem(
            SPEECH_RATE_STORAGE_KEY,
            String(rate)
        );
    } catch {
        // Ignore restricted storage environments.
    }
}

function createWordRangeChunk(
    words: readonly string[],
    startWordIndex: number,
    endWordIndex: number
): SpeechChunk {
    const wordCharOffsets: number[] = [];
    const parts: string[] = [];
    let offset = 0;

    for (let i = startWordIndex; i < endWordIndex; i += 1) {
        const word = words[i];
        if (word === undefined) {
            continue;
        }
        wordCharOffsets.push(offset);
        parts.push(word);
        offset += word.length + 1;
    }

    return {
        endWordIndex,
        startWordIndex,
        text: parts.join(" "),
        wordCharOffsets,
    };
}

export function getNextSpeechRate(current: SpeechRate): SpeechRate {
    const index = SPEECH_RATES.indexOf(current);
    return (
        SPEECH_RATES[(index + 1) % SPEECH_RATES.length] ?? DEFAULT_SPEECH_RATE
    );
}

function splitTextIntoSpeechWords(value: string): string[] {
    const normalizedText = value.replace(WHITESPACE_PATTERN, " ").trim();
    if (normalizedText === "") {
        return [];
    }
    return normalizedText.split(" ");
}

function buildSpeechChunks(
    words: readonly string[],
    fromWordIndex = 0
): SpeechChunk[] {
    const start = Math.max(0, Math.floor(fromWordIndex));
    if (words.length === 0 || start >= words.length) {
        return [];
    }

    const chunks: SpeechChunk[] = [];
    let chunkStart = -1;
    let chunkEnd = -1;
    let chunkLength = 0;

    const flushChunk = () => {
        if (chunkStart !== -1 && chunkEnd > chunkStart) {
            chunks.push(createWordRangeChunk(words, chunkStart, chunkEnd));
        }
        chunkStart = -1;
        chunkEnd = -1;
        chunkLength = 0;
    };

    const appendWords = (rangeStart: number, rangeEnd: number) => {
        for (let i = rangeStart; i < rangeEnd; i += 1) {
            const word = words[i];
            if (word === undefined) {
                continue;
            }
            if (word.length > SPEECH_CHUNK_MAX_LENGTH) {
                flushChunk();
                for (
                    let offset = 0;
                    offset < word.length;
                    offset += SPEECH_CHUNK_MAX_LENGTH
                ) {
                    chunks.push({
                        endWordIndex: i + 1,
                        startWordIndex: i,
                        text: word.slice(
                            offset,
                            offset + SPEECH_CHUNK_MAX_LENGTH
                        ),
                        wordCharOffsets: [0],
                    });
                }
                continue;
            }
            const nextLength =
                chunkStart === -1 ? word.length : chunkLength + 1 + word.length;
            if (nextLength > SPEECH_CHUNK_MAX_LENGTH) {
                flushChunk();
                chunkStart = i;
                chunkEnd = i + 1;
                chunkLength = word.length;
            } else {
                if (chunkStart === -1) {
                    chunkStart = i;
                }
                chunkEnd = i + 1;
                chunkLength = nextLength;
            }
        }
    };

    let sentenceStart = start;
    while (sentenceStart < words.length) {
        let sentenceEnd = sentenceStart;
        let sentenceLength = 0;

        while (sentenceEnd < words.length) {
            const word = words[sentenceEnd];
            sentenceEnd += 1;
            if (word === undefined) {
                continue;
            }
            sentenceLength +=
                sentenceLength === 0 ? word.length : 1 + word.length;
            if (SENTENCE_TERMINATOR_PATTERN.test(word)) {
                break;
            }
        }

        const candidateLength =
            chunkStart === -1
                ? sentenceLength
                : chunkLength + 1 + sentenceLength;
        if (candidateLength <= SPEECH_CHUNK_MAX_LENGTH) {
            if (chunkStart === -1) {
                chunkStart = sentenceStart;
            }
            chunkEnd = sentenceEnd;
            chunkLength = candidateLength;
        } else {
            flushChunk();
            appendWords(sentenceStart, sentenceEnd);
        }

        sentenceStart = sentenceEnd;
    }

    flushChunk();
    return chunks;
}

function resolveWordIndexFromCharOffset(
    chunk: SpeechChunk,
    charIndex: number
): number {
    const offsets = chunk.wordCharOffsets;
    if (offsets.length === 0) {
        return chunk.startWordIndex;
    }
    let matchedOffsetIndex = 0;
    for (let i = 1; i < offsets.length; i += 1) {
        const offset = offsets[i];
        if (offset !== undefined && offset <= charIndex) {
            matchedOffsetIndex = i;
        } else {
            break;
        }
    }
    return chunk.startWordIndex + matchedOffsetIndex;
}

function estimateSpeechDurationSeconds(
    wordCount: number,
    rate: number
): number {
    if (wordCount <= 0 || rate <= 0) {
        return 0;
    }
    return Math.max(
        1,
        Math.round((wordCount / (ESTIMATED_WORDS_PER_MINUTE * rate)) * 60)
    );
}

export function formatSpeechDuration(totalSeconds: number): string {
    const safeSeconds = Math.max(0, Math.floor(totalSeconds));
    const hours = Math.floor(safeSeconds / 3600);
    const minutes = Math.floor((safeSeconds % 3600) / 60);
    const seconds = safeSeconds % 60;
    const paddedSeconds = String(seconds).padStart(2, "0");
    if (hours > 0) {
        return `${hours}:${String(minutes).padStart(2, "0")}:${paddedSeconds}`;
    }
    return `${minutes}:${paddedSeconds}`;
}

function getSpeechProgressPercent(
    spokenWordIndex: number,
    totalWords: number
): number {
    if (totalWords <= 0) {
        return 0;
    }
    const rawPercent = clamp((spokenWordIndex / totalWords) * 100, 0, 100);
    return Math.round(rawPercent * 10) / 10;
}

export function useSpeechSynthesis(): UseSpeechSynthesisResult {
    const [isSupported, setIsSupported] = React.useState(false);
    const [status, setStatus] = React.useState<SpeechSynthesisStatus>("idle");
    const [words, setWords] = React.useState<readonly string[]>([]);
    const [spokenWordIndex, setSpokenWordIndex] = React.useState(0);
    const [rate, setRateState] =
        React.useState<SpeechRate>(DEFAULT_SPEECH_RATE);

    const generationRef = React.useRef(0);
    const statusRef = React.useRef<SpeechSynthesisStatus>("idle");
    const wordsRef = React.useRef<readonly string[]>([]);
    const spokenWordIndexRef = React.useRef(0);
    const rateRef = React.useRef<SpeechRate>(DEFAULT_SPEECH_RATE);

    React.useEffect(() => {
        setIsSupported(getSpeechSynthesis() !== null);
        const storedRate = readStoredSpeechRate();
        if (storedRate !== null) {
            rateRef.current = storedRate;
            setRateState(storedRate);
        }
        return () => {
            generationRef.current += 1;
            if (statusRef.current === "playing") {
                getSpeechSynthesis()?.cancel();
            }
        };
    }, []);

    const startPlaybackFromWord = useStableCallback(
        (
            targetWords: readonly string[],
            fromWordIndex: number,
            activeRate: SpeechRate
        ) => {
            const synthesis = getSpeechSynthesis();
            if (synthesis === null || targetWords.length === 0) {
                return;
            }

            const chunks = buildSpeechChunks(targetWords, fromWordIndex);
            if (chunks.length === 0) {
                return;
            }

            const generation = generationRef.current + 1;
            generationRef.current = generation;

            // Clear queued utterances so responses never stack behind each other.
            synthesis.cancel();

            statusRef.current = "playing";
            spokenWordIndexRef.current = fromWordIndex;
            setStatus("playing");
            setSpokenWordIndex(fromWordIndex);

            // Small utterances speak reliably everywhere. Long utterances stall
            // partway on Chrome, so chain short chunks through onend instead.
            const speakChunkAtIndex = (index: number): void => {
                if (generationRef.current !== generation) {
                    return;
                }
                const chunk = chunks[index];
                if (chunk === undefined) {
                    return;
                }

                spokenWordIndexRef.current = chunk.startWordIndex;
                setSpokenWordIndex(chunk.startWordIndex);

                const utterance =
                    new globalThis.window.SpeechSynthesisUtterance(chunk.text);
                utterance.lang = globalThis.window.navigator.language;
                utterance.rate = activeRate;

                utterance.onboundary = (event) => {
                    if (
                        generationRef.current !== generation ||
                        event.name !== "word"
                    ) {
                        return;
                    }
                    const nextWord = resolveWordIndexFromCharOffset(
                        chunk,
                        event.charIndex
                    );
                    spokenWordIndexRef.current = nextWord;
                    setSpokenWordIndex(nextWord);
                };

                utterance.onend = () => {
                    if (generationRef.current !== generation) {
                        return;
                    }
                    if (index + 1 < chunks.length) {
                        speakChunkAtIndex(index + 1);
                        return;
                    }
                    statusRef.current = "idle";
                    spokenWordIndexRef.current = targetWords.length;
                    setSpokenWordIndex(targetWords.length);
                    setStatus("idle");
                };

                utterance.onerror = (event) => {
                    if (generationRef.current !== generation) {
                        return;
                    }
                    generationRef.current += 1;
                    statusRef.current = "idle";
                    spokenWordIndexRef.current = 0;
                    setSpokenWordIndex(0);
                    setStatus("idle");
                    if (
                        event.error === "interrupted" ||
                        event.error === "canceled"
                    ) {
                        return;
                    }
                    getSpeechSynthesis()?.cancel();
                    log.error("Speech synthesis playback failed", event.error, {
                        chunkIndex: index,
                    });
                };

                synthesis.speak(utterance);
            };

            speakChunkAtIndex(0);
        }
    );

    const stop = useStableCallback(() => {
        generationRef.current += 1;
        if (statusRef.current === "playing") {
            getSpeechSynthesis()?.cancel();
        }
        statusRef.current = "idle";
        spokenWordIndexRef.current = 0;
        setSpokenWordIndex(0);
        setStatus("idle");
    });

    const pause = useStableCallback(() => {
        if (statusRef.current !== "playing") {
            return;
        }
        generationRef.current += 1;
        getSpeechSynthesis()?.cancel();
        statusRef.current = "paused";
        setStatus("paused");
    });

    const resume = useStableCallback(() => {
        if (statusRef.current !== "paused") {
            return;
        }
        const nextWordIndex =
            spokenWordIndexRef.current >= wordsRef.current.length
                ? 0
                : spokenWordIndexRef.current;
        startPlaybackFromWord(wordsRef.current, nextWordIndex, rateRef.current);
    });

    const speak = useStableCallback((text: string) => {
        const nextWords = splitTextIntoSpeechWords(text);
        if (nextWords.length === 0 || getSpeechSynthesis() === null) {
            return;
        }
        const storedRate = readStoredSpeechRate();
        const activeRate = storedRate ?? rateRef.current;
        if (activeRate !== rateRef.current) {
            rateRef.current = activeRate;
            setRateState(activeRate);
        }
        wordsRef.current = nextWords;
        setWords(nextWords);
        startPlaybackFromWord(nextWords, 0, activeRate);
    });

    const setRate = useStableCallback((nextRate: SpeechRate) => {
        if (rateRef.current === nextRate) {
            return;
        }
        rateRef.current = nextRate;
        setRateState(nextRate);
        writeStoredSpeechRate(nextRate);
        if (statusRef.current === "playing") {
            const nextWordIndex =
                spokenWordIndexRef.current >= wordsRef.current.length
                    ? 0
                    : spokenWordIndexRef.current;
            startPlaybackFromWord(wordsRef.current, nextWordIndex, nextRate);
        }
    });

    const estimatedDurationSeconds = estimateSpeechDurationSeconds(
        words.length,
        rate
    );
    const elapsedSeconds =
        words.length === 0
            ? 0
            : Math.min(
                  estimatedDurationSeconds,
                  Math.round(
                      (spokenWordIndex / words.length) *
                          estimatedDurationSeconds
                  )
              );
    const progressPercent = getSpeechProgressPercent(
        spokenWordIndex,
        words.length
    );

    return {
        elapsedSeconds,
        estimatedDurationSeconds,
        isPaused: status === "paused",
        isSpeaking: status === "playing",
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
    };
}
