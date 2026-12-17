# AGENTS.md

Instructions for AI agents working with this codebase.

See [README.md](README.md) for the product overview.

## Priorities and scope

Correctness and safety come first. Preserve user data, enforce access controls, maintain type safety and protect existing work. Among safe, correct designs, prefer local coherence, then YAGNI, then style. Naming, file layout and control flow conventions are defaults.

Solve the current problem at its source with the smallest coherent change. Avoid technical debt by fixing design flaws the change would introduce or depend on, do not preserve complexity just because it already exists. Simplify adjacent code when it materially improves the solution. Explain consequential tradeoffs.

If a request is unsafe or cannot work, explain the constraint and offer a viable alternative. If there is a materially better approach, suggest it once. If you’re unsure, investigate further. If you were wrong, acknowledge the specific mistake and correct it. Raise conflicts with mandatory requirements before proceeding. Ask for explicit confirmation when a decision changes scope, risks data loss or requires an authorized exception.

If you find a bug unrelated to the changes you’re making, mention it briefly and open a new issue to track it. Don’t stop to fix it.

## Investigation and verification

Before editing, identify the expected observable behavior, failure cases and constraints. Trace the data flow, ownership and existing patterns. Plan how to verify the change.

Read the full implementation you change and inspect its direct callers. Follow callees that determine the affected behavior. For widely used code, review all call sites for impact and read each distinct usage in context. If a contract changes, check every affected caller. Search results and signatures alone are insufficient.

Cover new features and add regression tests for bug fixes alongside the code, following [CONTRIBUTING.md](CONTRIBUTING.md#pull-request-process). Verify the failure before the fix when reproducible. Exercise the success path and relevant failures, including user-visible behavior for UI changes.

Run the relevant tests, type checks and lint checks (`bun run test`, `bun run type-check`, `bun run lint`). For component changes, also run `bun run doctor`. Review the final diff for scope and regressions. Report what passed, what failed and anything you could not verify.

Simplicity is not the first attempt. It is the hardest revision. It takes thought, multiple passes, and the willingness to throw work away. The goal is to find the idea that solves multiple problems at once.

Give each function a single clear responsibility and keep it small enough to reason about in isolation. Keep logic inline by default; extract a helper only when it is reused across modules for the same reason to change, hides a complex boundary, or moves noisy validation or supporting details out of a main function so the happy path reads cleanly. Keep private helpers close to the code they support.

Strive for writing fully functional bug-free code by using best practices and minimizing room for error by, for example, making illegal states unrepresentable.

Avoid unnecessary abstraction and indirection. Similar code with different futures may stay duplicated; don't extract a constant (such as a `className` string) or a wrapper solely because it appears twice.

Follow YAGNI. Prefer the smallest clear unit, not the fewest lines — one-liners only for pure expressions with no branching, I/O, or error paths.

Prefer guard clauses and early returns to reduce nesting. Use `else` when it makes two mutually exclusive paths easier to follow.

Handle errors at the appropriate scopes. Never silently swallow exceptions. If you think an error cannot happen, assert that assumption explicitly.

Never compromise type safety: avoid `as Type` casting as it usually indicates wrong assumptions or bad implementation. A cast is allowed only at a trust boundary (SDK, ORM, framework) when the invariant is runtime-checked or guaranteed by a typed wrapper one layer in. Prefer narrowing (`zod`, predicates, exhaustiveness). If you need a cast deeper than the boundary, fix the model. Validate unknown values once at the boundary that owns them. Pass typed values inward instead of repeating `typeof value === "object"` and property-existence checks. Do not defensively revalidate values already guaranteed by a schema, constructor, or internal type.

Use an explicit nullish predicate (e.g., `.filter(value => value !== null && value !== undefined)`) instead of `.filter(Boolean)` when narrowing out missing values while keeping valid falsy values (`0`, `false`, `""`).

Declare variables at the smallest possible scope. Minimize the number of variables in play at any point. This reduces the probability of using the wrong variable and makes code easier to reason about. Calculate or check variables close to where they are used. Do not introduce variables before they are needed or leave them around when they are not.

Use ordinary modules by default. Introduce a plugin boundary when the product needs interchangeable or independently registered implementations, such as sync adapters, export formats or AI providers. Keep shared domain rules in one place across implementations.

Minimize risk by anticipating what’s most likely to fail (platforms, language changes, hardware, people...) and insulating your system from those points of failure.

Inline single-use values when the expression is obvious in place. Keep a name when it encodes units, domain meaning, or a non-obvious intermediate — even if used once.

Append qualifiers (units, bounds, modifiers) to the end of names to group related variables, and use consistent vocabulary for domain methods.

Constants are module-level and UPPER_SNAKE_CASE: Physics constants, selectors, and thresholds are declared at the top of the file, never inside the component.

Before adding a new utility, check if a similar one exists in the `lib/common` directory or nearby module scope as shared utils. Keep the utility at the smallest scope that uses it: file-private, then `lib/{module}/utils.ts` for domain logic. Promote to `lib/common` only when two or more unrelated modules share the same reason to change under a domain-free name with no domain imports.

## React

Follow [Base UI conventions](https://base-ui.com/react/handbook/composition).

Co-locate component parts and give them a consistent domain prefix. Use named `*Props` interfaces for custom prop shapes; keep inherited primitive props and forward native props, including accessibility attributes.

Separate root, group, trigger, and value responsibilities. Compose meaningful parts such as titles, trigger values, icons, and controls explicitly at the composition site.

When a collection exposes a render child, type it, prefer `items.map(children)` over an equivalent forwarding callback, and put the key on the row returned by the caller. Keep single-consumer inputs as props. Use per-item context only when related parts need the same record or behavior; reuse existing context and use React 19's `<Context value={...}>` syntax.

Before building any new UI element, search for an existing one to reuse. The same goes for patterns, not just components: before building a new scene or view, read 2–3 comparable ones and model yours on those that follow these rules or best practices.

"Loading", "empty", and "error" are three different views. Never show an empty state during the loading state. Loading indicators (skeletons, spinners) and empty states are mutually exclusive — guard empty state checks with `isLoading` or similar so the loading UI renders first, and the empty state only appears once loading completes with zero results.

Compute derived values during render. Use the derived values in hook callbacks and dependency lists so changes to their source data only trigger work when they change the values the hook actually uses. Wrong `useEffect(() => fn(options.value), [options])`. Right `const value = options.value; useEffect(() => fn(value), [value])`.

Anchor design decisions on the user's primary task or focus, to make sure the user can complete those tasks easily, not overwhelmed by unrelated UI clutter or user flows. Our UI should help users complete their tasks, not hinder them.

Use an optimistic update when the result is predictable and a failure can be reconciled safely. Otherwise show a pending state until the server confirms the result. Fill missing data from the server. Preserve unsaved input on failure and protect newer edits from stale responses and rollbacks.

Match safeguards to impact and reversibility. Prefer undo or recovery for low-risk, reversible changes. Explain the scope and require explicit confirmation before permanent deletion, destructive bulk changes or making private data public. Require reauthentication for sensitive account changes. A confirmation dialog cannot establish identity or grant permission.

### Component organization

Order component files top-down: imports, module-level constants/types/contexts (keep each context reader next to its `createContext`), exported components (each preceded by its `*Props` interface), and private sub-components at the bottom. Keep private helpers close to the code they support.

## Tech stack

Runtime & Package Manager: Node.js 26.x (see `.nvmrc`) and Bun (API docs is in `node_modules/bun-types/docs/**.mdx` if necessary)
Framework: Next.js 16 (App Router). If relevant, read the relevant guide in `node_modules/next/dist/docs/`. Heed deprecation notices.
UI: [React 19](https://react.dev/llms.txt), Base-UI ([@base-ui/react](https://base-ui.com/llms.txt), @base-ui/utils), [motion (previously framer motion)](https://motion.dev/llms.txt)
React Compiler: enabled via Next.js `reactCompiler: true`. It automatically memoizes components and values, such as render-time derived values. Do not add manual `useMemo` or `useCallback`;
Styling: Tailwind CSS v4
Rich Text: [Lexical](https://lexical.dev)
Markdown: [@pierre/words](https://diffs.com/docs#words) ([llms.txt](https://diffs.com/llms.txt), [llms-full.txt](https://diffs.com/llms-full.txt), [agent skill](https://github.com/pierrecomputer/pierre/tree/main/skills/words), local docs in `node_modules/@pierre/words/README.md`)
Internationalization: [gt-next](https://generaltranslation.com/llms.txt)
Validation: [Zod](https://zod.dev/llms.txt)
Database: PostgreSQL via [Prisma ORM v7](https://www.prisma.io/docs/llms.txt)
AI: [Vercel AI SDK](https://ai-sdk.dev/llms.txt) + [Workflow SDK](https://workflow-sdk.dev/llms.txt) for durable AI orchestration
Auth: [better-auth](https://better-auth.com/llms.txt) with @better-auth/stripe
Security: [Arcjet](https://arcjet.com/llms.txt) for rate limiting and PII redaction
Tooling: TypeScript v7 (strict typing), Biome via [Ultracite](https://www.ultracite.ai/llms.txt) ([llms-full.txt](https://www.ultracite.ai/llms-full.txt), [agent skill](https://www.ultracite.ai/.well-known/agent-skills/ultracite.tar.gz), [agent rules](https://www.ultracite.ai/docs/ai/rules), local skill in `node_modules/ultracite/skills/ultracite/SKILL.md`) (via `bun lint` or `bun lint:fix` for writing)

## Mutations and data integrity

Model mutations around what the user expects to save together. Send only the intended changes. Commit related writes atomically when partial success would violate that expectation or a domain rule. Split operations when each can succeed or fail independently.

Make retries safe. Prefer idempotent writes and prevent duplicate side effects. Reject or reconcile conflicting edits to protect newer user data. When effects span systems, define how to recover from partial failure.

## Database

The data model can be found at [prisma/schema.prisma](prisma/schema.prisma).

Scheduled automations require minute-level precision without waking Postgres on idle ticks: gate frequent cron checks behind Redis, and ensure every write path that schedules or advances due work updates the wake hint after its database transaction commits.

Keep queries narrow: select only the columns the consumer needs (omitting wide JSONB or markdown fields when unused), prefer database-side counts and projections over fetching full rows to summarize in JS, and narrow `select` on writes whose return value is discarded.

## Server Actions, Route Handlers and domain modules (I/O)

Organize domain logic in `lib/{domain}/` as independent modules named after the cohesive capability they own. Avoid both catch-all files and one-function-per-file splits. Domain modules accept validated data, enforce domain rules and resource ownership, coordinate database transactions and external calls, and return typed results. Keep calculations and decisions pure where practical, and make I/O and transaction boundaries explicit.

Choose the entry point based on the operation.

- Prefer Server Actions in `lib/{module}/actions.ts` for app mutations. Invoke them from forms or event handlers and keep their inferred input and result types.
- In Server Components, read directly from domain modules or the server-side data layer with the appropriate access checks.
- For independent client reads, prefer a Route Handler with a small [SWR](https://swr.vercel.app/llms.txt) fetcher, as in [`useOembed`](components/hooks/queries/use-oembed.ts). Next.js [dispatches Server Actions sequentially per client](https://nextjs.org/docs/app/guides/server-actions#sequential-dispatch-on-the-client). A slow read through an action can delay unrelated work in that queue.
- Use Route Handlers for HTTP contracts such as browser extension requests, public endpoints (`/mcp/prompt`), integration sync routes and binary or streaming resources (`/api/preview`).

Keep both actions and handlers thin. Validate untrusted input, authenticate and authorize protected operations, apply rate limits, normalize errors and handle caching and revalidation at the boundary. Validate and return the smallest stable response the consumer needs. Handlers with their own bearer credentials must enforce those credentials independently of session cookies and apply their own CORS and origin rules.

## Logging and error handling pattern

Instrument critical paths and log errors with structured context (never PII or credentials).

Logging module lives at `lib/common/logs/console/logger.ts`:
`createLogger(module)` returns a scoped logger with `.debug/.info/.warn/.error` and a `.time()` helper for spans.

Tagged error module lives at `lib/common/error.ts`:
`TaggedError.create("SomeDomainError", z.object({...}))` creates a typed error class with a stable `name`. Payload schemas must be plain data that parsing does not change (no defaults or transforms). Construction assigns `data` without parsing it; use `isInstance` to validate an error's payload of unknown origin.

Use these in domain modules and actions to propagate domain failures with structured metadata (e.g., `{ operation, message, ... }`).

## Git safety

Never discard or hide work with a git command. `git restore`, `git checkout --`, `git reset`, `git clean`, and/or `git stash` (including `drop` and `clear`) destroy or hide staged and worktree changes. Ask for confirmation each time when you need to do git mutations, even if the user has confirmed in earlier conversations.

Before any git write, inspect `git status --short`, `git diff`, and `git diff --cached` for the named paths. Touch only those paths. Keep edits in the worktree. Do not change the index (`--staged`) unless the user explicitly asks. Do not modify or revert changes you didn't author.

When resolving merge conflicts, resolve only in files you modified, strategically unblocking resolution. If a conflict is in a file you did not modify, abort and ask the user.

Never force push.

Only open a PR when the user explicitly requests one. Follow [CONTRIBUTING.md](CONTRIBUTING.md#pull-request-process). In at most two sentences, explain the previous behavior, why it mattered and what changed. Link relevant issues and any testing, migration or rollout notes reviewers need.

Use a short branch name of at most three words, separated by hyphens. Do not use slashes or type prefixes such as `feat/` or `fix/`. Examples: `session-recovery`, `fix-scroll-state`, `regenerate-sdk`.
