import {
  defineModule,
  defineProgram,
  enumeration,
  error,
  event,
  list,
  map,
  model,
  operation,
  optional,
  scalar,
  service,
  typeAlias,
  union,
  variant,
} from "../../schema/src/index.js";

// pricing
const Currency = enumeration("Currency", ["CNY", "USD"]);
const Money = model("Money", {
  amount: scalar("decimal"),
  currency: Currency,
});
const pricing = defineModule({
  boundary: "sales",
  name: "pricing",
  declarations: [Currency, Money],
});

// ordering
const OrderId = typeAlias("OrderId", scalar("uuid"));
const CustomerId = typeAlias("CustomerId", scalar("uuid"));
const Sku = typeAlias("Sku", scalar("string"));
const OrderChannel = enumeration("OrderChannel", ["Web", "Mobile"]);
const OrderLineDraft = model("OrderLineDraft", {
  sku: Sku,
  quantity: scalar("int"),
});
const Placement = model("Placement", { placedAt: scalar("instant") });
const Cancellation = model("Cancellation", {
  reason: scalar("string"),
  cancelledAt: scalar("instant"),
});
const OrderLine = model("OrderLine", {
  sku: Sku,
  quantity: scalar("int"),
  unitPrice: Money,
});
const OrderStatus = union("OrderStatus", {
  Draft: variant(),
  Placed: variant(Placement),
  Cancelled: variant(Cancellation),
});
const Order = model("Order", {
  id: OrderId,
  customerId: CustomerId,
  channel: OrderChannel,
  lines: list(OrderLine),
  status: OrderStatus,
  note: optional(scalar("string")),
  attributes: map(scalar("string"), scalar("string")),
});
const OrderConfirmation = model("OrderConfirmation", {
  orderId: OrderId,
  total: Money,
  confirmedAt: scalar("instant"),
});
const PaymentRequest = model("PaymentRequest", {
  orderId: OrderId,
  amount: Money,
});
const PlaceOrderResult = union("PlaceOrderResult", {
  Confirmed: variant(OrderConfirmation),
  AwaitingPayment: variant(PaymentRequest),
});
const CustomerNotFound = error("CustomerNotFound", {
  customerId: CustomerId,
});
const OutOfStock = error("OutOfStock", {
  sku: Sku,
  requested: scalar("int"),
  available: scalar("int"),
});
const OrderSubmitted = event(
  "OrderSubmitted",
  {
    orderId: OrderId,
    customerId: CustomerId,
    channel: OrderChannel,
    lines: list(OrderLine),
    total: Money,
    submittedAt: scalar("instant"),
  },
  { public: true }
);
const OrderPlacement = service("OrderPlacement", {
  placeOrder: operation({
    params: { customerId: CustomerId, lines: list(OrderLineDraft) },
    result: PlaceOrderResult,
    errors: [CustomerNotFound, OutOfStock],
  }),
  cancelOrder: operation({
    params: { orderId: OrderId },
    result: scalar("void"),
    errors: [CustomerNotFound],
  }),
});
const ordering = defineModule({
  boundary: "sales",
  name: "ordering",
  declarations: [
    OrderId,
    CustomerId,
    Sku,
    OrderChannel,
    OrderLineDraft,
    Placement,
    Cancellation,
    OrderLine,
    OrderStatus,
    Order,
    OrderConfirmation,
    PaymentRequest,
    PlaceOrderResult,
    CustomerNotFound,
    OutOfStock,
    OrderSubmitted,
    OrderPlacement,
  ],
});

// fulfillment (only reaches the public surface of sales)
const WarehouseId = typeAlias("WarehouseId", scalar("uuid"));
const ShipmentPlan = model("ShipmentPlan", {
  orderId: OrderId,
  warehouseId: WarehouseId,
  lines: list(OrderLine),
  note: optional(scalar("string")),
});
const WarehouseUnavailable = error("WarehouseUnavailable", {
  warehouseId: WarehouseId,
});
const ShipmentPlanning = service("ShipmentPlanning", {
  planFor: operation({
    params: { orderId: OrderId, warehouseId: WarehouseId },
    result: ShipmentPlan,
    errors: [WarehouseUnavailable],
  }),
});
const shipping = defineModule({
  boundary: "fulfillment",
  name: "shipping",
  declarations: [
    WarehouseId,
    ShipmentPlan,
    WarehouseUnavailable,
    ShipmentPlanning,
  ],
});

export default defineProgram([pricing, ordering, shipping]);
