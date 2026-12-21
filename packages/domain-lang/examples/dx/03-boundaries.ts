import {
  api,
  defineBoundary,
  defineModule,
  defineProgram,
  endpoint,
  event,
  model,
  scalar,
  alias,
} from "domain-lang";

const OrderId = alias("OrderId", scalar("uuid"));
const Order = model("Order", {
  id: OrderId,
  totalCents: scalar("int"),
});
const OrderPlaced = event(
  "OrderPlaced",
  { orderId: OrderId, totalCents: scalar("int") },
  {
    description: "Integration event published by the sales boundary.",
  }
);

const getOrder = endpoint("/orders/{orderId}", {
  name: "getOrder",
  method: "GET",
  request: { path: { orderId: OrderId } },
  responses: {
    Ok: {
      statusCode: 200,
      contentType: "application/json",
      body: Order,
    },
  },
});
const SalesApi = api({ name: "SalesApi", endpoints: [getOrder] });

// Billing references sales.Order directly. This is valid because SalesBoundary
// exports SalesApi and Order is reachable from its response signature.
const Invoice = model("Invoice", {
  order: Order,
  issuedAt: scalar("instant"),
});

const SalesBoundary = defineBoundary({
  name: "sales",
  exportedEvents: [OrderPlaced],
  exportedApis: [SalesApi],
});
const BillingBoundary = defineBoundary({ name: "billing" });

export default defineProgram([
  defineModule({
    boundary: "sales",
    name: "orders",
    declarations: [OrderId, Order, OrderPlaced],
    endpoints: [getOrder],
    apis: [SalesApi],
  }),
  defineModule({
    boundary: "billing",
    name: "invoices",
    description: "Billing consumes the sales API contract.",
    declarations: [Invoice],
  }),
], [SalesBoundary, BillingBoundary]);
