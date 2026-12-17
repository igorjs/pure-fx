# Pure FX foundation follow-up

Status: draft

This plan records audit items that need architecture decisions or external configuration after the implementation work. The audit reports under `.ae/audit/` remain read-only evidence.

## Completed in the current worktree

- A-001: generated and imported secret/private keys default to non-extractable, with explicit export opt-in; public keys remain extractable.
- A-002: zipped iterators are closed and `Stream.fromReadable` cancels on early consumer exit.
- A-003 (partial): `Task.timeout` clears its timer on either settlement. Timeout and race do not yet cancel losing work.
- A-004/A-005: schema numbers reject non-finite values and global/sticky regex validation is deterministic. `Num` follows the finite number contract.
- A-006: `Task.flatMap` and `Env.flatMap` union downstream error types.
- A-007: `SchemaType` implements the Standard Schema v1 protocol without a runtime dependency.
- A-010: comparison and runtime/crypto support claims were corrected; comparisons focus on project design lessons, not unsourced benchmark claims.
- A-011 (repository side): CI has an aggregate `integration / all-runtimes` status requiring all configured lanes to pass.
- Numeric scalar proposal: public `Int8/16/32/64`, `UInt8/16/32/64`, and `Float32/64` TypeDefs validate their ranges. `Int` and `UInt` now match the 32-bit ranges; 64-bit values use `bigint`. `Num` remains available but deprecated for compatibility.

## Remaining decisions and work

| Item                                     | Next step                                                                                                                                                     | Why it remains                                                                                                                                 |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Task cancellation and scopes             | Design a signal-aware Task execution contract, then add cancellation for timeout/race where the producer supports `AbortSignal`.                              | Arbitrary promise producers cannot be stopped safely without a public contract; changing Task semantics is an API design task.                 |
| TypeScript floor                         | Done in this worktree: peer range and CI declaration check now start at TypeScript 6.0.2.                                                                     | TypeScript 6.0.2 is the earliest stable 6.0 release listed by the official release history; TypeScript 6.0.0 was beta.                         |
| Pure Stack boundaries                    | Decide shared contracts for effects, errors, schemas, runtime capabilities, package ownership, and dependency direction for Pure FX, Pure Test, and Pure ORM. | Cross-package integration needs decisions from the product architecture, not ad hoc APIs in this repo.                                         |
| Branch protection                        | Require `integration / all-runtimes` in the GitHub ruleset.                                                                                                   | Workflow changes cannot update the external repository ruleset; docs record the current required check.                                        |
| Module format                            | Decide whether ESM-only is the intended Pure Stack contract or whether CommonJS consumers are in scope.                                                       | Adding CJS changes package output and consumer support commitments.                                                                            |
| Browser and deployed Workers portability | Add representative whole-application tests for each promised capability profile.                                                                              | Current Chromium lane covers a core smoke test and Workers lane uses Miniflare; neither proves arbitrary apps run unchanged in deployed hosts. |

## Acceptance criteria

- Task cancellation is explicit about cooperative cancellation and cleanup semantics.
- The TypeScript peer range matches the lowest compiler version actually tested.
- Pure Stack contracts are documented before Pure Test or Pure ORM depends on them.
- The GitHub ruleset requires the aggregate runtime status.
- Module format and browser/Workers portability claims match tested consumer scenarios.
