# TypeScript code-first frontend

`domain-lang` is the single public package. It contains the schema builders,
Domain IR, analyzer, incremental analyzer, TypeScript generator, OpenAPI 3.2
generator and CLI.

```ts
import {
  analyzeProgram,
  generateOpenApi32,
  generateTypeScript,
  defineModule,
  defineProgram,
  model,
  optional,
  scalar,
  type Infer,
} from "domain-lang";
```

Everything is exported from this package, so one install gives TypeScript and
VS Code the full builder/analyzer/generator API.

## Model example

```ts
import { alias, defineBoundary, defineModule, defineProgram, model, optional, scalar, type Infer } from "domain-lang";

const OrderId = alias("OrderId", scalar("uuid"));
const Order = model("Order", {
  id: OrderId,
  note: optional(scalar("string")),
});

const ordering = defineModule({ name: "ordering", declarations: [OrderId, Order] });
const SalesBoundary = defineBoundary({ name: "sales", modules: [ordering] });
const program = defineProgram([SalesBoundary]);

type Order = Infer<typeof Order>;
```

## Builders

- `scalar(name, metadata?)` — scalar constraints are checked against the scalar kind
- `object(metadata?)` — an arbitrary JSON object (`Record<string, unknown>` in
  `Infer` and generated TypeScript); use `model` for known fields
- `alias(name, target, metadata?)`
- `model(name, fields, options?)`, `error(...)`, `event(...)`, `enumeration(...)`
- `union(name, { Variant: variant(payload?) })`
- `list(item, metadata?)`, `map(key, value, metadata?)`, `optional(item, metadata?)`, `lazy(get, metadata?)`
- `nullable(item, metadata?)` — required `T | null`; `optional(nullable(T))`
  combines an optional field with an explicit null value
- `service(name, { operationName: operation({ params, result, errors? }) })`
- `endpoint(path, { name, method, request?, responses, ...metadata })`
- `api({ name, endpoints, securityFilters, ...metadata })`
- `apiKeySecurity(...)`, `openIdConnectSecurity(...)`, `securityFilter(scheme, options)`
- `defineBoundary({ name, modules, exportedEvents?, exportedApis? })` — a boundary owns its modules
- `defineModule({ name, declarations?, endpoints?, apis? })` — declarations are optional roots
- `defineProgram(boundaries)` returns `DomainProgramIR`

`endpoint` takes the path as the first argument so a string-literal path can be
parsed by TypeScript:

```ts
endpoint("/tickets/{ticketId}", {
  name: "getTicket",
  method: "GET",
  request: {
    path: {
      ticketId: scalar("uuid"), // must be exactly the inferred key(s)
    },
  },
  responses: { Ok: { statusCode: 204 } },
});
```

The type-level `PathParameterNames<Path>` extracts `ticketId`; missing, misspelled
and extra `request.path` keys are compile errors. A path without placeholders
does not need `request`. Runtime diagnostics still check paths and placeholders
because a path may come from a non-literal string or hand-built IR.

## Declaration auto-discovery

`declarations` is now a list of root declarations, not a complete inventory.
`defineProgram` walks the object graph from those roots and from endpoint
request/response schemas:

- union variant payloads
- model / error / event fields
- `list`, `map`, `optional`, `lazy` children
- type alias targets and service operation references

Any declaration object it reaches (model, error, event, enum, union, type alias,
service) is automatically added to that module if it was not explicitly
declared there. The same **object reference** is only registered once.

```ts
const Decision = union("Decision", {
  Accepted: variant(model("AcceptedDetails", { note: scalar("string") })),
});

// AcceptedDetails is discovered from the variant payload.
const decisions = defineModule({ name: "decisions", declarations: [Decision] });
```

Identity is object identity, never structural equality:

- two different objects with the same declaration name in one module are an
  immediate `duplicate declaration` error, even if their shapes look equal
- the error tells you to declare one canonical object at the top level and
  reference it from fields/variants instead of constructing it inline twice
- an object that is explicitly declared in another module is treated as a
  reference, not auto-registered again
- an undeclared object reachable from multiple modules is an ownership error
  regardless of boundary order; declare one canonical object explicitly in one
  module (or reorder cannot fix it)
- the same rule applies through shared `optional` / `list` / `map` / `lazy`
  wrapper objects; visited state is per module, not shared across modules
- `declarations` may be omitted for modules whose declarations are reachable
  from endpoints; a module with no roots produces no declarations
- boundary `exportedEvents` / `exportedApis` are validation and exposure lists,
  not discovery roots; an exported event must be explicit or reachable from a
  module root first (otherwise `defineProgram` reports it as not declared)

There is no hidden global registry: traversal uses per-module visited sets
inside each `defineProgram` call, plus an object-identity ownership map.
Recursive `lazy` schemas terminate because objects are visited once per module.

## Metadata and constraints

Metadata belongs to the schema occurrence itself; there is no generic
`withMetadata` wrapper. Place it directly in the constructor:

```ts
const Order = model(
  "Order",
  {
    id: scalar("uuid", {
      description: "Order identifier.",
      deprecated: true,
      examples: ["00000000-0000-0000-0000-000000000000"],
      constraints: { pattern: "^[0-9a-f-]+$" },
      annotations: { ui: { hidden: true } },
    }),
    note: optional(
      scalar("string", {
        description: "Optional note.",
        constraints: { maxLength: 200 },
      }),
      { deprecated: true }
    ),
  },
  {
    description: "An order.",
    annotations: { owner: "sales" },
  }
);
```

`scalar` narrows constraints by scalar kind:

- string-like scalars: `minLength`, `maxLength`, `pattern`
- int/long/decimal: `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf`
- list: `minItems`, `maxItems`, `uniqueItems`
- map: `minProperties`, `maxProperties`
- object: `minProperties`, `maxProperties`

Wire representation: `long` (like `decimal`) is a string in `Infer`, the built-in
TypeScript generator and OpenAPI. `long` uses the semantic format `int64` and
avoids lossy JSON numbers / non-JSON `bigint`; `int` remains a number.

Numeric constraints for `long` / `decimal` remain in IR as logical metadata,
but the built-in OpenAPI generator does not emit numeric keywords onto their
string schemas. Consumers that need numeric-range validation should implement it
in their own generator/validator.

`list` and `map` item/value schemas carry their own metadata. Nested metadata is
kept on `TypeExpressionIR.metadata`, and the OpenAPI generator applies it at the
nested schema position. The generic metadata fields are `description`,
`deprecated`, `examples`, `default`, `constraints` and `annotations`; declaration
builders accept the same fields in their options. `annotations` is the escape
hatch for user-generator data.

### Value semantics and generator boundaries

- `optional(...)` is the only signal that makes a field optional or removes it
  from OpenAPI `required`. `default` is metadata only: the built-in TypeScript
  generator does not fill it, and the built-in OpenAPI generator emits it as an
  annotation without changing requiredness. A consumer Zod/validator generator
  may choose `.default(...)` semantics for input schemas, but that policy must
  be explicit; `.default(true)` converts omitted input to a value and changes
  input/output types. When input is optional but output is required, use
  separate models or separate input/output generator schemas.
- `error(...)` defines a domain/service error model and participates in
  `service.operation.errors` / `OperationResult`. HTTP error responses are
  ordinary entries in `endpoint.responses` with a 4xx/5xx `statusCode`,
  `contentType` and `body`; there is no separate API error list or built-in
  error-code→status map. A consumer generator that needs `.errors(...)` or an
  `errorDefinitions` table should derive it from `endpoint.responses` (response
  branch name, status code, body schema), not from service operations.
- Recursive schemas can be built with `lazy(() => Node)`. The built-in
  TypeScript generator emits named self references (for example `next?: Node`)
  and the built-in OpenAPI generator emits recursive `$ref`s; neither expands
  the cycle. A consumer Zod generator may still need `z.lazy` and an explicit
  type annotation for its own inference.
- `generateTypeScript` emits declaration types (models, aliases, errors,
  enums, unions, service interfaces and `OperationResult`), not endpoint
  request/query types, Zod validators, routers, handlers or framework config.
  `generateOpenApi32` emits an OpenAPI document, not runtime code. Naming /
  grouping request schemas and framework integration belong to consumer
  generators.
- Constraints are validation keywords only. There are no built-in
  trim/coerce transformations or `email`/`url` scalar formats; `pattern` can
  approximate format validation. A custom generator may read `annotations`,
  but the built-in TypeScript and OpenAPI generators do not render them.
  Runtime transformations and unsupported validations need an explicit
  consumer-generator rule or application code.

## Endpoint and API example

```ts
import {
  api, defineBoundary, defineModule, defineProgram, endpoint, generateOpenApi32,
} from "domain-lang";

const getOrder = endpoint("/orders/{orderId}", {
  name: "getOrder",
  description: "Get one order.",
  summary: "Get one order",
  operationId: "orders.get",
  tags: ["orders"],
  method: "GET",
  request: {
    path: { orderId: scalar("uuid") },
  },
  responses: {
    Ok: {
      statusCode: 200,
      contentType: "application/json",
      body: Order,
    },
  },
});

const OrderApi = api({ name: "OrderApi", endpoints: [getOrder] });
const orderApi = defineModule({
  name: "order_api",
  declarations: [],
  endpoints: [getOrder],
  apis: [OrderApi],
});
const ShopBoundary = defineBoundary({
  name: "shop",
  modules: [orderApi],
  exportedApis: [OrderApi],
});

const program = defineProgram([ShopBoundary]);

const analysis = analyzeProgram(program);
const [openapi] = generateOpenApi32(analysis, { apiVersion: "0.1.0" });
```

Builder rules:

- `request.path` schemas match the `{name}` placeholders in the path
- `optional(schema)` marks an optional query/header/cookie parameter or optional
  request body; otherwise it is required
- `nullable(schema)` allows JSON `null` but does not make a field optional;
  generated TypeScript uses `T | null`. OpenAPI merges `null` into the inline
  schema's `type` array (for example `["string", "null"]`); `$ref` and composed
  schemas use `anyOf` with `{ type: "null" }`
- `request.cookies` maps to OpenAPI `in: cookie` parameters; names must be
  non-empty HTTP tokens (`DSL6022` otherwise)
- `statusCode` accepts `number` or `"1XX"` … `"5XX"` (OpenAPI status ranges)
- sequential media types emit `itemSchema`; `text/event-stream` uses the SSE
  envelope convention documented in OPENAPI-3.2-EXPERIMENT.md
- `request.contentType` and `request.body` belong together
- response keys (e.g. `Ok`) are branch names
- endpoints can live in other modules of the same boundary; cross-boundary
  endpoint references are rejected by `defineProgram` and `analyzeProgram`
- an endpoint object must be listed by exactly one module; listing the same
  endpoint in multiple modules is an order-independent ownership error
- an api object must also be listed by exactly one module; listing the same
  api in multiple modules is an order-independent ownership error (two
  different api objects with the same name remain an OpenAPI-generator error
  and an architecture-report signal)
- API endpoint refs use direct `targetId`
- whole-program diagnostics come from `analyzeProgram`
- generators are pure functions returning files; they do not write to disk

## Boundaries and public surface

Boundary exports are explicit:

```ts
const SalesBoundary = defineBoundary({
  name: "sales",
  modules: [pricing, ordering],
  exportedEvents: [OrderPlaced],
  exportedApis: [SalesCustomerApi, SalesAdminApi],
});
```

- `event(...)` no longer carries a `public` flag
- a boundary may export multiple APIs; each produces its own OpenAPI document
- a boundary may export both integration events and APIs
- public types are the union of types reachable from exported event and API signatures
- exported APIs/events must be declared in one of that boundary's own modules
- each exported API/event object may appear only once in its boundary export
  list; duplicate entries are rejected by `defineBoundary` and revalidated by
  `defineProgram` instead of producing inconsistent report counts
- module boundary names are derived from the enclosing boundary, so modules do not carry a duplicate `boundary` string
- an API not listed in `exportedApis` is not emitted by the built-in OpenAPI generator

## Security filters

Security is declared with API-scoped filters that reference the real scheme
object (no string lookup):

```ts
import {
  api, apiKeySecurity, openIdConnectSecurity, securityFilter,
} from "domain-lang";

const ApiKeyAuth = apiKeySecurity({
  name: "ApiKeyAuth",
  in: "header",
  parameterName: "X-API-Key",
});
const OidcAuth = openIdConnectSecurity({
  name: "Oidc",
  // The discovery URL can be supplied at deployment/generation time.
  scopes: ["tickets.read", "tickets.write"] as const,
});

const TicketApi = api({
  name: "TicketApi",
  endpoints: [getTicket, listTickets],
  securityFilters: [
    securityFilter(ApiKeyAuth, { endpoints: [getTicket, listTickets] }),
    securityFilter(OidcAuth, {
      endpoints: [getTicket],
      scopes: ["tickets.read"],
      accessToken: { format: "jwt" },
    }),
  ],
});
```

Filter semantics:

- filters belong to an API; endpoints outside that API are rejected at construction
- multiple matching filters are ANDed into one OpenAPI Security Requirement Object
- an endpoint with no matching filter is public (no `security` field)
- OIDC scopes come from a local `as const` allow-list; filter scopes are type-checked against it
- scopes are optional; `Oidc: []` is valid and means authentication without extra scopes
- API key filters cannot declare scopes or access-token format
- `accessToken` is optional and may be `{ format: "jwt" }` or `{ format: "opaque" }`; it stays in IR because OpenAPI has no standard field for it
- `openIdConnectUrl` is optional before deployment; `generateOpenApi32` requires it unless `openIdConnectUrls` maps scheme names to deployment-time URLs

OIDC scopes and token formats are ultimately determined by the identity
provider. The local declarations are contract/documentation checks; the
generator does not verify the provider configuration.

## Diagnostics

Builder construction checks locally decidable invariants immediately
(duplicates, invalid metadata, invalid security filters, invalid boundary
exports). TypeScript checks builder call shapes at authoring time.

Whole-program checks stay in `analyzeProgram`. Diagnostics carry a logical
`module` path such as `shop/models`, never a claim that `.domain` is a
filesystem file. Module addresses inside symbol IDs remain internal.

## CLI

After `pnpm build`:

```powershell
node packages/domain-lang/dist/cli.js check --schema packages/domain-lang/examples/order-flow.ts
node packages/domain-lang/dist/cli.js gen `
  --schema packages/domain-lang/examples/order-flow.ts `
  --out generated --target typescript
node packages/domain-lang/dist/cli.js openapi `
  --schema packages/domain-lang/examples/order-api.ts `
  --out generated-openapi --api-version 0.1.0
node packages/domain-lang/dist/cli.js report `
  --schema packages/domain-lang/examples/order-flow.ts `
  --out generated-architecture
node packages/domain-lang/dist/cli.js view `
  --schema packages/domain-lang/examples/order-flow.ts `
  --out generated-architecture-viewer
```

The installed package exposes the same commands through its `domain-lang` bin.
All commands support `--json`. Schema modules default-export a `DomainProgramIR`
from `defineProgram`.

Repository examples:

- `packages/domain-lang/examples/order-flow.ts`
- `packages/domain-lang/examples/order-api.ts`
- `packages/domain-lang/examples/openapi/OrderApi.openapi.json` (generated by `pnpm generate:api-openapi`)
- `packages/domain-lang/examples/architecture/architecture.json` and `architecture.md` (generated by `pnpm generate:architecture-report`)
- `packages/domain-lang/examples/architecture-viewer/index.html` and `architecture-graph.json` (generated by `pnpm generate:architecture-viewer`)
- `packages/domain-lang/examples/dx/01-inventory.ts` — constructor metadata, constraints, `Infer`
- `packages/domain-lang/examples/dx/02-ticket-api.ts` — boundary exports, security filters, scopes, JWT access token
- `packages/domain-lang/examples/dx/03-boundaries.ts` — exported events and API-exposed types across boundaries

## Programmatic API

```ts
import {
  analyzeProgram,
  buildArchitectureGraph,
  defineProgram,
  generateArchitectureReport,
  generateArchitectureViewer,
  generateOpenApi32,
  generateTypeScript,
  IncrementalProjectAnalyzer,
  loadSchemaProgram,
  renderArchitectureViewerHtml,
} from "domain-lang";

const analysis = analyzeProgram(defineProgram(boundaries));
const files = generateTypeScript(analysis);
const [openapi] = generateOpenApi32(analysis, {
  apiVersion: "0.1.0",
  openIdConnectUrls: { Oidc: process.env.OIDC_DISCOVERY_URL! },
});
const { report, files: architectureFiles } = generateArchitectureReport(analysis);
const graph = buildArchitectureGraph(report);
const viewerFiles = generateArchitectureViewer(report);
const viewerHtml = renderArchitectureViewerHtml(report);

// Or load a schema module from disk:
const loaded = await loadSchemaProgram("./my-schema.ts");
```

`IncrementalProjectAnalyzer.analyze(sources, boundaries)` accepts boundary IR
as the second argument when boundary exports are used.

## Architecture report

`generateArchitectureReport(analysis)` returns:

- `report`: boundary/public-surface and dependency facts, API/event catalogs,
  diagnostics, and deterministic review signals
- `files`: `architecture.json` and `architecture.md`

It is meant to help a human or agent inspect boundary coupling, API/event
exports, dependency context and candidate architecture issues. It does not
mutate the model. See [ARCHITECTURE-REPORT.md](ARCHITECTURE-REPORT.md) for the
full report schema and signal definitions.

## Architecture viewer

`generateArchitectureViewer(report)` returns a self-contained 3D perspective
`index.html` and `architecture-graph.json`. The HTML embeds CSS, client script
and report data; it has no frontend dependency and makes no external requests.
`renderArchitectureViewerHtml(report)` returns the HTML string directly for a
server response.

The viewer follows a recursive zoom model: the root shows only boundaries;
clicking a boundary shows only that boundary's modules; clicking a module shows
only its declarations and APIs. Child complexity is aggregated into counts and
edges until you drill in. Breadcrumb steps return one level. The declaration
view supports aggregated dependency edges, search, public-only filtering and a
node inspector. The scene is static (no automatic rotation or moving particles);
drag orbits the camera and scroll/buttons zoom. Use
`--out dir` with the `view` CLI command. See
[ARCHITECTURE-VIEWER.md](ARCHITECTURE-VIEWER.md) for server integration and
deliberate first-version limits.

## Not in scope yet

- Runtime `parse()` / `validate()` and a built-in Zod generator. Preserve the
  constraints in IR and let the consumer's generator emit validators.
- Full compile-time boundary visibility; the analyzer reports it once the full
  program is built.

See [OPENAPI-3.2-EXPERIMENT.md](OPENAPI-3.2-EXPERIMENT.md) for generator details
and current model gaps.
