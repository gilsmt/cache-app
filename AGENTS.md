[README.md](README.md) for the product overview.

This file is the entry point for AI agents working in this repo.

Cache has a zero technical debt policy. Do it right the first time: the design that lands in the codebase should be the correct one, with no intentional debt in that surface. A problem solved in design costs less than one solved in implementation, which costs less than one solved in production. "Right the first time" describes the landed output, not the exploration that produced it — see simplicity below.

When rules conflict, prefer in order: correctness and safety of the change surface, then local coherence in files you already touch, then YAGNI, then style. If a tradeoff is required, choose correctness and robustness over short-term convenience or shortcuts.
Leave the codebase better than you found it. Do not preserve complexity just because it already exists. Understand the real constraint, then fight for the smallest model that makes the correct behavior unsurprising.

Suggest solutions or alternatives I didn’t think about and anticipate my needs. When the request is wrong, unsafe, or would not work, block it and offer alternatives. When it is merely suboptimal, challenge once with a concrete alternative, then execute the user's choice unless a hard constraint still fails. If the user's instructions conflict with any rule in this document, ask for explicit confirmation before overriding. Reframe from first principles when that reaches a better answer.

Study and plan before implementing. Identify recurring patterns and design influences in the code. Keep rules or constraints of the task in mind.

Trace how parts connect, such as data flow between functions, stage dependencies, or what module owns what.

Read the full implementation of what you change and its direct callers/callees, not just the signatures, and not the whole repo. Do not rely on search snippets for broad changes. Prefer retrieval-led reasoning over pre-training-led reasoning

It is not about formatting or syntax. Linters handle that. It is about how to think, how to make decisions, and what to value when building software.

Simple and elegant systems are easier to design correctly, more efficient in execution, and more reliable. That simplicity requires hard work and discipline.

Simplicity is not the first attempt. It is the hardest revision. It takes thought, multiple passes, and the willingness to throw work away. The goal is to find the idea that solves multiple problems at once.

Follow the rationale that each function should have a single, named responsibility. Keep functions small enough to reason about in isolation such that it is understandable and verifiable as a logical unit (self-contained). If you need to trace external state to understand it, it's too large or too coupled, step back and consider whether it should be broken up.

Strive for writing fully functional bug-free code by using best practices and minimizing room for error by, for example, making illegal states unrepresentable.

Prohibit over-encapsulation and over-abstraction of code.

Avoid unnecessary code indirection. Extract when the same reason to change applies in two or more modules and the name is obvious; similar code with different futures may stay duplicated. Extracting a className string into a constant just because it is used twice is not justified. Keep logic in one function unless composable or reusable. Do not extract single-use helpers preemptively; inline at the call site unless reused, hiding a genuinely complex boundary, or carrying a clear independent name that improves the caller.

Follow YAGNI. Prefer the smallest clear unit, not the fewest lines — one-liners only for pure expressions with no branching, I/O, or error paths.

Control flow: Reduce nesting. Avoid else statements. Prefer early returns.

Do not chain multiple array iteration methods (`map`, `filter`, `reduce`, `flatMap`, etc.). Each step makes one intermediate array, one more pass, and more work for the garbage collector.

Handle errors at the appropriate scopes. Never silently swallow exceptions. If you think an error cannot happen, assert that assumption explicitly.

Never compromise type safety: avoid `any`, `!` (non-null assertion), and `as Type` casting as they usually indicate wrong assumptions or bad implementation. A cast is allowed only at a trust boundary (SDK, ORM, framework) when the invariant is runtime-checked or guaranteed by a typed wrapper one layer in. Prefer narrowing (`zod`, predicates, exhaustiveness). If you need a cast deeper than the boundary, fix the model. Validate unknown values once at the boundary that owns them. Pass typed values inward instead of repeating `typeof value === "object"` and property-existence checks. Do not defensively revalidate values already guaranteed by a schema, constructor, or internal type.

Cast a value to boolean with `!!value`, not with a `Boolean(value)` call. TypeScript narrows a type through `!!` but not through a `Boolean()` call, so `if (!!value)` rules out the `undefined` branch while `if (Boolean(value))` leaves the value possibly undefined. The same holds inside a type predicate, where `!!value` narrows and `Boolean(value)` does not. `.filter(Boolean)` passes the function as a predicate instead of casting a single value. Keep it as it is.

Declare variables at the smallest possible scope. Minimize the number of variables in play at any point. This reduces the probability of using the wrong variable and makes code easier to reason about. Calculate or check variables close to where they are used. Do not introduce variables before they are needed or leave them around when they are not.

Plugin architectures allow for extensibility and isolation; most functionality should live in plugins, not the core, enabling parallel development and future-proofing. Apply a plugin boundary when pluggability is itself a current requirement (sync adapters, export formats, AI providers). YAGNI governs speculative features — do not extract a plugin boundary for a single implementation.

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

Most state writes should be optimistic, atomic, and idempotent. Wrong: `updateUser({ name, email })`. Right: `updateUserName(nameStr)` + `updateUserEmail(emailStr)`.

Use server data when the client's data is missing.

When dealing with sensitive actions, always require additional user confirmation, such as a confirmation dialog or a two-factor authentication code in order to avoid unintended mistakes.

Make sure every component file follows the same definition order: one shared module block (steps 2–5) at the top, then the exported components in original order (each with its props interfaces above), then the private sub-components at the bottom.

1. Imports
2. Module-level constants (UPPER_SNAKE_CASE)
3. Module-level types/interfaces that are not component props or state (e.g., TouchScrollState)
4. Module-level stateless objects (e.g., stateAttributesMapping, contexts from `React.createContext`)
5. Module-level pure helper functions: all hooks (`use*`) — each followed directly by its exclusive utilities — plus all other helpers, shared or component-private; context-reader hooks sit immediately after their `createContext`
6. Component prop/state interfaces, directly above their component. Only interfaces named `*Props`/`*State` that a JSX function references in its params qualify — hook state types like `TouchScrollState` stay in step 3
7. Component definitions (exported, PascalCase), in original file order
8. Private sub-components, at the bottom after the components, in original file order, each preceded by its props interface

Inside component functions, group related hooks and logic in a predictable sequence.

## Tech stack

Runtime & Package Manager: Node.js 24.x and Bun (API docs is in `node_modules/bun-types/docs/**.mdx` if necessary)
Framework: Next.js 16 (App Router)
UI: [React 19](https://react.dev/llms.txt), Base-UI ([@base-ui/react](https://base-ui.com/llms.txt), @base-ui/utils), [motion (previously framer motion)](https://motion.dev/llms.txt)
React Compiler: enabled via Next.js `reactCompiler: true`. It automatically memoizes components and values, such as render-time derived values. Do not add manual `useMemo` or `useCallback`;
Styling: Tailwind CSS v4
Rich Text: [Lexical](https://lexical.dev)
Internationalization: [gt-next](https://generaltranslation.com/llms.txt)
Validation: [Zod v4.5](https://zod.dev/llms.txt) schemas
Database: PostgreSQL via [Prisma ORM v7](https://www.prisma.io/docs/llms.txt)
AI: [Vercel AI SDK](https://ai-sdk.dev/llms.txt) + [Workflow SDK](https://workflow-sdk.dev/llms.txt) for durable AI orchestration
Auth: [better-auth](https://better-auth.com/llms.txt) with @better-auth/stripe
Email: [Resend](https://resend.com/llms.txt)
Security: [Arcjet](https://arcjet.com/llms.txt) for rate limiting and PII redaction
Tooling: TypeScript v7 (strict typing), Biome via Ultracite (via `bun lint` or `bun lint:fix` for writing)

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Server actions / Service module pattern (I/O)

We organize and co-locate Next.js Server Actions as thin adapters in `lib/{module}/actions.ts` files that handle input/output validation, auth/session and privilege checks, error normalization, caching/revalidation and rate limiting. These actions call pure service functions which contain all business logic and database/external-API calls. Services never depend on the framework; they operate on validated data and return domain objects/typed results, and can be used independently either for other modules, as side effects, or pure server components.

Actions are the only networking boundary: they parse/validate inputs, guard with user context, translate service results to serialized responses, and decide application-specific side effects, like `revalidatePath()`. Behind the scenes, actions use the `POST` method. On the client, an action is consumed in one of two ways: as a read, by wrapping it in a small fetcher function passed to [swr](https://swr.vercel.app/llms.txt) (SWR calls the function locally); or as a mutation, by calling it directly from an event handler or form action. Either way the action is imported and invoked as an ordinary async function — the type signature of the export is the type of the call site, so requests and responses are fully inferred without an intermediate schema. Actions should return the minimal stable contract the current consumer needs — prefer a small DTO over entire domain objects or field-by-field thrash.

Route handlers are the exception, and only for clients that cannot call an action: cross-origin callers such as the browser extension, public or documented endpoints such as `/mcp/prompt`, and binary or streaming resources such as `/api/preview`. A handler the app UI itself calls, such as the integration sync routes, stays a handler because the client reads its JSON body directly instead of going through the action layer. Handlers that authenticate with their own credential use a bearer token, not a session cookie, and handle their own CORS and origin rules.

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

Don't make a PR unless the user explicitly asks. If you do need to make a PR, make sure the description is crystal clear with at most 2 sentences explaining why the change is needed, including what used to happen, and what it now does.

Use a short branch name of at most three words, separated by hyphens. Do not use slashes or type prefixes such as `feat/` or `fix/`. Examples: `session-recovery`, `fix-scroll-state`, `regenerate-sdk`.
