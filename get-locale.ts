import { locale } from "next/root-params";
import config from "./gt.config.json" with { type: "json" };

export default async function getLocale() {
    const current = await locale();
    return current || config.defaultLocale;
}
