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
    first.key.localeCompare(second.key)
);

export const HOST_DEFINITIONS = [
    ...integrationHostDefinitions,
    { key: "note", label: "Notes", hosts: [] },
    { key: "other", label: "Other links", hosts: [] },
] as const;

export const ARTIFACT_HOSTS = HOST_DEFINITIONS.map(({ key }) => key);

export type ArtifactHost = (typeof ARTIFACT_HOSTS)[number];

export const DEFAULT_HOST_PORT = { http: 80, https: 443 } as const;

const HOST_AUTHORITY_PATTERN =
    /^(https?):\/\/([^/:?#]+)(?::([0-9]+))?(?:[/?#]|$)/iu;
const BARE_AUTHORITY_PATTERN = /^[^/:?#]+$/u;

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

    const match = HOST_AUTHORITY_PATTERN.exec(url);
    if (!match) {
        return BARE_AUTHORITY_PATTERN.test(url)
            ? (hostKeyByHostname.get(url.toLowerCase()) ?? "other")
            : "other";
    }

    const [, scheme, host, port] = match;
    const defaultPort =
        scheme.toLowerCase() === "https"
            ? DEFAULT_HOST_PORT.https
            : DEFAULT_HOST_PORT.http;

    if (port !== undefined && Number(port) !== defaultPort) {
        return "other";
    }

    return hostKeyByHostname.get(host.toLowerCase()) ?? "other";
}

export function getHostLabel(host: ArtifactHost): string {
    return HOST_DEFINITIONS.find(({ key }) => key === host)?.label ?? host;
}
