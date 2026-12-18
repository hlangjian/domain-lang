import { Currency } from "../generated/sales/pricing.js";
import type { CustomerId, OrderId, OrderStatus } from "../generated/sales/ordering.js";

declare function assertNever(value: never): never;

// type aliases over the same scalar intentionally share the same TypeScript type
const validId: OrderId = "order-1";
const customerId: CustomerId = "customer-1";
const alsoOrderId: OrderId = customerId;

// @ts-expect-error "EUR" is not a member of the generated Currency enum
const invalidCurrency: Currency = "EUR";

// @ts-expect-error "Placed" requires its Placement payload
const missingPayload: OrderStatus = { kind: "Placed" };

// @ts-expect-error "Archived" is not an OrderStatus variant
const invalidVariant: OrderStatus = { kind: "Archived" };

function statusLabel(status: OrderStatus): string {
  switch (status.kind) {
    case "Draft":
      return "draft";
    case "Placed":
      return `placed:${status.value.placedAt}`;
    default:
      // @ts-expect-error the generated union still contains the Cancelled case
      return assertNever(status);
  }
}

void validId;
void alsoOrderId;
void invalidCurrency;
void missingPayload;
void invalidVariant;
void statusLabel;
