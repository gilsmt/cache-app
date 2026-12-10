let navigationRevision = 0;

export function advanceThreadNavigationRevision(): void {
    navigationRevision += 1;
}

export function getThreadNavigationRevision(): number {
    return navigationRevision;
}
