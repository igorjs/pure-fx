# Pure FX audit fixes
Status: done

## Objective and scope
- Objective: Resolve the correctness, crypto, build, compatibility, and release risks recorded in `.ae/audit/2026-12-17-pure-fx.md`.
- In scope: Findings A-001 through A-008, with the beta release guidance from A-009 as a release condition.
- Out of scope: Unrelated API redesign, adding runtime dependencies, adding cryptographic algorithms, and expanding supported runtimes.
- Acceptance criteria: `Match` cannot claim exhaustiveness while values remain; `Task.run()` fulfills with a `Result` for rejected thunks; the crypto API makes no unsupported timing guarantee; `randomInt` returns unbiased safe integers or a typed error; Argon2 has a known-answer test; release tags match the package version; CI verifies the advertised TypeScript minimum and TypeScript 7; build output preserves program text exactly.

## Requirements and decisions
- Requirements: Keep Node and Bun support and prefer Web Crypto APIs. Preserve current public APIs where possible. Keep zero runtime dependencies. Keep TypeScript `>=6.0.0` as the supported peer range and validate its floor and TypeScript 7 compatibility. Continue to label the package beta until release review.
- Accepted decisions: For A-001, define matching as a recursive narrowing operation that retains unmatched literal union members in object fields and tuple positions. `.exhaustive()` must reject any pattern set with a residual type. Align this rule with the public behavior documented by `ts-pattern`, while retaining Pure FX's current API and supported pattern set. For A-002, a rejected `Task` thunk becomes `Err(rejection as E)`, following the existing `unknown` to `E` convention used for synchronous throws. `Task.fromPromise` keeps its optional error mapper. For A-003, add `Crypto.bytesEqual` for ordinary byte equality, deprecate `Crypto.timingSafeEqual` as a compatibility alias, and state that neither API is suitable for secret comparisons. Do not claim constant-time behavior. For A-004, require safe integer endpoints and a positive range. Use `BigInt` rejection sampling so all safe integer bounds remain unbiased without floating-point precision loss. For A-005, add the Argon2id known-answer vector from RFC 9106 section 5.3 and run it where native Web Crypto supports Argon2. Unsupported runtimes keep the documented unsupported error. For A-006, compare every non-dev release tag version with the checked-out package version before packaging. For A-007, test declarations using TypeScript 6.0.3 and TypeScript 7.0.2, with the TypeScript 6 check using `ESNext.Disposable` for the public `Lazy` declarations. Set the peer floor to 6.0.0. For A-008, remove post-build regex comment rewriting and ship compiler output unchanged. Consumer bundlers can remove comments when they bundle the package. For A-009, keep the beta label and require a clean, reviewed release commit and successful package smoke checks before production publication.
- Unresolved decisions: None.

## Affected components and interfaces
| Component | Change | Contract or data impact |
|---|---|---|
| `src/core/match.ts` | Compute matched and residual types without discarding partially matched union members. | Compile-time exhaustiveness will match runtime behavior. |
| `src/async/task.ts` | Normalize rejected promises at the `Task` boundary. | `.run()` fulfills with `Result<T, E>` for synchronous throws and promise rejections. |
| `src/io/crypto.ts` | Deprecate the misleading comparator name, add `bytesEqual`, and validate/sample `randomInt` bounds. | Additive comparator API; the old name remains as a deprecated alias through the beta period. |
| `tests/crypto.test.js`, `docs/io.md` | Add Argon2 known-answer coverage and document runtime support and comparator limits. | Cryptographic output gains a fixed compatibility check; docs make no timing guarantee. |
| `.github/workflows/publish.yml`, release validation tests | Check release tag and package version before artifact creation. | Invalid release input fails before any package registry write. |
| `.github/workflows/ci.yml`, `package.json`, declaration tests | Set the peer floor to TypeScript 6.0.0 and check TypeScript 6.0.3 and 7.0.2 declarations. | Peer metadata has CI evidence at both ends of the supported range. |
| `scripts/build.mjs`, build tests | Remove regex-based comment rewriting and verify emitted output remains intact. | Published JavaScript includes comments and preserves exact compiler output. |
| `README.md`, `docs/async.md`, `docs/core.md`, `docs/io.md`, release docs | Document changed guarantees, deprecation, supported runtimes, and beta release gate. | Users can migrate without relying on unsupported claims. |

## Implementation increments
1. **Add regression coverage for audit findings**
   - Work: Add type tests for partial nested object matches and tuples with union-valued positions. Add Task tests for synchronous throws, rejected async thunks, and rejection through `map` and `flatMap`. Add invalid `randomInt` cases and a known Argon2 vector fixture. Add release version comparison cases for matching, mismatched, prerelease, and `dev-` tags. Add declaration checks on TypeScript 5.7.2 and 7.0.2. Add a build fixture with comment-like text inside strings, templates, and regex literals.
   - Dependencies: None.
   - Acceptance checks: Each test fails against the current defect or proves the expected passing behavior. The Argon2 fixture records the vector source, exact parameters, salt, password, and expected bytes.
2. **Fix `Match` exhaustiveness and `Task` rejection handling**
   - Work: Update type-level pattern matching so it computes the matched shape and the residual shape recursively for finite literal unions in supported object and tuple positions. Keep runtime arm order and matching rules unchanged. Normalize rejected promises in the `Task` constructor/factory boundary to `Err(rejection as E)`. Ensure `map`, `mapErr`, and chained tasks do not leak rejected promises.
   - Dependencies: Increment 1.
   - Acceptance checks: Incomplete cases fail compilation, handlers infer the narrowed matched shape, complete cases compile, and runtime tests show rejected tasks fulfill with `Err` across direct and composed calls.
3. **Correct the crypto contracts**
   - Work: Add `Crypto.bytesEqual` with ordinary equality semantics. Mark `Crypto.timingSafeEqual` deprecated and delegate it to `bytesEqual`. Update public documentation to say both methods lack a constant-time guarantee and must not compare secrets. Validate `randomInt` endpoints with `Number.isSafeInteger`, reject `min >= max`, and sample the half-open interval with `BigInt` rejection sampling. Add the Argon2 vector test and keep unsupported-runtime results explicit.
   - Dependencies: Increment 1.
   - Acceptance checks: Invalid integer bounds return `Err`; valid outputs are safe integers in `[min, max)`; deterministic sampler tests show rejection rather than modulo bias; comparator docs carry no timing claim; supported runtimes match the Argon2 vector byte for byte.
4. **Validate releases and TypeScript support**
   - Work: Add a pre-pack check that reads `package.json` from the checked-out release ref and compares it with the normalized non-dev tag. Skip version equality only for `dev-<sha>` tags. Add declaration CI jobs for TypeScript 5.7.2 and 7.0.2. Keep the advertised peer range if both checks pass; fix incompatible declarations within the claimed range if a check fails.
   - Dependencies: Increment 1.
   - Acceptance checks: A mismatched tag fails before packing or publishing; matching stable and prerelease tags pass; dev tags follow their existing version mapping; both compiler versions accept the published declarations.
5. **Remove unsafe build rewriting and record release gates**
   - Work: Remove regex comment stripping and blank-line rewriting from `scripts/build.mjs`. Keep TypeScript emitted JavaScript unchanged. Update package smoke tests to confirm comment-like strings survive. Keep the README beta status and add a release checklist requiring a clean release commit, passing required CI, and Node and Bun package smoke checks.
   - Dependencies: Increments 2 through 4.
   - Acceptance checks: Build fixtures preserve strings, templates, regex literals, and source maps; Node and Bun install smoke checks pass; the release docs block production publication when the worktree is dirty or checks fail.

## Quality and security
- Security and privacy: `Crypto.bytesEqual` and its deprecated alias make no constant-time claim. Callers must use a reviewed runtime primitive for secret comparison. Argon2 vector coverage checks parameter mapping and output only. It does not replace independent cryptographic review or define product password-storage policy.
- Reliability and performance: `Task` converts rejections at one public boundary and preserves laziness. `Match` type operations stay limited to supported patterns and receive compile-time performance checks. `randomInt` uses small `Uint8Array` buffers and `BigInt` arithmetic to avoid bias and unsafe Number math. Shipping compiler comments increases package bytes; correctness takes priority, and downstream bundlers may remove them.
- Compatibility and migration: `Crypto.timingSafeEqual` remains callable as a deprecated alias for the beta period. No release version or package export changes as part of the fix. Keep the beta marker until the release gate passes and maintainers complete a consumer review.

## Verification
- Tests: Run focused tests for each increment, the complete unit and type suites, build and package smoke checks, and runtime checks on supported Node and Bun versions. Run Argon2 vectors on each runtime that exposes the required Web Crypto operation and assert the documented unsupported result elsewhere. Compile declaration fixtures with TypeScript 5.7.2 and 7.0.2.
- Operational checks: Exercise the release version check without registry credentials and confirm it runs before pack or publish jobs. Inspect generated package contents and verify the build no longer rewrites emitted JavaScript.
- Documentation: Update the crypto comparator migration note, Argon2 runtime and vector scope, Task rejection contract, release version rule, and beta release gate.

## Risks and dependencies
| Item | Impact | Mitigation or owner |
|---|---|---|
| Recursive residual types for `Match` | TypeScript may struggle with complex nested unions or slow type checks. | Limit exact residual computation to supported finite literal patterns and add type performance checks. |
| Rejection cast to `E` | A raw rejection may not satisfy a caller's declared error type. | Document that callers needing a typed error must use `Task.fromPromise` with an error mapper. |
| Deprecated comparator alias | Existing users may continue to infer security from the old name. | Add a deprecation message and prominent docs warning. Remove the alias only in a separately approved breaking release. |
| Argon2 runtime support | Node or Bun may not expose the same native API or parameters. | Run known-answer tests only where the API exists and keep unsupported behavior explicit. |
| Removing comment stripping | Package JavaScript grows. | Measure packed size in CI and rely on consumer bundlers for optional comment removal. |
| TypeScript floor CI cost | A second compiler increases CI time and dependency setup. | Use a dedicated declaration job with exact compiler versions. |

## Open decisions and gaps
None. The implement skill can execute this plan without additional product decisions.

## Handover notes
- Source evidence comes from `.ae/audit/2026-12-17-pure-fx.md`, based on commit `4a1380429551530f67478183599082c5cec63082`; the audit did not run tests or builds.
- The current worktree already contains broad uncommitted changes. The implementer must inspect the current diff before making edits and preserve work that is unrelated to these findings.
- Do not combine this plan with the approved functional core rebuild plan at `docs/ae/plans/2026-12-12-functional-core-rebuild.md`. The rebuild plan owns the earlier Result, ResultAsync, Match feature, and Vite+ work. This plan addresses production-readiness defects found in the audit.
- A-009 is a release process condition rather than a source-code defect. Keep `0.3.0` beta status until a clean, reviewed artifact passes the listed release checks.
- Follow-up: the user requested TypeScript 6 as the minimum supported peer. The package now advertises `>=6.0.0`, and CI checks the minimum stable line with TypeScript 6.0.3 plus TypeScript 7.0.2.
