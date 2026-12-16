import { compareCodeUnitStrings } from "@/lib/common/array";
import { parseStandaloneUrl } from "@/lib/common/url";
import { INTEGRATION_DEFINITIONS } from "@/lib/integrations/registry";
import type { ArtifactKind } from "@/prisma/client/enums";

const integrationHostDefinitions = INTEGRATION_DEFINITIONS.flatMap(
    (integration) =>
        "hosts" in integration
            ? [
                  {
                      key: integration.id,
                      label: integration.label,
                      hosts: integration.hosts,
                  },
              ]
            : []
);
integrationHostDefinitions.sort((first, second) =>
    compareCodeUnitStrings(first.key, second.key)
);

export const HOST_DEFINITIONS = [
    ...integrationHostDefinitions,
    { key: "note", label: "Notes", hosts: [] },
    { key: "other", label: "Other links", hosts: [] },
] as const;

export const ARTIFACT_HOSTS = HOST_DEFINITIONS.map(({ key }) => key);

export type ArtifactHost = (typeof ARTIFACT_HOSTS)[number];

export const DEFAULT_HOST_PORT = { http: 80, https: 443 } as const;

const hostKeyByHostname = new Map<string, ArtifactHost>();
for (const { key, hosts } of HOST_DEFINITIONS) {
    for (const host of hosts) {
        hostKeyByHostname.set(host, key);
        hostKeyByHostname.set(`www.${host}`, key);
    }
}

export function getArtifactHost({
    kind,
    url,
}: {
    kind: ArtifactKind;
    url: string | null;
}): ArtifactHost {
    if (kind === "document") {
        return "note";
    }
    if (!url) {
        return "other";
    }

    const parsed = parseStandaloneUrl(url);
    if (!parsed) {
        return "other";
    }

    // WHATWG URL drops the scheme's default port, so any port that survives
    // parsing is a non-default port, which is a different site.
    if (parsed.port !== "") {
        return "other";
    }

    return hostKeyByHostname.get(parsed.hostname) ?? "other";
}

export function getHostLabel(host: ArtifactHost): string {
    return HOST_DEFINITIONS.find(({ key }) => key === host)?.label ?? host;
}
