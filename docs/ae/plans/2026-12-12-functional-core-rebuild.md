# Functional core rebuild
Status: approved

## Objective and scope
- Objective: Rebuild Pure FX's `Result`, asynchronous result composition, and pattern matching using selected design ideas from neverthrow and ts-pattern.
- In scope: Define and implement the public synchronous `Result` contract, decide and implement the relationship between `ResultAsync` and `Task`, extend `Match` with selected structured pattern forms, document migration, and add runtime and type tests.
- Out of scope: Copying source code, adding runtime dependencies, redesigning unrelated modules, changing stream/server behavior, or promising full API compatibility with either reference library.
- Acceptance criteria: Users can compose sync and async results with explicit typed errors; async promise rejections become values at the boundary; `Task` has a documented compatibility path; pattern matching can inspect supported nested object shapes and retains exhaustiveness checks; tests cover runtime behavior and type inference; docs describe migration and the supported subset.

## Requirements and decisions
- Requirements: Use neverthrow and ts-pattern as idea references. Preserve Pure FX's TypeScript-first and multi-runtime support. Support the latest TypeScript 7 release in source checks and published declarations. Use Vite+ (`vp`) for project tooling and preserve the existing runtime matrix. Keep zero runtime dependencies unless the product goal changes. Treat the current package as beta, but avoid accidental API breaks.
- Accepted decisions: Keep `Task` as the lazy effect type and add a promise-backed thenable `ResultAsync`. Preserve existing `Result` and `Match` names and behavior, adding compatible operations and pattern forms. Add nested object and array patterns, wildcard patterns, guards, and exhaustive checking. Use Vite+ 1.10.0 as task runner and unified lint/format toolchain while retaining the current project-specific test, build, and runtime scripts behind `vp run` tasks where needed. Use stable TypeScript 7.0.2 for compiler checks and declarations. Keep zero runtime dependencies.
- Unresolved decisions: None. Defer selection patterns and advanced ts-pattern combinators.

## Affected components and interfaces
| Component | Change | Contract or data impact |
|---|---|---|
| `src/core/result.ts` | Align sync result method names and semantics with selected neverthrow ideas. | Public methods and type inference may change. |
| `src/async/task.ts` | Add or adapt an async result composition API and promise conversions. | New or changed public async API. |
| `src/core/match.ts` | Add structured pattern matching ideas to the existing `Match` facade. | Pattern syntax and exhaustiveness types may change. |
| `src/core/index.ts`, `src/async/index.ts`, `src/index.ts` | Export new names while preserving the existing package entrypoints. | Published module surface changes. |
| `tests/` | Add runtime, failure, cancellation, and compile-time inference coverage. | Establishes the intended public contract. |
| `package.json`, `pnpm-lock.yaml`, `tsconfig.json`, CI workflows | Adopt Vite+ commands and verify the TypeScript 7 toolchain. | Development tooling and CI commands change. |
| `vite.config.ts` or Vite+ task configuration | Define project check, test, build, and type-test tasks in `vp`. | Tooling entrypoints change. |
| `docs/core.md`, `docs/async.md`, `README.md` | Explain APIs and migration from existing names. | User-facing migration contract. |

## Implementation increments
1. **Lock the compatibility and feature scope**
   - Work: Preserve `Task` as a lazy abstraction and add a promise-backed `ResultAsync`. Keep existing APIs and add aliases/adapters. Add nested object/array patterns, wildcard patterns, guards, and exhaustiveness. Keep stable TypeScript 7.0.2 as the compiler and pin Vite+ 1.10.0.
   - Dependencies: None.
   - Acceptance checks: Current API remains available, and additive API behavior follows this plan.
2. **Specify sync Result parity**
   - Work: Compare current constructors, methods, helpers, and type guards with the chosen neverthrow-inspired contract. Add missing compatible operations and settle callback-throw behavior for `map`, `mapErr`, `andThen`/`flatMap`, and recovery. Preserve `Result.collect`, `sequence`, `traverse`, `partition`, and current aliases unless the approved contract says otherwise. Keep declarations and inference valid under the latest TypeScript 7 release.
   - Dependencies: Increment 1.
   - Acceptance checks: API table and type signatures have no open cases. Tests cover both variants, empty collections, callbacks, and inference.
3. **Add async Result composition**
   - Work: Implement `ResultAsync` according to Increment 1. Support promise conversion with an explicit error mapper, chaining with sync `Result` and async results, error mapping, recovery, and conversion back to `Promise<Result<T, E>>`. Add interop with `Task` that preserves laziness and error typing according to the chosen contract. Compile the API and type tests with the latest TypeScript 7 release.
   - Dependencies: Increments 1 and 2.
   - Acceptance checks: Fulfilled and rejected promises return `Result` values; composition short-circuits correctly; `Task` interop has type and runtime tests; behavior works on Node, Bun, Workers, and browser-supported paths.
4. **Extend structured matching**
   - Work: Add only the selected ts-pattern-inspired syntax. Define runtime matching rules and type-level narrowing for nested objects, arrays, guards, and exhaustive cases selected in Increment 1. Preserve existing `.with({ tag })`, `.when`, `.otherwise`, and `.exhaustive` behavior unless migration is approved.
   - Dependencies: Increment 1.
   - Acceptance checks: Tests cover matching, non-matching, precedence, nested narrowing, union exhaustiveness, and fallback behavior. The type suite passes on the latest TypeScript 7 release. No runtime dependency is added.
5. **Document migration and publish the new surface**
   - Work: Update root and subpath exports, API docs, examples, and migration notes. Add deprecation notices for replaced APIs and describe how `Task` interoperates with `ResultAsync`.
   - Dependencies: Increments 2, 3, and 4.
   - Acceptance checks: Every new public API has docs and examples; old API migration steps compile in tests; export smoke tests pass.
6. **Adopt Vite+ and verify TypeScript 7**
   - Work: Configure Vite+ tasks for existing lint, check, build, unit, type, conformance, and package smoke checks. Pin Vite+ 1.10.0 and TypeScript 7.0.2 in the package manifest and lockfile. Preserve existing runtime matrix jobs and ensure Vite+ does not change package output or add runtime dependencies.
   - Dependencies: None.
   - Acceptance checks: `vp check`, `vp test`, Vite+ configured build and type checks, and CI runtime matrix pass. Published declarations compile under the latest TypeScript 7 release.

## Quality and security
- Security and privacy: Pattern matching evaluates caller-supplied predicates and reads object properties. Define behavior for getters and proxies. Avoid evaluation of the same pattern branch more than once unless the API documents it.
- Reliability and performance: Keep async error conversion at promise boundaries. Avoid eager execution if the chosen `Task` interoperability contract promises laziness. Check structured matching overhead on common shallow tagged unions.
- Compatibility and migration: The package is beta at 0.3.0 (`package.json:3`, `README.md:12`), but the plan does not assume that all current consumers accept a breaking change. Maintain current APIs through a deprecation period unless the user explicitly chooses a pre-1.0 breaking release.

## Verification
- Tests: Add unit tests for Result operations and ResultAsync fulfillment, rejection, callback throws, short-circuiting, recovery, conversions, and Task interop. Add type tests for inference and exhaustive matching. Run type tests and declaration builds using the latest TypeScript 7 release through Vite+, then run the focused tests, full lint/type/build/unit/type-test suite, and the CI runtime matrix if available.
- Operational checks: Use Vite+ for project commands, build package output, and run installed-package smoke tests for all published subpaths. Confirm no new runtime dependency appears in `package.json`.
- Documentation: Update `docs/core.md`, `docs/async.md`, and migration examples. Keep reference-library attribution descriptive and do not imply source code reuse.

## Risks and dependencies
| Item | Impact | Mitigation or owner |
|---|---|---|
| `Task` and `ResultAsync` overlap | Two similar async abstractions can confuse users and duplicate methods. | Decide one clear relationship before implementation and provide shared conversions. |
| Vite+ toolchain may differ from current scripts | Built-in `vp check` and `vp test` tasks may not cover this library's conformance matrix or package build. | Define project tasks that wrap existing checks and compare outputs before removing scripts. |
| Breaking public API changes | Existing imports and callback behavior can break. | Keep additive first, deprecate, and schedule removals for a version with explicit migration notes. |
| Pattern type inference complexity | Nested patterns can make compiler errors slow or unclear. | Limit initial pattern forms and add compile-time tests for common unions. |
| Foreign API assumptions | Reference library APIs and licenses may change or may not fit Pure FX. | Treat them as inspiration; validate current behavior and licensing before implementation. |

## Open decisions and gaps
- Should `Task` remain the lazy workflow type, with `ResultAsync` as an interoperable promise-backed type? Recommended: yes, preserve `Task` and add `ResultAsync` conversions to avoid removing an existing abstraction.
- Should Pure FX make breaking changes before 1.0? Recommended: keep current methods and names, add compatible methods, and deprecate only after migration guidance exists.
- Which ts-pattern features must land in the first version? Recommended: nested object and array patterns, wildcard, predicate guards, and exhaustiveness. Defer selection and advanced combinators until demand is clear.
- Should callback exceptions in sync `Result.map` become `Err`, or continue to throw? Current behavior lets callback exceptions escape (`src/core/result.ts:195`). Recommended: keep sync methods synchronous and exception-transparent, while `ResultAsync` catches promise rejection at async boundaries, matching the distinction between sync and async composition.

## Handover notes
- Relevant current code: `src/core/result.ts`, `src/async/task.ts`, `src/core/match.ts`, `src/core/index.ts`, `src/async/index.ts`, `src/index.ts`, `tests/core-new.test.js`, `tests/async-new.test.js`, `tests/types.test.ts`, `docs/core.md`, `docs/async.md`.
- Existing `Result` already has `map`, `mapErr`, `flatMap`, taps, recovery, conversion, collection helpers, and match methods. Additions should fill verified gaps rather than duplicate existing names.
- Existing `Task` is lazy and catches promise rejections through `Task.fromPromise`. `ResultAsync` should not erase those execution semantics without a deliberate decision.
- Existing `Match` handles tagged values and predicate guards, but not nested object matching. Type-level exhaustiveness relies on excluding tagged union cases.
- Vite+ 1.10.0 and TypeScript 7.0.2 now appear in the project development dependencies. Vite+ guidance says its built-in `vp test` runs Vitest, so this plan keeps the existing `pure-test` runner behind a named Vite+ task rather than replacing the current tests without migration work.
