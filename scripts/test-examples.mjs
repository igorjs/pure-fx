// SPDX-License-Identifier: Apache-2.0
/**
 * Runs each example app on every runtime lane: HTTP apps and CLIs as child processes on Node and
 * Bun, and the Workers app inside Miniflare.
 *
 * Usage: node scripts/test-examples.mjs [--ci]
 * A missing runtime is skipped locally and fails the run in CI (`--ci` or the CI env var).
 */

import { spawn, spawnSync } from "node:child_process";
import { readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createCommerce, errorStatus } from "../examples/commerce/domain.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const STARTUP_TIMEOUT_MS = 15_000;
const REQUEST_TIMEOUT_MS = 5_000;
const ci = process.argv.includes("--ci") || Boolean(process.env.CI);

const MINIFLARE_TIMEOUT_MS = 30_000;

const LANES = [
  { name: "node", command: process.execPath },
  { name: "bun", command: "bun" },
];

// ── Helpers ─────────────────────────────────────────────────────────────────

const hasRuntime = command => spawnSync(command, ["--version"], { stdio: "ignore" }).status === 0;

/** Start an example and resolve with its base URL once it prints the bound port. */
const start = (lane, entry) =>
  new Promise((resolve, reject) => {
    const child = spawn(lane.command, [entry], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    const fail = reason => {
      clearTimeout(timer);
      child.kill();
      reject(new Error(`${reason}\n${output}`));
    };
    const timer = setTimeout(
      () => fail(`no port printed within ${STARTUP_TIMEOUT_MS}ms`),
      STARTUP_TIMEOUT_MS,
    );
    const onData = chunk => {
      output += chunk;
      const match = /listening on port (\d+)/.exec(output);
      if (match) {
        clearTimeout(timer);
        resolve({ child, url: `http://127.0.0.1:${match[1]}` });
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", chunk => {
      output += chunk;
    });
    child.once("error", error => fail(`failed to spawn: ${error.message}`));
    child.once("exit", code => fail(`exited early with code ${code}`));
  });

/** The port is printed before the adapter finishes binding, so poll until it accepts connections. */
const waitReady = async url => {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  for (;;) {
    try {
      await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      return;
    } catch (error) {
      if (Date.now() > deadline) throw new Error(`${url} never accepted connections: ${error.message}`);
      await new Promise(r => setTimeout(r, 50));
    }
  }
};

const stop = child =>
  new Promise(resolve => {
    // An exited child never emits "exit" again, so waiting for it would hang.
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    child.removeAllListeners("exit");
    child.once("exit", resolve);
    child.kill();
  });

const assertEqual = (actual, expected, label) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${label}: expected ${e}, got ${a}`);
};

/** Send a request and return `{ status, body }` with the body parsed when it is JSON. */
const call = async (base, method, path, body) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: typeof body === "string" ? body : body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const raw = await response.text();
  return { status: response.status, body: raw === "" ? null : JSON.parse(raw) };
};

const expectError = (res, status, tag, code, label) => {
  assertEqual(res.status, status, `${label} status`);
  assertEqual([res.body.error.tag, res.body.error.code], [tag, code], `${label} error`);
};

const commerceDomainChecks = async () => {
  let nextId = 0;
  let attempts = 0;
  const retrying = createCommerce({
    id: () => `test-${++nextId}`,
    paymentProvider: async () => {
      attempts++;
      if (attempts < 3) throw new Error("temporary provider error");
      return { accepted: true, reference: "provider-ref" };
    },
  });
  const order = retrying.createOrder({
    customerEmail: "buyer@example.com",
    items: [{ productId: "coffee", quantity: 1 }],
  });
  assertEqual(order.isOk, true, "commerce domain create order");
  const payment = await retrying.payOrder(order.value.id).run();
  assertEqual([payment.isOk, attempts, payment.value.status], [true, 3, "paid"], "commerce retries transient payment failure");
  await retrying.payOrder(order.value.id).run();
  assertEqual(attempts, 3, "commerce payment idempotency");

  const stockBefore = [...retrying.productList()].find(product => product.id === "coffee").stock;
  const invalid = retrying.createOrder({
    customerEmail: "buyer@example.com",
    items: [{ productId: "coffee", quantity: 100 }],
  });
  assertEqual(invalid.isErr, true, "commerce domain rejects excess stock");
  assertEqual([...retrying.productList()].find(product => product.id === "coffee").stock, stockBefore, "commerce failed order leaves stock unchanged");

  let circuitId = 0;
  let providerCalls = 0;
  const failing = createCommerce({
    id: () => `failure-${++circuitId}`,
    paymentProvider: async () => {
      providerCalls++;
      throw new Error("provider down");
    },
  });
  let lastPayment;
  for (let index = 0; index < 3; index++) {
    const current = failing.createOrder({
      customerEmail: "buyer@example.com",
      items: [{ productId: "coffee", quantity: 1 }],
    });
    lastPayment = await failing.payOrder(current.value.id).run();
  }
  assertEqual([providerCalls, failing.metrics().paymentCircuit], [9, "open"], "commerce circuit opens after repeated failures");
  assertEqual(errorStatus(lastPayment.error), 503, "commerce payment failure status");
};

// ── Example checks ──────────────────────────────────────────────────────────

const restApi = async base => {
  assertEqual((await call(base, "GET", "/notes")).body, [], "empty list");

  const created = await call(base, "POST", "/notes", { title: "first" });
  assertEqual(created.status, 201, "create status");
  assertEqual(created.body, { id: "1", title: "first", body: "" }, "create body");

  assertEqual((await call(base, "GET", "/notes/1")).body, created.body, "get one");
  assertEqual((await call(base, "GET", "/notes")).body, [created.body], "list one");

  const patched = await call(base, "PATCH", "/notes/1", { body: "hello" });
  assertEqual(patched.status, 200, "patch status");
  assertEqual(patched.body, { id: "1", title: "first", body: "hello" }, "patch body");

  expectError(await call(base, "PATCH", "/notes/1", { title: "  " }), 400, "ValidationFailed", "VALIDATION_FAILED", "patch blank title");
  expectError(await call(base, "PATCH", "/notes/1", "{not json"), 400, "ValidationFailed", "VALIDATION_FAILED", "patch malformed JSON");
  assertEqual((await call(base, "GET", "/notes/1")).body, patched.body, "invalid patch changed nothing");

  const deleted = await call(base, "DELETE", "/notes/1");
  assertEqual(deleted.status, 204, "delete status");
  expectError(await call(base, "GET", "/notes/1"), 404, "NoteNotFound", "NOTE_NOT_FOUND", "get deleted");

  expectError(await call(base, "GET", "/notes/99"), 404, "NoteNotFound", "NOTE_NOT_FOUND", "get missing");
  expectError(await call(base, "PATCH", "/notes/99", {}), 404, "NoteNotFound", "NOTE_NOT_FOUND", "patch missing");
  expectError(await call(base, "DELETE", "/notes/99"), 404, "NoteNotFound", "NOTE_NOT_FOUND", "delete missing");
  expectError(await call(base, "POST", "/notes", { title: 5 }), 400, "ValidationFailed", "VALIDATION_FAILED", "wrong type");
  expectError(await call(base, "POST", "/notes", { title: "  " }), 400, "ValidationFailed", "VALIDATION_FAILED", "blank title");
  expectError(await call(base, "POST", "/notes", "{not json"), 400, "ValidationFailed", "VALIDATION_FAILED", "malformed JSON");
  assertEqual((await call(base, "GET", "/notes")).body, [], "invalid input stored nothing");
};

const commerceApi = async base => {
  const products = await call(base, "GET", "/products");
  assertEqual(products.body.length, 3, "commerce catalog");
  assertEqual(products.body[0].id, "coffee", "commerce first product");

  const created = await call(base, "POST", "/orders", {
    customerEmail: "buyer@example.com",
    items: [
      { productId: "coffee", quantity: 2 },
      { productId: "mug", quantity: 1 },
    ],
  });
  assertEqual(created.status, 201, "commerce create status");
  assertEqual([created.body.totalCents, created.body.total, created.body.status], [6000, "60.00", "pending"], "commerce order summary");
  const id = created.body.id;

  assertEqual((await call(base, "GET", `/orders/${id}`)).body, created.body, "commerce get order");
  expectError(await call(base, "POST", "/orders", {
    customerEmail: "bad-email",
    items: [{ productId: "coffee", quantity: 1 }],
  }), 400, "InvalidInput", "INVALID_INPUT", "commerce invalid email");
  expectError(await call(base, "POST", "/orders", {
    customerEmail: "buyer@example.com",
    items: [{ productId: "unknown", quantity: 1 }],
  }), 404, "ProductNotFound", "PRODUCT_NOT_FOUND", "commerce missing product");
  expectError(await call(base, "POST", "/orders", {
    customerEmail: "buyer@example.com",
    items: [{ productId: "coffee", quantity: 100 }],
  }), 409, "OutOfStock", "OUT_OF_STOCK", "commerce stock validation");

  const paid = await call(base, "POST", `/orders/${id}/pay`);
  assertEqual([paid.status, paid.body.status, paid.body.total], [200, "paid", "60.00"], "commerce payment");
  assertEqual((await call(base, "POST", `/orders/${id}/pay`)).body, paid.body, "commerce idempotent payment");
  assertEqual((await call(base, "GET", "/metrics")).body.paymentAttempts, 1, "commerce payment attempts");

  const cancellable = await call(base, "POST", "/orders", {
    customerEmail: "buyer@example.com",
    items: [{ productId: "filter", quantity: 2 }],
  });
  assertEqual(cancellable.status, 201, "commerce second order");
  const cancelled = await call(base, "POST", `/orders/${cancellable.body.id}/cancel`, { reason: "changed mind" });
  assertEqual([cancelled.status, cancelled.body.status], [200, "cancelled"], "commerce cancellation");
  expectError(await call(base, "POST", `/orders/${cancellable.body.id}/pay`), 409, "InvalidOrderState", "INVALID_ORDER_STATE", "commerce pay cancelled");

  const eventTags = (await call(base, "GET", "/events")).body.map(event => event.tag);
  assertEqual(eventTags, ["OrderCreated", "PaymentCompleted", "OrderCreated", "OrderCancelled"], "commerce event history");
  assertEqual((await call(base, "GET", "/events/summary")).body, {
    total: 4,
    OrderCreated: 2,
    PaymentCompleted: 1,
    OrderCancelled: 1,
  }, "commerce streamed event summary");
  assertEqual((await call(base, "GET", "/orders")).body.length, 2, "commerce order list");
  expectError(await call(base, "GET", "/orders/missing"), 404, "OrderNotFound", "ORDER_NOT_FOUND", "commerce missing order");
};

/** HTTP examples: one entry per example, each with its own process and data. */
const EXAMPLES = [
  { name: "rest-api", entry: "examples/rest-api/server.mjs", check: restApi },
  { name: "commerce", entry: "examples/commerce/server.mjs", check: commerceApi },
];

// ── CLI example ─────────────────────────────────────────────────────────────

const CLI_ENTRY = "examples/cli/notes-cli.mjs";
const USER_ERROR_EXIT_CODE = 2;
const DEFECT_EXIT_CODE = 1;

const runCli = (lane, args, env = {}, entry = CLI_ENTRY) => {
  const run = spawnSync(lane.command, [entry, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: REQUEST_TIMEOUT_MS,
    env: { ...process.env, ...env },
  });
  return { code: run.status, stdout: run.stdout, stderr: run.stderr };
};

const assertIncludes = (text, part, label) => {
  if (!text.includes(part)) throw new Error(`${label}: expected ${JSON.stringify(text)} to include ${JSON.stringify(part)}`);
};

const cliChecks = lane => {
  const ok = runCli(lane, ["add", "buy milk", "--tag", "home"]);
  assertEqual(ok.code, 0, "success exit code");
  assertEqual(ok.stdout.trim(), "[home] buy milk", "success stdout");

  const missing = runCli(lane, ["add"]);
  assertEqual(missing.code, USER_ERROR_EXIT_CODE, "missing title exit code");
  assertIncludes(missing.stderr, "title: expected string", "missing title stderr");

  const unknown = runCli(lane, ["remove", "x"]);
  assertEqual(unknown.code, USER_ERROR_EXIT_CODE, "unknown command exit code");
  assertIncludes(unknown.stderr, 'unknown command "remove"', "unknown command stderr");

  const crash = runCli(lane, ["add", "x"], { NOTES_CLI_CRASH: "1" });
  assertEqual(crash.code, DEFECT_EXIT_CODE, "unexpected error exit code");
  assertIncludes(crash.stderr, "unexpected error: crash requested", "unexpected error stderr");
};

const commerceCliChecks = lane => {
  const commerceEntry = "examples/commerce/cli.mjs";
  const catalog = runCli(lane, ["catalog"], {}, commerceEntry);
  assertEqual(catalog.code, 0, "commerce CLI catalog exit code");
  assertIncludes(catalog.stdout, "House coffee beans", "commerce CLI catalog output");

  const demo = runCli(lane, ["demo"], {}, commerceEntry);
  assertEqual(demo.code, 0, "commerce CLI demo exit code");
  assertIncludes(demo.stdout, '"status": "paid"', "commerce CLI demo payment");
};

// ── Workers example ─────────────────────────────────────────────────────────

const WORKER_SOURCE = "examples/workers-app/worker.mjs";
const WORKER_TMP = ".tmp-worker-example.mjs";
const ENV_GREETING = "hello-from-env";

const workersChecks = async mf => {
  const get = async (path, init) => {
    const res = await mf.dispatchFetch(`http://localhost${path}`, init);
    return { status: res.status, body: await res.json() };
  };
  const post = body =>
    get("/items", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });

  assertEqual((await get("/items")).body, [], "empty list");
  const created = await post({ name: "first" });
  assertEqual([created.status, created.body], [201, { id: "1", name: "first" }], "create");
  assertEqual((await get("/items")).body, [created.body], "list one");
  assertEqual((await get("/items/1")).body, created.body, "get one");
  expectError(await get("/items/99"), 404, "ItemNotFound", "ITEM_NOT_FOUND", "unknown id");
  expectError(await post({ name: 5 }), 400, "ValidationFailed", "VALIDATION_FAILED", "wrong type");
  expectError(await post("{not json"), 400, "ValidationFailed", "VALIDATION_FAILED", "malformed JSON");
  assertEqual((await get("/greeting")).body, { greeting: ENV_GREETING }, "env binding");
};

/** Load the worker in a fresh Miniflare instance without nodejs_compat. */
const runWorkers = async () => {
  const { Miniflare } = await import("miniflare");
  const { esModules } = await import("./miniflare-modules.mjs");
  // Miniflare cannot resolve bare package names, so point them at the built dist/.
  const source = (await readFile(`${ROOT}${WORKER_SOURCE}`, "utf8"))
    .replace('"@igorjs/pure-fx/runtime/adapter/workers"', '"./dist/runtime/adapter/workers.js"')
    .replace('"@igorjs/pure-fx"', '"./dist/index.js"');
  const tmpPath = `${ROOT}${WORKER_TMP}`;
  await writeFile(tmpPath, source);
  let mf;
  try {
    mf = new Miniflare({
      modules: esModules(tmpPath, `${ROOT}dist`),
      modulesRoot: ROOT,
      compatibilityDate: "2024-01-01",
      bindings: { GREETING: ENV_GREETING },
    });
    await Promise.race([
      workersChecks(mf),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`timed out after ${MINIFLARE_TIMEOUT_MS}ms`)), MINIFLARE_TIMEOUT_MS).unref(),
      ),
    ]);
  } finally {
    await mf?.dispose();
    await rm(tmpPath, { force: true });
  }
};

const hasMiniflare = async () => {
  try {
    await import("miniflare");
    return true;
  } catch {
    return false;
  }
};

// ── Runner ──────────────────────────────────────────────────────────────────

await commerceDomainChecks();
console.log("ok   commerce domain");

const runLane = async lane => {
  for (const example of EXAMPLES) {
    const { child, url } = await start(lane, example.entry);
    try {
      await waitReady(url);
      await example.check(url);
    } finally {
      await stop(child);
    }
    console.log(`ok   ${lane.name} ${example.name}`);
  }
  cliChecks(lane);
  console.log(`ok   ${lane.name} cli`);
  commerceCliChecks(lane);
  console.log(`ok   ${lane.name} commerce-cli`);
};

let passed = 0;
let skipped = 0;
const failures = [];

for (const lane of LANES) {
  if (!hasRuntime(lane.command)) {
    if (ci) {
      failures.push(`${lane.name} lane: runtime "${lane.command}" is not installed`);
    } else {
      skipped++;
      console.log(`skip ${lane.name}: runtime not installed`);
    }
    continue;
  }
  try {
    await runLane(lane);
    passed++;
  } catch (error) {
    failures.push(`${lane.name} lane: ${error.message}`);
  }
}

if (await hasMiniflare()) {
  try {
    await runWorkers();
    console.log("ok   workers workers-app");
    passed++;
  } catch (error) {
    failures.push(`workers lane: ${error.message}`);
  }
} else if (ci) {
  failures.push('workers lane: package "miniflare" is not installed');
} else {
  skipped++;
  console.log("skip workers: miniflare not installed");
}

console.log(`lanes: ${passed} passed, ${failures.length} failed, ${skipped} skipped`);
for (const failure of failures) console.error(`FAIL ${failure}`);
process.exit(failures.length === 0 ? 0 : 1);
