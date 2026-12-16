import { MESSAGE_TYPES } from "@/lib/runtime";

const REQUEST_EVENT = "cache-request-yt-bootstrap";

function readYtCfg(key: string): unknown {
    try {
        const ytcfg = (
            window as Window & {
                ytcfg?: {
                    get?: (key: string) => unknown;
                    data_?: Record<string, unknown>;
                };
            }
        ).ytcfg;
        if (ytcfg && typeof ytcfg.get === "function") {
            return ytcfg.get(key);
        }
        if (ytcfg?.data_) {
            return ytcfg.data_[key];
        }
    } catch {
        return null;
    }
    return null;
}

function publishBootstrap(): void {
    try {
        const initialData = (window as Window & { ytInitialData?: unknown })
            .ytInitialData;
        window.postMessage(
            {
                payload: {
                    apiKey: readYtCfg("INNERTUBE_API_KEY") || null,
                    clientName:
                        readYtCfg("INNERTUBE_CONTEXT_CLIENT_NAME") || null,
                    clientVersion:
                        readYtCfg("INNERTUBE_CONTEXT_CLIENT_VERSION") || null,
                    context: readYtCfg("INNERTUBE_CONTEXT") || null,
                    initialData: initialData || null,
                },
                type: MESSAGE_TYPES.CACHE_YT_BOOTSTRAP,
            },
            window.location.origin
        );
    } catch {
        window.postMessage(
            {
                payload: null,
                type: MESSAGE_TYPES.CACHE_YT_BOOTSTRAP,
            },
            window.location.origin
        );
    }
}

document.documentElement.addEventListener(REQUEST_EVENT, publishBootstrap);
