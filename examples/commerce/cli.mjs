// SPDX-License-Identifier: Apache-2.0
import { pathToFileURL } from "node:url";
import { Program, Task } from "@igorjs/pure-fx";
import { createCommerce } from "./domain.mjs";

const exampleOrder = {
  customerEmail: "buyer@example.com",
  items: [
    { productId: "coffee", quantity: 2 },
    { productId: "mug", quantity: 1 },
  ],
};

const run = (args, commerce) => {
  const [command] = args;
  if (command === "catalog") {
    return Task.of(JSON.stringify([...commerce.productList()], null, 2));
  }
  if (command === "demo") {
    return Task.fromResult(commerce.createOrder(exampleOrder)).flatMap(order =>
      commerce.payOrder(order.id).map(paid => JSON.stringify(paid, null, 2)),
    );
  }
  return Task.fromPromise(
    async () => {
      throw new TypeError("Usage: commerce <catalog|demo>");
    },
    error => ({ tag: "UsageError", message: error.message }),
  );
};

export const runCli = async (args = process.argv.slice(2), commerce = createCommerce()) => {
  const program = Program("commerce-cli", () => run(args, commerce));
  const result = await program.execute();
  return result.match({
    Ok: output => {
      process.stdout.write(`${output}\n`);
      return 0;
    },
    Err: error => {
      process.stderr.write(`${error.message ?? String(error)}\n`);
      return error.tag === "UsageError" ? 2 : 1;
    },
  });
};

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await runCli();
}
