# Pure FX Documentation

Functional application framework for TypeScript. Zero dependencies. Errors as values. Immutability at runtime.

## Modules

| Module      | Description                                                                                                                                                            | Doc                      |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| **Core**    | Result, Option, Validation, pipe, flow, Match, Eq, Ord, State, Lens, Prism, Traversal, Iso, LensOptional                                                               | [core.md](core.md)       |
| **Data**    | Record, List, NonEmptyList, HashMap, Schema, Codec, ADT, StableVec                                                                                                     | [data.md](data.md)       |
| **Types**   | ErrType, Duration, Cron, Type (nominal)                                                                                                                                | [types.md](types.md)     |
| **Async**   | Task, ResultAsync, Stream, Lazy, Env, Channel, Timer, Retry, CircuitBreaker, Semaphore, Mutex, RateLimiter, Cache, StateMachine, EventEmitter, Pool, Queue, CronRunner | [async.md](async.md)     |
| **IO**      | File, Command, Json, Crypto, Encoding, Compression, Clone, Url, Dns, Net, Client, Terminal, WebSocket, FFI                                                             | [io.md](io.md)           |
| **Runtime** | Server, Program, Logger, Config, Os, Process, Path, Eol, Platform                                                                                                      | [runtime.md](runtime.md) |

## Quick Start

```bash
npm install @igorjs/pure-fx
```

```ts
import { Ok, Err, pipe, Task, Schema, File } from "@igorjs/pure-fx";

// Or import specific modules for smaller bundles:
import { Ok, Err, pipe } from "@igorjs/pure-fx/core";
import { Schema, HashMap } from "@igorjs/pure-fx/data";
import { Task } from "@igorjs/pure-fx/async";
import { File, FFI } from "@igorjs/pure-fx/io";
```

## Principles

1. **Errors are values**: `Result<T, E>` instead of try/catch. Every fallible operation returns its error in the type.
2. **Immutability at runtime**: Records and Lists are deep-frozen. Mutations throw TypeError.
3. **Lazy async**: Task and Stream describe computations. Nothing runs until `.run()`.
4. **Zero dependencies**: Everything is built from scratch. No node_modules to audit.
5. **Multi-runtime**: CI-tested on Node.js 22+, Bun, Cloudflare Workers, and Chromium.
6. **Batteries included**: A Web Crypto facade, with host-specific IO exposed through runtime adapters and documented support limits.

## Examples

- [Commerce application](../examples/commerce): a runnable order service with HTTP and CLI entry points, typed validation, immutable data, and payment resilience. The same API and CLI scenarios run on Node and Bun.
- [REST API](../examples/rest-api): a small CRUD service built with Server, Schema, Result, and Task.
- [Workers app](../examples/workers-app): a web-standard request handler tested in Miniflare.
- [CLI](../examples/cli): argument validation and explicit process exit codes.

## Runtime Compatibility

CI-tested on 6 environments:

| Runtime                | Unit Tests | Integration Tests        |
| ---------------------- | ---------- | ------------------------ |
| Node.js 22             | 1462       | 337 (runtime + web)      |
| Node.js 24             | -          | 337                      |
| Node.js 26             | -          | 337 (with `--allow-ffi`) |
| Bun                    | -          | 337                      |
| CF Workers (miniflare) | -          | 249 (web)                |
| Chromium (Playwright)  | -          | 249 (web)                |

Pure and web modules work everywhere. Runtime-dependent modules (File, Command, Os, Process, FFI) detect the runtime via `globalThis` and return `Err`/`None` in restricted environments. They never throw.

## Building

```bash
pnpm run lint          # Vite+ lint and type-aware checks
pnpm run check         # TypeScript 7 type check
pnpm run build         # Build to dist/
pnpm test              # Unit tests (pure-test)
pnpm run test:types    # Type tests (compile-time safety)
node scripts/release.mjs minor  # Bump, changelog, tag, push, GitHub release
```

---

Next: [Core](core.md)
