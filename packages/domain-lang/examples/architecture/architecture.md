# Architecture report

> Deterministic facts and heuristic signals from the TS builder IR.
> Signals are review candidates, not automatic architecture decisions.

## Summary

- Boundaries: 2
- Modules: 3
- Declarations: 23 (21 type symbols)
- Endpoints: 0
- APIs: 0 (0 exported)
- Exported events: 1
- Dependencies: 39 (3 cross-boundary)
- Diagnostics: 0
- Signals: 0

## Boundaries

### fulfillment

- Modules: `fulfillment/shipping`
- Exported APIs: _none_
- Exported events: _none_
- Public types: _none_
- Internal types: `fulfillment/shipping#ShipmentPlan`, `fulfillment/shipping#WarehouseId`, `fulfillment/shipping#WarehouseUnavailable`

### sales

- Modules: `sales/ordering`, `sales/pricing`
- Exported APIs: _none_
- Exported events: `sales/ordering#OrderSubmitted`
- Public types: `sales/ordering#CustomerId`, `sales/ordering#OrderChannel`, `sales/ordering#OrderId`, `sales/ordering#OrderLine`, `sales/ordering#OrderSubmitted`, `sales/ordering#Sku`, `sales/pricing#Currency`, `sales/pricing#Money`
- Internal types: `sales/ordering#Cancellation`, `sales/ordering#CustomerNotFound`, `sales/ordering#Order`, `sales/ordering#OrderConfirmation`, `sales/ordering#OrderLineDraft`, `sales/ordering#OrderStatus`, `sales/ordering#OutOfStock`, `sales/ordering#PaymentRequest`, `sales/ordering#PlaceOrderResult`, `sales/ordering#Placement`

## Boundary dependencies

| From | To | References | Via events | Via APIs |
|---|---|---:|---|---|
| fulfillment | sales | 3 | sales/ordering#OrderSubmitted | — |

## APIs

_none_
## Events

- `sales/ordering#OrderSubmitted` — exported: yes

## Signals

_none_

## Diagnostics

_none_
