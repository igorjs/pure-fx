// SPDX-License-Identifier: Apache-2.0
import { pathToFileURL } from "node:url";
import { Config, json, Ok, Schema, Server, Task } from "@igorjs/pure-fx";
import { bunAdapter } from "@igorjs/pure-fx/runtime/adapter/bun";
import { nodeAdapter } from "@igorjs/pure-fx/runtime/adapter/node";
import {
  CreateOrderSchema,
  createCommerce,
  errorBody,
  errorStatus,
  InvalidInput,
} from "./domain.mjs";

const PortSchema = Schema.string
  .default("3000")
  .transform(Number)
  .refine(port => Number.isInteger(port) && port >= 0 && port <= 65_535, "valid TCP port");

const readJson = request =>
  Task.fromPromise(
    () => request.json(),
    () => InvalidInput("request body must contain valid JSON"),
  );

const respond = task =>
  Task(async () => {
    const result = await task.run();
    const response = result.match({
      Ok: value => value,
      Err: error => json(errorBody(error), { status: errorStatus(error) }),
    });
    return Ok(response);
  });

const parseBody = (request, schema) =>
  readJson(request).flatMap(value =>
    Task.fromResult(
      schema.parse(value).mapErr(problem =>
        InvalidInput(
          `${problem.path.join(".") || "body"}: expected ${problem.expected}, received ${problem.received}`,
          { path: problem.path },
        ),
      ),
    ),
  );

export const createApp = (commerce = createCommerce()) => {
  const CancelOrderSchema = Schema.object({ reason: Schema.string.default("customer request") });

  return Server("commerce")
    .get("/health", () => json({ status: "ok", service: "pure-fx-commerce" }))
    .get("/products", () => json([...commerce.productList()]))
    .get("/orders", () => json([...commerce.listOrders()]))
    .get("/orders/:id", ctx => respond(Task.fromResult(commerce.getOrder(ctx.params.id)).map(json)))
    .post("/orders", ctx =>
      respond(
        parseBody(ctx.req, CreateOrderSchema).flatMap(input =>
          Task.fromResult(commerce.createOrder(input)).map(order => json(order, { status: 201 })),
        ),
      ),
    )
    .post("/orders/:id/pay", ctx =>
      respond(commerce.payOrder(ctx.params.id).map(order => json(order))),
    )
    .post("/orders/:id/cancel", ctx =>
      respond(
        parseBody(ctx.req, CancelOrderSchema).flatMap(({ reason }) =>
          Task.fromResult(commerce.cancelOrder(ctx.params.id, reason)).map(json),
        ),
      ),
    )
    .get("/events", () => json([...commerce.events()]))
    .get("/events/summary", () =>
      respond(
        Task(async () => {
          const summary = await commerce.eventSummary().run();
          return summary.map(json);
        }),
      ),
    )
    .get("/metrics", () => json(commerce.metrics()));
};

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const config = Config.from({ PORT: PortSchema }).loadFrom({ PORT: process.env.PORT });
  if (config.isErr) {
    process.stderr.write(`Invalid PORT: ${config.error.expected}\n`);
    process.exitCode = 2;
  } else {
    const adapter = globalThis.Bun ? bunAdapter : nodeAdapter;
    await createApp()
      .listen({
        port: config.value.PORT,
        hostname: "127.0.0.1",
        onListen: address => process.stdout.write(`listening on port ${address.port}\n`),
      }, adapter)
      .run();
  }
}
