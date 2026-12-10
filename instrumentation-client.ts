import { advanceThreadNavigationRevision } from "@/lib/session/threads/navigation";

export function onRouterTransitionStart() {
    advanceThreadNavigationRevision();
}
