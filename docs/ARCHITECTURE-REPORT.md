# Architecture report

`generateArchitectureReport(analysis)` turns the analyzed TS builder program
into deterministic architecture facts that an agent (or a human) can inspect
for boundary and domain-model optimization.

```ts
import { analyzeProgram, generateArchitectureReport } from "domain-lang";

const analysis = analyzeProgram(program);
const { report, files } = generateArchitectureReport(analysis);
```

`files` contains:

- `architecture.json` — complete, stable machine-readable report
- `architecture.md` — compact summary for humans and agents

CLI:

```powershell
domain-lang report --schema model.ts --out architecture
```

or, in this repository:

```powershell
node packages/domain-lang/dist/cli.js report `
  --schema packages/domain-lang/examples/order-flow.ts `
  --out packages/domain-lang/examples/architecture
```

`pnpm generate:architecture-report` regenerates the checked-in example.

## What it contains

### `summary`

Counts for boundaries, modules, declarations/type symbols, endpoints, APIs,
exported APIs/events, dependencies, diagnostics and signals.

### `boundaries`

For each boundary:

- logical module paths (for example `sales/ordering`, never `.domain`)
- `exportedEvents` and `exportedApis`
- `publicTypes`: boundary-owned type symbols reachable from exported events/APIs
- `internalTypes`: boundary-owned type symbols outside the public surface

### `declarations`

One entry per declaration, including services:

- logical id such as `sales/ordering#Order`
- name, kind, module, boundary
- `public`: whether the type symbol is on the boundary public surface
- `inbound` and `outbound`: dependency edge counts

### `dependencies`

Direct type references with their source context:

```json
{
  "from": "fulfillment/shipping#ShipmentPlan",
  "to": "sales/ordering#OrderLine",
  "fromBoundary": "fulfillment",
  "toBoundary": "sales",
  "kind": "field",
  "location": "field:lines"
}
```

Kinds:

- `field`
- `variantPayload`
- `aliasTarget`
- `operationParam`
- `operationResult`
- `operationError`
- `endpointPath`
- `endpointQuery`
- `endpointHeader`
- `endpointCookie`
- `requestBody`
- `responseBody`
- `responseHeader`

`location` identifies the field, variant, operation parameter/result/error, or
endpoint request/response element. Nested references inside `list`, `map`, and
`optional` resolve to their final symbol target.

### `boundaryEdges`

Aggregated cross-boundary references:

```json
{
  "from": "fulfillment",
  "to": "sales",
  "referenceCount": 3,
  "viaEvents": ["sales/ordering#OrderSubmitted"],
  "viaApis": []
}
```

`viaEvents`/`viaApis` indicate which exported contract exposes the referenced
type. A cross-boundary reference to an API-exposed type records the API id in
`viaApis`; an event-reachable type records the event id in `viaEvents`.

### `apis`

Every API declaration:

- id, name, boundary, module, `exported`
- endpoints (`id`, `name`, `method`, `path`, `operationId`)
- security scheme names
- security filters with scheme, endpoint ids, scopes, optional access-token
  expectation

### `events`

Every event declaration with id/name/boundary/module/exported and optional
description. The boundary's `exportedEvents` list is the authoritative
integration-event export list.

### `signals`

Deterministic, review-only candidates:

- `boundary-cycle` — strongly connected boundaries in the boundary dependency graph
  (the message lists the participating boundaries; it does not claim an ordered cycle path)
- `unexported-api` — an API declaration is not in any boundary's `exportedApis`
  (the OpenAPI generator ignores it)
- `duplicate-declaration-name` — the same declaration name appears in multiple
  boundaries; possible shared-model/domain-name review candidate
- `duplicate-api-name` — different API declarations in different modules use the
  same name; OpenAPI generation would reject the duplicate output file

Signals include evidence in `details` and a readable `message`. They are not
errors and may be intentional; an agent should reason about business context
before acting.

### `diagnostics`

The analyzer diagnostics are copied into the report (code, severity, logical
module, message). `report` generation succeeds even when diagnostics exist so
that the architecture picture remains available for review.

## Determinism

- No timestamps or environment paths in the report
- All arrays and ids sorted deterministically, including security filters,
  filter endpoint ids and scopes
- Logical ids use `boundary/module#Declaration` (no `.domain` display)
- JSON is pretty-printed with a trailing newline

The JSON is designed for diffing between commits and for consumption by
automation or agents. The Markdown summary is generated from the same
`ArchitectureReport` object.
