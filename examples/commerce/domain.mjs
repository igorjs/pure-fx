// SPDX-License-Identifier: Apache-2.0
import {
  ADT,
  Cache,
  CircuitOpen,
  CircuitBreaker,
  Codec,
  Crypto,
  Duration,
  Err,
  ErrType,
  HashMap,
  Int32,
  List,
  Logger,
  Match,
  Ok,
  RateLimiter,
  RateLimited,
  Record,
  ResultAsync,
  Retry,
  Schema,
  StateMachine,
  Stream,
  Task,
  UInt32,
} from "@igorjs/pure-fx";

export const InvalidInput = ErrType("InvalidInput", "INVALID_INPUT");
export const ProductNotFound = ErrType("ProductNotFound", "PRODUCT_NOT_FOUND");
export const OutOfStock = ErrType("OutOfStock", "OUT_OF_STOCK");
export const OrderNotFound = ErrType("OrderNotFound", "ORDER_NOT_FOUND");
export const InvalidOrderState = ErrType("InvalidOrderState", "INVALID_ORDER_STATE");
export const PaymentUnavailable = ErrType("PaymentUnavailable", "PAYMENT_UNAVAILABLE");

const ProductSchema = Schema.object({
  id: Schema.string.refine(value => value.trim().length > 0, "non-empty product id"),
  name: Schema.string.refine(value => value.trim().length > 0, "non-empty product name"),
  priceCents: UInt32.schema,
  stock: Int32.schema.refine(value => value >= 0, "non-negative stock"),
});

export const CreateOrderSchema = Schema.object({
  customerEmail: Schema.email,
  items: Schema.array(
    Schema.object({
      productId: Schema.string,
      quantity: Int32.schema.refine(value => value > 0 && value <= 100, "quantity from 1 to 100"),
    }),
  ).refine(items => items.length > 0, "at least one item"),
});

export const OrderEvent = ADT({
  OrderCreated: (orderId, totalCents) => ({ orderId, totalCents }),
  PaymentCompleted: (orderId, paymentReference) => ({ orderId, paymentReference }),
  OrderCancelled: (orderId, reason) => ({ orderId, reason }),
});

const OrderLifecycle = ADT({
  Pending: null,
  Paid: paymentReference => ({ paymentReference }),
  Cancelled: reason => ({ reason }),
});

const orderTransitions = StateMachine({
  initial: "pending",
  states: { pending: {}, paid: {}, cancelled: {} },
  transitions: {
    pending: { PAY: "paid", CANCEL: "cancelled" },
  },
});

export const MoneyCodec = Codec.fromSchema(
  Schema.number.refine(value => Number.isSafeInteger(value) && value >= 0, "non-negative cents"),
  cents => (cents / 100).toFixed(2),
);

const SEEDED_PRODUCTS = List([
  Record({ id: "coffee", name: "House coffee beans", priceCents: 1800, stock: 40 }),
  Record({ id: "mug", name: "Ceramic mug", priceCents: 2400, stock: 25 }),
  Record({ id: "filter", name: "Reusable filter", priceCents: 900, stock: 60 }),
]);
const PAYMENT_RETRY = Retry.policy()
  .maxAttempts(3)
  .exponentialBackoff(Duration.milliseconds(2))
  .shouldRetry(error => !PaymentUnavailable.is(error) || error.metadata.retryable !== false)
  .build();
const CACHE_TTL = Duration.seconds(30);
const logger = Logger.create({ name: "commerce", level: "warn", sink: Logger.silent });

const statusLabel = lifecycle =>
  Match(lifecycle)
    .with({ tag: "Pending" }, () => "pending")
    .with({ tag: "Paid" }, () => "paid")
    .with({ tag: "Cancelled" }, () => "cancelled")
    .exhaustive();

const schemaFailure = problem =>
  InvalidInput(`${problem.path.join(".") || "body"}: expected ${problem.expected}, received ${problem.received}`, {
    path: problem.path,
  });

const toPublicOrder = order => ({
  id: order.id,
  customerEmail: order.customerEmail,
  items: order.items.toJSON(),
  totalCents: order.totalCents,
  total: MoneyCodec.encode(order.totalCents),
  status: statusLabel(order.lifecycle),
  createdAt: order.createdAt,
  ...(order.paymentReference === undefined ? {} : { paymentReference: order.paymentReference }),
  ...(order.paidAt === undefined ? {} : { paidAt: order.paidAt }),
});

/** Build an in-memory commerce service with replaceable payment and clock boundaries. */
export const createCommerce = ({
  paymentProvider = async () => ({ accepted: true }),
  now = () => new Date().toISOString(),
  id = () => Crypto.uuidV7().unwrap(),
} = {}) => {
  let products = HashMap.of(
    [...SEEDED_PRODUCTS].map(product => {
      const parsed = ProductSchema.parse(product.toJSON());
      if (parsed.isErr) throw new TypeError(`Invalid seeded product: ${parsed.error.expected}`);
      return [product.id, Record(parsed.value)];
    }),
  );
  let orders = HashMap.empty();
  let recentEvents = List([]);
  let paymentAttempts = 0;
  const catalogCache = Cache.create({ ttl: CACHE_TTL, maxSize: 1 });
  const paymentLimiter = RateLimiter.create({
    capacity: 20,
    refillRate: 20,
    refillInterval: Duration.seconds(1),
  });
  const paymentBreaker = CircuitBreaker.create({
    failureThreshold: 3,
    successThreshold: 1,
    timeout: Duration.seconds(10),
  });

  const recordEvent = event => {
    recentEvents = recentEvents.append(Record({ ...event, at: now() }));
    if (recentEvents.length > 100) recentEvents = recentEvents.slice(1);
  };

  const productList = () => {
    const cached = catalogCache.get("all");
    if (cached.isSome) return cached.value;
    const list = List([...products].map(([, product]) => product.toJSON()));
    catalogCache.set("all", list);
    return list;
  };

  const getProduct = productId =>
    products.get(productId).toResult(ProductNotFound(`product ${productId} does not exist`, { productId }));

  const createOrder = input => {
    const parsed = CreateOrderSchema.parse(input).mapErr(schemaFailure);
    if (parsed.isErr) return parsed;

    const stockChanges = new Map();
    const lines = [];
    let totalCents = 0;
    for (const request of parsed.value.items) {
      const result = getProduct(request.productId);
      if (result.isErr) return result;
      const product = result.value;
      const available = stockChanges.get(product.id) ?? product.stock;
      if (request.quantity > available) {
        return Err(OutOfStock(`${product.name} has only ${available} units available`, {
          productId: product.id,
          available,
          requested: request.quantity,
        }));
      }
      const lineTotalCents = product.priceCents * request.quantity;
      totalCents += lineTotalCents;
      if (!Number.isSafeInteger(totalCents)) {
        return Err(InvalidInput("order total exceeds the safe integer range"));
      }
      stockChanges.set(product.id, available - request.quantity);
      lines.push({
        productId: product.id,
        name: product.name,
        quantity: request.quantity,
        unitPriceCents: product.priceCents,
        lineTotalCents,
      });
    }

    for (const [productId, stock] of stockChanges) {
      const product = products.get(productId).unwrap();
      products = products.set(productId, product.merge({ stock }));
    }
    catalogCache.delete("all");

    const orderId = id();
    const order = Record({
      id: orderId,
      customerEmail: parsed.value.customerEmail,
      items: lines,
      totalCents,
      lifecycle: OrderLifecycle.Pending(),
      createdAt: now(),
    });
    orders = orders.set(orderId, order);
    recordEvent(OrderEvent.OrderCreated(orderId, totalCents));
    logger.info("order created", { orderId, totalCents });
    return Ok(toPublicOrder(order));
  };

  const findOrder = orderId => orders.get(orderId).toResult(OrderNotFound(`order ${orderId} does not exist`, { orderId }));

  const payOrder = orderId => Task(async () => {
    const found = findOrder(orderId);
    if (found.isErr) return found;
    const order = found.value;
    if (order.lifecycle.tag === "Paid") return Ok(toPublicOrder(order));
    if (order.lifecycle.tag !== "Pending") {
      return Err(InvalidOrderState(`order ${orderId} cannot be paid from ${statusLabel(order.lifecycle)}`));
    }

    const paymentTask = paymentLimiter.wrap(Task(async () => {
      paymentAttempts++;
      const callProvider = ResultAsync.fromThrowable(
        paymentProvider,
        () => PaymentUnavailable("payment provider request failed", { orderId: order.id, retryable: true }),
      );
      return callProvider({
        orderId: order.id,
        amountCents: order.totalCents,
        idempotencyKey: order.id,
      })
        .andThen(response =>
          response.accepted
            ? Ok(response.reference ?? `pay-${order.id}`)
            : Err(PaymentUnavailable("payment provider declined the order", { orderId: order.id, retryable: false })),
        )
        .toTask()
        .run();
    }));
    const retried = Retry.apply(PAYMENT_RETRY, paymentTask);
    const paid = await paymentBreaker.protect(retried).run();
    if (paid.isErr) return paid;

    const transitioned = orderTransitions.send("pending", undefined, "PAY");
    if (transitioned.isErr) {
      return Err(InvalidOrderState(`order ${orderId} cannot transition to paid`));
    }
    const updated = order.merge({
      lifecycle: OrderLifecycle.Paid(paid.value),
      paidAt: now(),
      paymentReference: paid.value,
    });
    orders = orders.set(orderId, updated);
    recordEvent(OrderEvent.PaymentCompleted(orderId, paid.value));
    logger.info("payment completed", { orderId, paymentReference: paid.value });
    return Ok(toPublicOrder(updated));
  });

  const cancelOrder = (orderId, reason = "customer request") => {
    const found = findOrder(orderId);
    if (found.isErr) return found;
    const order = found.value;
    if (order.lifecycle.tag !== "Pending") {
      return Err(InvalidOrderState(`order ${orderId} cannot be cancelled from ${statusLabel(order.lifecycle)}`));
    }
    const transitioned = orderTransitions.send("pending", undefined, "CANCEL");
    if (transitioned.isErr) return Err(InvalidOrderState(`order ${orderId} cannot transition to cancelled`));
    for (const line of order.items.toJSON()) {
      const product = products.get(line.productId).unwrap();
      products = products.set(line.productId, product.merge({ stock: product.stock + line.quantity }));
    }
    catalogCache.delete("all");
    const cancelled = order.merge({ lifecycle: OrderLifecycle.Cancelled(reason), cancelledAt: now() });
    orders = orders.set(orderId, cancelled);
    recordEvent(OrderEvent.OrderCancelled(orderId, reason));
    return Ok(toPublicOrder(cancelled));
  };

  const getOrder = orderId => findOrder(orderId).map(toPublicOrder);
  const listOrders = () => List([...orders].map(([, order]) => toPublicOrder(order)));
  const events = () => recentEvents;
  const eventSummary = () =>
    Stream.fromArray([...recentEvents]).reduce(
      (summary, event) => ({
        total: summary.total + 1,
        OrderCreated: summary.OrderCreated + Number(event.tag === "OrderCreated"),
        PaymentCompleted: summary.PaymentCompleted + Number(event.tag === "PaymentCompleted"),
        OrderCancelled: summary.OrderCancelled + Number(event.tag === "OrderCancelled"),
      }),
      { total: 0, OrderCreated: 0, PaymentCompleted: 0, OrderCancelled: 0 },
    );
  const metrics = () => ({
    products: products.size,
    orders: orders.size,
    paidOrders: [...orders].filter(([, order]) => order.lifecycle.tag === "Paid").length,
    paymentAttempts,
    paymentCircuit: paymentBreaker.state(),
    cachedCatalog: catalogCache.has("all"),
  });
  const resetPaymentCircuit = () => paymentBreaker.reset();

  return Object.freeze({ productList, createOrder, payOrder, cancelOrder, getOrder, listOrders, events, eventSummary, metrics, resetPaymentCircuit });
};

export const errorStatus = error => {
  if (InvalidInput.is(error)) return 400;
  if (ProductNotFound.is(error) || OrderNotFound.is(error)) return 404;
  if (OutOfStock.is(error) || InvalidOrderState.is(error)) return 409;
  if (RateLimited.is(error)) return 429;
  if (CircuitOpen.is(error)) return 503;
  if (PaymentUnavailable.is(error)) return 503;
  return 500;
};

export const errorBody = error => ({
  error: { tag: error.tag ?? "InternalError", code: error.code ?? "INTERNAL_ERROR", message: error.message ?? String(error) },
});
