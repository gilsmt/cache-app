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
    requiresAllLibrary?: boolean;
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
        prompt: "Review the selected collection for items saved to the library in the 7 days before the scheduled run time. For a whole-library run, choose and name one collection you saw with recent saves. Use saved time, not publication time, and don't assume when an item was filed. Cite up to 3 recent saves, most useful first, and explain what each adds. Use older items only for context. Paraphrase private notes and omit sensitive details. If no qualifying saves appear in the inspected items, say so briefly.",
        summary:
            "What the past 7 days of saves add to one collection, and what to open first.",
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
        prompt: "Choose one clearly public story covered by at least 2 saves. If none qualifies, say so without searching. Search the web with public names and facts only. Never send private note text, account details, or private URLs. Report only substantive developments that happened both in the 7 days before the scheduled run time and after the latest relevant save you inspected. Verify and state the event date, not just the article date. Cite up to 3 credible public sources. Separate saved context from public reporting and facts from claims. If search failed or was unavailable, say you couldn't check. Only after a successful search may you say no update was verified.",
        summary:
            "Check the web for the past 7 days of news on a public story in 2 or more saves.",
        title: "Story Follow-up",
    },
    theme_thread: {
        defaultCadence: "weekly",
        prompt: "Start with one item saved in the 7 days before the scheduled run time. Pair it with a different item saved more than 7 but no more than 60 days before that run. Choose a pair only if the older save challenges or qualifies a specific idea in the recent one. A shared topic alone isn't enough. Cite both saves, explain the contrast, and suggest one thing to do differently. If the inspected items don't reach the older window or no pair fits, say which in one line. Don't force a connection.",
        summary:
            "See how an older save changes what you’d do with a recent one.",
        title: "Theme Thread",
    },
    unsorted_triage: {
        defaultCadence: "weekly",
        prompt: "Find saves added in the 14 days before the scheduled run time that have no collection membership. If this run is scoped to one collection, say that whole-library scope is needed for unsorted triage. Group up to 6 items by purpose. For each group, suggest one destination: an existing collection you actually saw in the inspected data, or one clearly labeled new collection idea. Prefer a useful bucket over many near-identical names; suggest at most 2 new ones. Cite the saves and recommend a first group to file if one stands out. Don't file or archive anything. Say 'none found in the inspected saves' if applicable.",
        requiresAllLibrary: true,
        summary:
            "Find recent saves without a collection and suggest where to file them.",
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

// Show useful first runs before templates that need a history or a particular project.
const AUTOMATION_SUGGESTION_ORDER: readonly AutomationTemplateKey[] = [
    "daily_digest",
    "next_actions",
    "unsorted_triage",
    "expiring_soon",
    "monthly_recap",
    "worth_revisiting",
    "story_follow_up",
    "research_digest",
    "theme_thread",
    "collection_brief",
    "duplicate_radar",
    "collection_health",
    "open_questions",
    "learning_path",
    "decision_memo",
];

export const AUTOMATION_TEMPLATES: readonly AutomationTemplate[] =
    AUTOMATION_SUGGESTION_ORDER.map((templateKey) => ({
        ...AUTOMATION_TEMPLATE_DEFINITIONS[templateKey],
        templateKey,
    }));

// A key records where a draft started. Its instructions may have since changed
// in the user's automation or in the catalog.
export function getMatchingAutomationTemplate(
    templateKey: AutomationTemplateKey | null | undefined,
    prompt: string
): AutomationTemplateDefinition | undefined {
    if (!templateKey) {
        return;
    }
    const template = AUTOMATION_TEMPLATE_DEFINITIONS[templateKey];
    return template.prompt === prompt ? template : undefined;
}
