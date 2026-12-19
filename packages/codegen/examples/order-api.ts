import {
  api,
  defineModule,
  defineProgram,
  endpoint,
  enumeration,
  error,
  list,
  model,
  optional,
  scalar,
  typeAlias,
} from "domain-lang-codegen";

const OrderId = typeAlias("OrderId", scalar("uuid"));
const OrderStatus = enumeration("OrderStatus", ["Draft", "Placed"]);
const Order = model("Order", {
  id: OrderId,
  status: OrderStatus,
  note: optional(scalar("string")),
});
const OrderNotFound = error("OrderNotFound", { orderId: OrderId });

const getOrder = endpoint({
  name: "getOrder",
  description: "Get one order.",
  method: "GET",
  path: "/orders/{orderId}",
  request: {
    path: { orderId: OrderId },
    headers: { "Accept-Language": optional(scalar("string")) },
  },
  responses: {
    Ok: {
      statusCode: 200,
      contentType: "application/json",
      headers: { ETag: scalar("string") },
      body: Order,
    },
    NotFound: {
      statusCode: 404,
      contentType: "application/problem+json",
      body: OrderNotFound,
    },
  },
});

const listOrders = endpoint({
  name: "listOrders",
  method: "GET",
  path: "/orders",
  responses: {
    Ok: {
      statusCode: 200,
      contentType: "application/json",
      body: list(Order),
    },
  },
});

const OrderApi = api({ name: "OrderApi", endpoints: [getOrder, listOrders] });

export default defineProgram([
  defineModule({
    boundary: "shop",
    name: "models",
    declarations: [OrderId, OrderStatus, Order, OrderNotFound],
  }),
  defineModule({
    boundary: "shop",
    name: "order_endpoints",
    declarations: [],
    endpoints: [getOrder, listOrders],
  }),
  defineModule({
    boundary: "shop",
    name: "order_api",
    declarations: [],
    apis: [OrderApi],
  }),
]);
