import {
  api,
  defineBoundary,
  defineModule,
  defineProgram,
  endpoint,
  enumeration,
  error,
  list,
  model,
  optional,
  scalar,
  alias,
} from "domain-lang";

const OrderId = alias("OrderId", scalar("uuid"));
const OrderStatus = enumeration("OrderStatus", ["Draft", "Placed"]);
const Order = model("Order", {
  id: OrderId,
  status: OrderStatus,
  note: optional(scalar("string")),
});
const OrderNotFound = error("OrderNotFound", { orderId: OrderId });

const getOrder = endpoint("/orders/{orderId}", {
  name: "getOrder",
  description: "Get one order.",
  method: "GET",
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

const listOrders = endpoint("/orders", {
  name: "listOrders",
  method: "GET",
  responses: {
    Ok: {
      statusCode: 200,
      contentType: "application/json",
      body: list(Order),
    },
  },
});

const OrderApi = api({ name: "OrderApi", endpoints: [getOrder, listOrders] });
const models = defineModule({
  name: "models",
  declarations: [OrderId, OrderStatus, Order, OrderNotFound],
});
const orderEndpoints = defineModule({
  name: "order_endpoints",
  declarations: [],
  endpoints: [getOrder, listOrders],
});
const orderApi = defineModule({
  name: "order_api",
  declarations: [],
  apis: [OrderApi],
});
const ShopBoundary = defineBoundary({
  name: "shop",
  modules: [models, orderEndpoints, orderApi],
  exportedApis: [OrderApi],
});

export default defineProgram([ShopBoundary]);
