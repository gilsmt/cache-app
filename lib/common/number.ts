export function clamp(
    value: number,
    min: number = Number.MIN_SAFE_INTEGER,
    max: number = Number.MAX_SAFE_INTEGER
): number {
    return Math.max(min, Math.min(value, max));
}

export function formatPercent(value: number, locale: string): string {
    const formatter = new Intl.NumberFormat(locale, {
        maximumFractionDigits: 0,
        style: "percent",
    });
    if (value > 0 && value < 1) {
        // Keep the "<1" guard (Intl would render 0.4% as "0%") with the
        // locale's own percent suffix ("%" vs " %").
        const percentSuffix = formatter.format(1 / 100).replace(/[\d]/gu, "");
        return `<1${percentSuffix}`;
    }
    return formatter.format(value / 100);
}

export function formatSharePercent(
    value: number,
    total: number,
    locale: string
): string {
    if (total <= 0) {
        return formatPercent(0, locale);
    }
    return formatPercent((value / total) * 100, locale);
}
