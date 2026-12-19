import { isProduction } from "@/lib/common/environment";

export function TailwindIndicator() {
    if (isProduction) {
        return null;
    }

    return (
        <div
            aria-hidden="true"
            className="bg-popover text-foreground pointer-events-none fixed inset-s-1 bottom-1 z-50 flex size-7 items-center justify-center rounded-lg font-mono text-xs text-nowrap select-none print:hidden"
        >
            <div className="block sm:hidden">xs</div>
            <div className="hidden sm:block md:hidden">sm</div>
            <div className="hidden md:block lg:hidden">md</div>
            <div className="hidden lg:block xl:hidden">lg</div>
            <div className="hidden xl:block 2xl:hidden">xl</div>
            <div className="hidden 2xl:block">2xl</div>
        </div>
    );
}
