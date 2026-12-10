import type { UIMessage, UIMessageChunk } from "ai";
import { DefaultChatTransport } from "ai";

export const INCOMPLETE_THREAD_STREAM_ERROR = "IncompleteThreadStreamError";

export class ThreadChatTransport extends DefaultChatTransport<UIMessage> {
    protected override processResponseStream(
        stream: ReadableStream<Uint8Array>
    ): ReadableStream<UIMessageChunk> {
        let hasTerminalChunk = false;
        return super.processResponseStream(stream).pipeThrough(
            new TransformStream<UIMessageChunk, UIMessageChunk>({
                transform(chunk, controller) {
                    if (chunk.type === "finish" || chunk.type === "error") {
                        hasTerminalChunk = true;
                    }
                    controller.enqueue(chunk);
                },
                flush() {
                    if (!hasTerminalChunk) {
                        const error = new Error(
                            "Thread response closed without a terminal chunk."
                        );
                        error.name = INCOMPLETE_THREAD_STREAM_ERROR;
                        throw error;
                    }
                },
            })
        );
    }
}
