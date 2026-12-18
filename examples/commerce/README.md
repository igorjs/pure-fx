# Pure FX Commerce

A runnable sample commerce service with an HTTP API and a CLI. The service uses in-memory data and a simulated payment provider, so it runs without credentials or external services. It demonstrates how Pure FX modules fit together in a small application. It is a learning example, not a production payment or persistence layer.

## Run on Node or Bun

Build Pure FX from the repository root, then start either entry point:

```sh
pnpm run build
node examples/commerce/server.mjs
bun examples/commerce/server.mjs

node examples/commerce/cli.mjs catalog
bun examples/commerce/cli.mjs demo
```

The server reads `PORT` and defaults to `3000`. Send `SIGINT` or `SIGTERM` for graceful shutdown. It binds to `127.0.0.1` by default.

## HTTP routes

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Process health check |
| `GET` | `/products` | Cached immutable product catalog |
| `GET` | `/orders` | List orders |
| `POST` | `/orders` | Validate and reserve inventory for an order |
| `GET` | `/orders/:id` | Read one order |
| `POST` | `/orders/:id/pay` | Charge the simulated provider with retry and circuit-breaker protection |
| `POST` | `/orders/:id/cancel` | Cancel a pending order and return its stock |
| `GET` | `/events` | Read recent domain events |
| `GET` | `/events/summary` | Stream-reduce recent events into a count summary |
| `GET` | `/metrics` | Read service counters and payment circuit state |

Example flow:

```sh
BASE=http://127.0.0.1:3000
curl "$BASE/products"
curl -i -X POST "$BASE/orders" -H 'content-type: application/json' \
  -d '{"customerEmail":"buyer@example.com","items":[{"productId":"coffee","quantity":2}]}'
curl -X POST "$BASE/orders/<id>/pay"
curl "$BASE/metrics"
```

`POST /orders` validates untrusted JSON before reserving any stock. A failed order leaves inventory unchanged. Payment uses the order ID as an idempotency key. Retrying an already paid order returns the paid order without charging again. The sample stores all data in process memory; restarting the server clears it.

## Pure FX features in the example

- `Schema`, `Int32`, and `UInt32` validate request shapes and bounded quantities at the HTTP boundary.
- `Result` and `ErrType` carry typed domain failures into consistent HTTP status codes.
- `Task` composes request parsing, domain operations, and payment work without throwing expected failures.
- `HashMap`, `Record`, and `List` keep catalog, order, and event updates immutable.
- `ADT`, `Match`, and `StateMachine` model order events and legal order transitions.
- `Cache` avoids rebuilding the catalog on every read.
- `Stream` reduces the event history into summary counts.
- `RateLimiter`, `Retry`, and `CircuitBreaker` protect the payment boundary.
- `Codec` converts integer cents into a stable decimal string for display.
- `Crypto.uuidV7` creates time-sortable order IDs.
- `Config`, `Logger`, `Program`, and the Node/Bun server adapters cover startup, runtime configuration, logs, and shutdown.

Runtime-specific imports stay at the server and CLI boundaries. The domain module depends on Pure FX and web-standard values only. The tests run the same HTTP and CLI scenarios on Node and Bun.

## Tests

From the repository root:

```sh
pnpm run build
pnpm run test:examples
```
