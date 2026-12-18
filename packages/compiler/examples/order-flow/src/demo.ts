import type {
  CustomerId,
  OrderPlacement,
  OrderSubmitted,
  OrderLineDraft,
  OrderId,
  OrderStatus,
  PlaceOrderResult,
  Sku,
} from "../generated/sales/ordering.js";
import {
  CustomerNotFound,
  OrderAlreadyCancelled,
  OrderChannel,
  OutOfStock,
} from "../generated/sales/ordering.js";
import { Currency } from "../generated/sales/pricing.js";
import type { Money } from "../generated/sales/pricing.js";
import type {
  ShipmentPlan,
  ShipmentPlanning,
  WarehouseId,
  WarehouseUnavailable,
} from "../generated/fulfillment/shipping.js";
import { WarehouseUnavailable as WarehouseUnavailableError } from "../generated/fulfillment/shipping.js";
import type { OperationResult } from "../generated/_runtime.js";

function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${JSON.stringify(value)}`);
}

const customerId: CustomerId = "customer-42";
const requestedSku: Sku = "book-domain-modeling";
const lines: OrderLineDraft[] = [{ sku: requestedSku, quantity: 1 }];
const total: Money = { amount: "99.90", currency: Currency.CNY };

/**
 * This class is hand-written, but its method signatures are constrained by
 * the generated OrderPlacement interface.
 */
class DemoOrderPlacement implements OrderPlacement {
  private readonly total: Money = total;

  placeOrder(
    customerId: CustomerId,
    lines: OrderLineDraft[]
  ): OperationResult<PlaceOrderResult, CustomerNotFound | OutOfStock> {
    if (lines.length === 0) {
      return {
        ok: false,
        error: new CustomerNotFound({ customerId }),
      };
    }

    const first = lines[0];
    if (first.quantity > 10) {
      return {
        ok: false,
        error: new OutOfStock({
          sku: first.sku,
          requested: first.quantity,
          available: 10,
        }),
      };
    }

    return {
      ok: true,
      value: {
        kind: "AwaitingPayment",
        value: {
          orderId: "order-1001",
          amount: this.total,
        },
      },
    };
  }

  cancelOrder(orderId: OrderId): OperationResult<void, OrderAlreadyCancelled> {
    return { ok: false, error: new OrderAlreadyCancelled({ orderId }) };
  }
}

function describeStatus(status: OrderStatus): string {
  switch (status.kind) {
    case "Draft":
      return "draft";
    case "Placed":
      return `placed at ${status.value.placedAt}`;
    case "Cancelled":
      return `cancelled: ${status.value.reason}`;
    default:
      return assertNever(status);
  }
}

function renderPlaceOrder(
  result: OperationResult<PlaceOrderResult, CustomerNotFound | OutOfStock>
): string {
  if (!result.ok) {
    if (result.error instanceof OutOfStock) {
      return `out of stock: ${result.error.data.available}/${result.error.data.requested} available`;
    }
    return `customer not found: ${result.error.data.customerId}`;
  }

  switch (result.value.kind) {
    case "Confirmed":
      return `confirmed: ${result.value.value.orderId}`;
    case "AwaitingPayment":
      return `awaiting payment: ${result.value.value.amount.amount}`;
    default:
      return assertNever(result.value);
  }
}

class DemoShippingPlanning implements ShipmentPlanning {
  planFor(
    order: OrderSubmitted,
    warehouseId: WarehouseId
  ): OperationResult<ShipmentPlan, WarehouseUnavailable> {
    if (`${warehouseId}` === "closed") {
      return { ok: false, error: new WarehouseUnavailableError({ warehouseId }) };
    }
    return {
      ok: true,
      value: {
        orderId: order.orderId,
        warehouseId,
        total: order.total,
        currency: order.total.currency,
      },
    };
  }
}

const placement: OrderPlacement = new DemoOrderPlacement();
const result = placement.placeOrder(customerId, lines);
const shipping: ShipmentPlanning = new DemoShippingPlanning();

const submitted: OrderSubmitted = {
  orderId: "order-1001",
  customerId,
  channel: OrderChannel.Web,
  lines: [],
  total,
  submittedAt: "2026-12-18T12:00:00Z",
};

const shipments = shipping.planFor(submitted, "warehouse-east");

export const proof = {
  message: renderPlaceOrder(result),
  status: describeStatus({ kind: "Draft" }),
  shipmentsOk: shipments.ok,
};
