# AGENTS.md

This file is the entry point for AI agents working in this repo.

[README.md](README.md) for the product overview.

## Priorities and scope

Correctness and safety come first. Preserve user data, enforce access controls, maintain type safety and protect existing work. Among safe, correct designs, prefer local coherence, then YAGNI, then style. Naming, file layout and control flow conventions are defaults.

Solve the current problem at its source with the smallest coherent change. Avoid technical debt by fixing design flaws the change would introduce or depend on. Simplify adjacent code when it materially improves the solution. Keep unrelated cleanup and speculative features out of scope. Explain consequential tradeoffs.

If a request is unsafe or cannot work, explain the constraint and offer a viable alternative. If there is a materially better approach, suggest it once, then respect the user's choice. Raise conflicts with mandatory requirements before proceeding. Ask for explicit confirmation when a decision changes scope, risks data loss or requires an authorized exception. Follow explicit user preferences on conventions without reconfirming. Always follow [Git safety](#git-safety).

## Investigation and verification

Before editing, identify the expected observable behavior, failure cases and constraints. Trace the data flow, ownership and existing patterns. Plan how to verify the change.

Read the full implementation you change and inspect its direct callers. Follow callees that determine the affected behavior. For widely used code, review all call sites for impact and read each distinct usage in context. If a contract changes, check every affected caller. Search results and signatures alone are insufficient.

Cover new features and add regression tests for bug fixes alongside the code, following [CONTRIBUTING.md](CONTRIBUTING.md#pull-request-process). Verify the failure before the fix when reproducible. Exercise the success path and relevant failures, including user-visible behavior for UI changes.

Run the relevant tests, type checks and lint checks (`bun run test`, `bun run type-check`, `bun run lint`). For component changes, also run `bun run doctor`. Review the final diff for scope and regressions. Report what passed, what failed and anything you could not verify.

Simplicity is not the first attempt. It is the hardest revision. It takes thought, multiple passes, and the willingness to throw work away. The goal is to find the idea that solves multiple problems at once.

Follow the rationale that each function should have a single, named responsibility. Keep functions small enough to reason about in isolation such that it is understandable and verifiable as a logical unit (self-contained). If you need to trace external state to understand it, it's too large or too coupled, step back and consider whether it should be broken up.

Strive for writing fully functional bug-free code by using best practices and minimizing room for error by, for example, making illegal states unrepresentable.

Prohibit over-encapsulation and over-abstraction of code.

Avoid unnecessary code indirection. Extract when the same reason to change applies in two or more modules and the name is obvious; similar code with different futures may stay duplicated. Extracting a className string into a constant just because it is used twice is not justified. Keep logic in one function unless composable or reusable. Do not extract single-use helpers preemptively; inline at the call site unless reused, hiding a genuinely complex boundary, or carrying a clear independent name that improves the caller.

Follow YAGNI. Prefer the smallest clear unit, not the fewest lines — one-liners only for pure expressions with no branching, I/O, or error paths.

Prefer guard clauses and early returns to reduce nesting. Use `else` when it makes two mutually exclusive paths easier to follow.

Identify the bottleneck before optimizing. Measure the effect on the relevant outcome, such as interaction latency, query count or peak memory. Chain array methods when they express the transformation clearly. Prefer a single pass when equally clear or when repeated scans or allocations are costly.

Handle errors at the appropriate scopes. Never silently swallow exceptions. If you think an error cannot happen, assert that assumption explicitly.

Never compromise type safety: avoid `any`, `!` (non-null assertion), and `as Type` casting as they usually indicate wrong assumptions or bad implementation. A cast is allowed only at a trust boundary (SDK, ORM, framework) when the invariant is runtime-checked or guaranteed by a typed wrapper one layer in. Prefer narrowing (`zod`, predicates, exhaustiveness). If you need a cast deeper than the boundary, fix the model. Validate unknown values once at the boundary that owns them. Pass typed values inward instead of repeating `typeof value === "object"` and property-existence checks. Do not defensively revalidate values already guaranteed by a schema, constructor, or internal type.

Use `if (value)` for a truthiness check and `!!value` when you need a boolean value. Check explicitly for `null` or `undefined` when `0`, `false` or `""` is valid. Use `.filter(Boolean)` only to discard all falsy values. To remove missing values and narrow the result type, use an explicit predicate such as `.filter(value => value !== null && value !== undefined)`.

Declare variables at the smallest possible scope. Minimize the number of variables in play at any point. This reduces the probability of using the wrong variable and makes code easier to reason about. Calculate or check variables close to where they are used. Do not introduce variables before they are needed or leave them around when they are not.

Use ordinary modules by default. Introduce a plugin boundary when the product needs interchangeable or independently registered implementations, such as sync adapters, export formats or AI providers. Keep shared domain rules in one place across implementations.

Minimize risk by anticipating what’s most likely to fail (platforms, language changes, hardware, people...) and insulating your system from those points of failure.

When a function has several validation branches or supporting details, make the main function read as the happy path and move supporting details into small helpers below it. Keep helpers close to the code they support, below the main export when that improves readability.

Inline single-use values when the expression is obvious in place. Keep a name when it encodes units, domain meaning, or a non-obvious intermediate — even if used once.

Great names capture what a thing actually is or does. Append qualifiers to names. Units, bounds, and modifiers come at the end. This groups related variables together and makes scanning easier. The adequate variables should also follow a regular prefix convention, such as `is`, `has`, `can`, `should`, `allow`... Use the same vocabulary for same domain methods.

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

Use this order by default. Keep tightly related definitions together.

1. Imports
2. Module-level constants (UPPER_SNAKE_CASE)
3. Module-level types/interfaces that are not component props or state (e.g., TouchScrollState)
4. Module-level stateless objects (e.g., stateAttributesMapping, contexts from `React.createContext`)
5. Hooks and helper functions. Keep a context reader with its `createContext` and a hook's private helpers with that hook.
6. Component prop/state interfaces, directly above their component. Only interfaces named `*Props`/`*State` that a JSX function references in its params qualify — hook state types like `TouchScrollState` stay in step 3
7. Component definitions (exported, PascalCase), in original file order
8. Private sub-components, at the bottom after the components, in original file order, each preceded by its props interface

Inside component functions, group related hooks and logic in a predictable sequence.

## Tech stack

Runtime & Package Manager: Node.js 26.x (see `.nvmrc`) and Bun (API docs is in `node_modules/bun-types/docs/**.mdx` if necessary)
Framework: Next.js 16 (App Router). Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.
UI: [React 19](https://react.dev/llms.txt), Base-UI ([@base-ui/react](https://base-ui.com/llms.txt), @base-ui/utils), [motion (previously framer motion)](https://motion.dev/llms.txt)
React Compiler: enabled via Next.js `reactCompiler: true`. It automatically memoizes components and values, such as render-time derived values. Do not add manual `useMemo` or `useCallback`;
Styling: Tailwind CSS v4
Rich Text: [Lexical](https://lexical.dev)
Markdown: [@pierre/words](https://diffs.com/docs#words) ([llms.txt](https://diffs.com/llms.txt), [llms-full.txt](https://diffs.com/llms-full.txt), [agent skill](https://github.com/pierrecomputer/pierre/tree/main/skills/words), local docs in `node_modules/@pierre/words/README.md`)
Internationalization: [gt-next](https://generaltranslation.com/llms.txt)
Validation: [Zod v4.5](https://zod.dev/llms.txt) schemas
Database: PostgreSQL via [Prisma ORM v7](https://www.prisma.io/docs/llms.txt)
AI: [Vercel AI SDK](https://ai-sdk.dev/llms.txt) + [Workflow SDK](https://workflow-sdk.dev/llms.txt) for durable AI orchestration
Auth: [better-auth](https://better-auth.com/llms.txt) with @better-auth/stripe
Email: [Resend](https://resend.com/llms.txt)
Security: [Arcjet](https://arcjet.com/llms.txt) for rate limiting and PII redaction
Tooling: TypeScript v7 (strict typing), Biome via Ultracite (via `bun lint` or `bun lint:fix` for writing)

## Mutations and data integrity

Model mutations around what the user expects to save together. Send only the intended changes. Commit related writes atomically when partial success would violate that expectation or a domain rule. For example, [`createCollectionFromItems`](lib/collections/service.ts) creates a collection and its memberships in one transaction. Split operations when each can succeed or fail independently.

Make retries safe. Prefer idempotent writes and prevent duplicate side effects. Reject or reconcile conflicting edits to protect newer user data. For example, [`updateArtifactNote`](lib/artifacts/service.ts) checks `expectedUpdatedAt` before writing. When effects span systems, define how to recover from partial failure.

## Server Actions, Route Handlers and services

Keep services framework-independent. They accept validated data, enforce domain rules and resource ownership, coordinate database transactions and external calls, and return typed results. Keep calculations and decisions pure where practical. Make I/O and transaction boundaries explicit.

Choose the entry point based on the operation.

- Prefer Server Actions in `lib/{module}/actions.ts` for app mutations. Invoke them from forms or event handlers and keep their inferred input and result types.
- In Server Components, read directly from the service or server-side data layer with the appropriate access checks.
- For independent client reads, prefer a Route Handler with a small [SWR](https://swr.vercel.app/llms.txt) fetcher, as in [`useOembed`](components/hooks/queries/use-oembed.ts). Next.js [dispatches Server Actions sequentially per client](https://nextjs.org/docs/app/guides/server-actions#sequential-dispatch-on-the-client). A slow read through an action can delay unrelated work in that queue.
- Use Route Handlers for HTTP contracts such as browser extension requests, public endpoints (`/mcp/prompt`), integration sync routes and binary or streaming resources (`/api/preview`).

Keep both actions and handlers thin. Validate untrusted input, authenticate and authorize protected operations, apply rate limits, normalize errors and handle caching and revalidation at the boundary. Validate and return the smallest stable response the consumer needs. Handlers with their own bearer credentials must enforce those credentials independently of session cookies and apply their own CORS and origin rules.

## Logging and error handling pattern

Instrument critical paths. Log errors with context. Emit metrics for failure rates. Trace requests across service boundaries.

Logging module lives at `lib/common/logs/console/logger.ts`:
`createLogger(module)` returns a scoped logger with `.debug/.info/.warn/.error` and a `.time()` helper for spans.

Tagged error module lives at `lib/common/error.ts`:
`TaggedError.create("SomeDomainError", z.object({...}))` creates a typed error class with a stable `name`. Payload schemas must be plain data that parsing does not change (no defaults or transforms). Construction assigns `data` without parsing it; use `isInstance` to validate an error's payload of unknown origin.

Use these in services and actions to propagate domain failures with structured metadata (e.g., `{ operation, message, ... }`).

## Git safety

Never discard or hide work with a git command. `git restore`, `git checkout --`, `git reset`, `git clean`, and/or `git stash` (including `drop` and `clear`) destroy or hide staged and worktree changes. Ask for confirmation each time when you need to do git mutations, even if the user has confirmed in earlier conversations.

Before any git write, inspect `git status --short`, `git diff`, and `git diff --cached` for the named paths. Touch only those paths. Keep edits in the worktree. Do not change the index (`--staged`) unless the user explicitly asks. Do not modify or revert changes you didn't author.

When resolving merge conflicts, resolve only in files you modified, strategically unblocking resolution. If a conflict is in a file you did not modify, abort and ask the user.

Never force push.

Only open a PR when the user explicitly requests one. Follow [CONTRIBUTING.md](CONTRIBUTING.md#pull-request-process). In at most two sentences, explain the previous behavior, why it mattered and what changed. Link relevant issues and any testing, migration or rollout notes reviewers need.

Use a short branch name of at most three words, separated by hyphens. Do not use slashes or type prefixes such as `feat/` or `fix/`. Examples: `session-recovery`, `fix-scroll-state`, `regenerate-sdk`.
