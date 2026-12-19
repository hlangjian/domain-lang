# TypeScript code-first frontend

domain-lang is now TypeScript-first. A schema is an ordinary TypeScript module
that builds a `DomainProgramIR`; analyzer, generators and CLI are all
Langium-free.

```text
domain-lang-schema   builders + Infer
        ↓
domain-lang-core     Domain IR, analyzer, incremental analysis, generators
        ↓
domain-lang-codegen  CLI + re-exported builder/core API
```

## Model example

```ts
import {
  defineModule, defineProgram, model, optional, scalar, typeAlias, type Infer,
} from "domain-lang-schema";

const OrderId = typeAlias("OrderId", scalar("uuid"));
const Order = model("Order", {
  id: OrderId,
  note: optional(scalar("string")),
});

const program = defineProgram([
  defineModule({ boundary: "sales", name: "ordering", declarations: [OrderId, Order] }),
]);

type Order = Infer<typeof Order>;
```

## Builders

- `scalar("string" | "uuid" | "decimal" | "int" | ...)`
- `typeAlias(name, target)`
- `model(name, fields, options?)`
- `error(name, fields, options?)`
- `event(name, fields, { public: true | false })`
- `enumeration(name, members)`
- `union(name, { Variant: variant(payload?) })`
- `list(item)`, `map(key, value)`, `optional(item)`, `lazy(() => schema)`
- `service(name, { operationName: operation({ params, result, errors? }) })`
- `endpoint({ name, method, path, request?, responses, description? })`
- `api({ name, endpoints, description? })`
- `defineModule({ boundary, name, declarations, endpoints?, apis? })`
- `defineProgram(modules)` returns `DomainProgramIR`

Every schema builder has a TypeScript output type usable with
`Infer<typeof Schema>`. `optional` becomes an optional property for model fields,
or an optional query/header parameter inside `endpoint.request`.

## Endpoint and API example

```ts
import {
  analyzeProgram, api, defineModule, defineProgram, endpoint, optional, scalar,
} from "domain-lang-codegen";
import { generateOpenApi32 } from "domain-lang-codegen";

const getOrder = endpoint({
  name: "getOrder",
  description: "Get one order.",
  method: "GET",
  path: "/orders/{orderId}",
  request: {
    path: { orderId: scalar("uuid") },
    headers: { "Accept-Language": optional(scalar("string")) },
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
const program = defineProgram([
  defineModule({
    boundary: "shop",
    name: "order_api",
    declarations: [],
    endpoints: [getOrder],
    apis: [OrderApi],
  }),
]);

const analysis = analyzeProgram(program);
const [openapi] = generateOpenApi32(analysis, { apiVersion: "0.1.0" });
```

Builder rules:

- `request.path` is a record of schema references matching the `{name}` placeholders in `path`
- `optional(schema)` marks a query parameter or request header optional; a plain schema is required
- `request.contentType` and `request.body` must be given together
- response keys (for example `Ok`) are response branch names
- an endpoint can be declared in one module and referenced by an `api` in another;
  endpoint references use direct `targetId`, just like domain type references
- paths, response status/content-type checks and all other semantic diagnostics
  come from `analyzeProgram`
- `generateTypeScript(analysis)` and `generateOpenApi32(analysis, options)` are pure functions

## CLI

Build first (`pnpm build`), then run the compiled CLI:

```powershell
node packages/codegen/dist/cli.js check --schema packages/codegen/examples/order-flow.ts

node packages/codegen/dist/cli.js gen `
  --schema packages/codegen/examples/order-flow.ts `
  --out generated --target typescript

node packages/codegen/dist/cli.js openapi `
  --schema packages/codegen/examples/order-api.ts `
  --out generated-openapi --api-version 0.1.0
```

The `domain-lang-codegen` bin exposes the same commands. A schema module
default-exports a `DomainProgramIR`. `check`, `gen` and `openapi` all support
`--json`.

Examples in this repository:

- `packages/codegen/examples/order-flow.ts` — models, unions, events and services
- `packages/codegen/examples/order-api.ts` — endpoint/API model with OpenAPI 3.2 output
- `packages/codegen/examples/openapi/OrderApi.openapi.json` — checked-in generated output
  (`pnpm generate:api-openapi` regenerates it)

## Programmatic API

```ts
import {
  analyzeProgram,
  defineProgram,
  generateOpenApi32,
  generateTypeScript,
  IncrementalProjectAnalyzer,
} from "domain-lang-codegen";

const analysis = analyzeProgram(defineProgram(modules));
const files = generateTypeScript(analysis);
const [openapi] = generateOpenApi32(analysis, { apiVersion: "0.1.0" });
```

`IncrementalProjectAnalyzer` accepts module IR snapshots and invalidates direct
`targetId` dependencies (domain types and endpoint references) using the union
of old and new dependency edges.

## Not in scope yet

- Runtime `parse()` / `validate()` and a Zod adapter
- Compile-time boundary visibility; the analyzer reports those diagnostics when
  the program is analyzed
- `example` / `default` / schema constraints metadata; TypeScript builders are
  intended to be the first surface for these features when designed

See [OPENAPI-3.2-EXPERIMENT.md](OPENAPI-3.2-EXPERIMENT.md) for generator details
and current model gaps.
