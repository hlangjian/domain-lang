import {
  api,
  defineModule,
  defineProgram,
  endpoint,
  event,
  model,
  scalar,
  typeAlias,
} from "domain-lang";

const OrderId = typeAlias("OrderId", scalar("uuid"));
const Order = model("Order", {
  id: OrderId,
  totalCents: scalar("int"),
});
const OrderPlaced = event(
  "OrderPlaced",
  { orderId: OrderId, totalCents: scalar("int") },
  {
    public: true,
    description: "Integration event published by the sales boundary.",
  }
);

const getOrder = endpoint({
  name: "getOrder",
  method: "GET",
  path: "/orders/{orderId}",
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

// Billing references sales.Order directly. This is valid because Order is
// reachable from SalesApi's response signature: an API is a public entry point.
// Order does not need to be a public event or carry a `public` flag.
const Invoice = model("Invoice", {
  order: Order,
  issuedAt: scalar("instant"),
});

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
]);
