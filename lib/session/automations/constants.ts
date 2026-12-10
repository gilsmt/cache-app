import type {
    AutomationCadence,
    AutomationTemplateKey,
} from "@/prisma/client/enums";

export const AUTOMATION_DUE_BATCH_LIMIT = 10;
export const AUTOMATION_INSPECTED_ITEM_COUNT_MAX = 120;
export const AUTOMATION_ITEM_PAGE_LIMIT_DEFAULT = 20;
export const AUTOMATION_ITEM_PAGE_LIMIT_MAX = 50;
export const AUTOMATION_LEASE_DURATION_MS = 10 * 60 * 1000;
export const AUTOMATION_RUNNING_TIMEOUT_MS = 45 * 60 * 1000;
export const AUTOMATION_TEXT_PREVIEW_LENGTH_MAX = 1200;

export interface AutomationTemplateDefinition {
    defaultCadence: AutomationCadence;
    prompt: string;
    summary: string;
    title: string;
}

export interface AutomationTemplate extends AutomationTemplateDefinition {
    templateKey: AutomationTemplateKey;
}

// First-party automation templates available to every user. The catalog is the
// source of truth for suggestions; an Automation row exists only after the user
// adds a template or creates a custom automation. Smart collections is
// intentionally not here: it is a per-user library preference backed by the
// event-driven classifier, not a scheduled automation.
export const AUTOMATION_TEMPLATE_DEFINITIONS = {
    collection_brief: {
        defaultCadence: "weekly",
        prompt: "Write a private briefing for someone new to this collection. If the run covers the whole library, choose one collection with a coherent topic from the saves you inspected and name it. Open with what the collection is useful for, then explain up to 3 supported themes and point to up to 5 good starting items, with one reason for each. Paraphrase private notes; omit sensitive details. Name one genuine gap if it would help. If there are only a few related saves, give a short starter shortlist instead of stretching them into themes.",
        summary:
            "A starting guide to one collection: its purpose, themes, and best first reads.",
        title: "Collection Brief",
    },
    collection_health: {
        defaultCadence: "monthly",
        prompt: "Review collection hygiene in the saves you can inspect. Identify up to 3 concrete cases where an item seems better suited to another collection already seen in the sample or where two observed collection names appear to overlap. Explain each suggestion using item evidence and note when a filing choice may be intentional. If scoped to one collection, check only the fit of its items; don't assume you know what else is filed elsewhere. Finish with one low-risk cleanup to consider if supported. Never claim a collection is empty, abandoned, or inactive from a sample; don't move or delete anything.",
        summary:
            "Spot possible filing mismatches and overlapping collections without changing your library.",
        title: "Collection Health",
    },
    daily_digest: {
        defaultCadence: "daily",
        prompt: "Look at saves added in the 24 hours before the scheduled run time, using saved time rather than publication time. Start with the one save most worth opening, if any, and say why. Add up to 3 other useful saves; group overlapping items and use a title and one sentence per entry. Use captions or note previews as evidence, not guesses about the underlying page. Suggest one practical next step only if a save supports it. If there were no recent saves in the inspected data, say so in one line; if there were saves but no clear priorities, don't force a ranking.",
        summary:
            "A quick look at the last 24 hours of saves, led by what to open first.",
        title: "Daily Digest",
    },
    decision_memo: {
        defaultCadence: "monthly",
        prompt: "Find one decision that the inspected saves actually support. Prefer the selected collection, or a coherent group of related saves if the run covers the library. State the decision, the viable options found, and up to 3 criteria the sources explicitly support or that you label as suggested. Compare the options in a small table; mark missing evidence as unknown. Cite the saves behind the comparison. Recommend an option only if the evidence supports it; otherwise name the one fact to check first. Do not invent a decision, option, preference, or price.",
        summary:
            "Compare saved options, see where the evidence is thin, and decide what to check next.",
        title: "Decision Memo",
    },
    duplicate_radar: {
        defaultCadence: "monthly",
        prompt: "Find up to 4 groups of saved links that appear to point to the same underlying article, tool, or resource, including mirrors and reposts at different URLs. Use distinctive matching captions, hosts, and URL evidence together; don't call two items duplicates just because they cover the same topic. Keep different editions, translations, or substantive updates separate when the evidence indicates a difference. For each group, link the actual saves, explain why they may be redundant, and suggest a reference copy if there is a good reason, noting useful annotations to preserve. Ask the reader to verify before removing anything. No external browsing or changes. If no convincing groups appear, say so for the inspected sample.",
        summary:
            "Find possible repeat saves, including mirrors and reposts, and see which copy to verify first.",
        title: "Duplicate Radar",
    },
    expiring_soon: {
        defaultCadence: "weekly",
        prompt: "Find explicit deadlines in saved captions or note previews that fall within 30 days of the scheduled run time. Accept a specific, unambiguous future date; do not turn phrases like 'soon' or 'next Friday' into confirmed dates or infer dates from links. Give up to 5, earliest first, with the stated date, the action to consider, and the saved source. Keep a missing time or timezone unspecified. Don't assume an offer or event is still available. If there are no confirmed dates in the inspected saves, say so briefly; flag an ambiguous date only if it is worth checking.",
        summary:
            "Upcoming dates explicitly stated in your saves, with the earliest one first.",
        title: "Expiring Soon",
    },
    learning_path: {
        defaultCadence: "monthly",
        prompt: "Find one skill or topic that the retrieved saves can help someone learn. Build a short sequence from orientation to hands-on practice using up to 5 relevant saved resources. For each stage, explain what it teaches, link a resource, and give one small exercise or deliverable. Flag an important prerequisite only if the available material does not cover it. With only one useful resource, suggest a single starter exercise instead of inventing a course. Don't import outside resources or claim you reviewed full pages.",
        summary:
            "Turn saved resources into a practical sequence, with a small exercise at each step.",
        title: "Learning Path",
    },
    monthly_recap: {
        defaultCadence: "monthly",
        prompt: "Recap saves added in the 30 days before the scheduled run time. Lead with the most interesting pattern supported by the inspected saves, then give up to 4 representative saves and why they stood out. Add one observation about the mix of topics or sources and one small adjustment for the next month only if the evidence supports it. If you give a count, identify it as a count of the inspected window unless you actually covered all matching saves. With one or two useful saves, write a short recap; don't pad it or infer a trend from too little data.",
        summary:
            "The themes in your last 30 days of saves, and the items that illustrate them.",
        title: "Monthly Recap",
    },
    next_actions: {
        defaultCadence: "weekly",
        prompt: "Look through saves added in the 14 days before the scheduled run time, including note previews, for explicit commitments or follow-ups. Prefer actions a person could start directly: a promised reply, a resource to try, an item to compare, or a decision to make. Skip completed actions, generic 'read this' suggestions, and implied tasks with no evidence. List up to 5 in priority order, each with a concrete first step, the saved source, and any stated due date. No purchases, bookings, outreach, or edits. If nothing actionable appears, say so briefly.",
        summary:
            "A short list of real follow-ups from recent saves, with a first step for each.",
        title: "Next Actions",
    },
    open_questions: {
        defaultCadence: "weekly",
        prompt: "Look through saves added in the 30 days before the scheduled run time for explicit unresolved questions or concrete uncertainties that the saved evidence leaves open. Choose up to 4 that could change a decision or next step. For each, paraphrase the issue, cite the source save, say why answering it matters, and suggest the smallest useful check. Do not quote private notes, manufacture questions to fill space, or try to resolve them with outside research. If only one stands out, report just that one.",
        summary:
            "Surface questions worth answering, with a small first step to check each one.",
        title: "Open Questions",
    },
    research_digest: {
        defaultCadence: "weekly",
        prompt: "Pick one research topic with related evidence among saves added in the 30 days before the scheduled run time. Start with the clearest takeaway, then separate what the saves support from disagreements, gaps, or claims they do not verify. Cite each substantive point and explain which saved item would be useful to read next and why. Treat captions and note previews as excerpts, not proof of what the full source says. Keep to library material; don't search the web. If there is only one credible source, label it a starting point instead of presenting it as consensus.",
        summary:
            "An evidence brief on your saved research: takeaways, disagreements, and what to read next.",
        title: "Research Digest",
    },
    story_follow_up: {
        defaultCadence: "weekly",
        prompt: "Choose one clearly public, developing story represented by at least 2 relevant saves, and identify the newest saved time for those items. Use a focused web search with public names and facts only; never send private note text, account details, or private URLs to search. Report only dated, substantive developments after the newest save, with up to 3 credible public sources. Separate what came from the library from what the public sources report, and distinguish confirmed facts from claims. If the search finds no verified development, or the saves don't identify a suitable public story, say so briefly. Do not claim to remember a previous run.",
        summary:
            "Check whether a public story you saved has materially changed, with dated sources.",
        title: "Story Follow-up",
    },
    theme_thread: {
        defaultCadence: "weekly",
        prompt: "Find one specific idea or pattern supported by at least 2 distinct saves from the 60 days before the scheduled run time. Explain how each save contributes a different example, qualification, or counterpoint; don't connect items merely because they share a broad topic. Include an older or contrasting saved item only if it meaningfully changes the picture and you actually retrieved it. Cite each save and end with one useful implication or question. If the evidence is thin, say so rather than inventing a theme.",
        summary:
            "Connect related saves around one concrete idea and explain why it matters.",
        title: "Theme Thread",
    },
    unsorted_triage: {
        defaultCadence: "weekly",
        prompt: "Find saves added in the 14 days before the scheduled run time that have no collection membership. If this run is scoped to one collection, say that whole-library scope is needed for unsorted triage. Group up to 6 items by purpose. For each group, suggest one destination: an existing collection you actually saw in the inspected data, or one clearly labeled new collection idea. Prefer a useful bucket over many near-identical names; suggest at most 2 new ones. Cite the saves and recommend a first group to file if one stands out. Don't file or archive anything. Say 'none found in the inspected saves' if applicable.",
        summary:
            "Find recent saves without a collection and suggest a few useful places to file them.",
        title: "Unsorted Saves",
    },
    worth_revisiting: {
        defaultCadence: "weekly",
        prompt: "Look for saves added more than 30 days before the scheduled run time. Page through the available items while the inspection budget allows. Choose up to 4 with evidence of lasting value, an unfinished idea, or a small next step; skip dated offers and completed tasks. For each, cite the save and give a specific reason to reopen it. If the inspected items never reached the 30-day cutoff, say so. Only offer a clearly marked newer fallback if it is useful; never describe it as an older save or a previous recommendation.",
        summary: "Resurface older saves with a concrete reason to reopen them.",
        title: "Worth Revisiting",
    },
} as const satisfies Record<
    AutomationTemplateKey,
    AutomationTemplateDefinition
>;

export const AUTOMATION_TEMPLATES: readonly AutomationTemplate[] = (
    Object.entries(AUTOMATION_TEMPLATE_DEFINITIONS) as [
        AutomationTemplateKey,
        AutomationTemplateDefinition,
    ][]
).map(([templateKey, definition]) => ({ ...definition, templateKey }));
