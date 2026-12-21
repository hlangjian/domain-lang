# TypeScript code-first frontend

`domain-lang` is the only public package. It contains the schema
builders, Domain IR, analyzer, incremental analyzer, TypeScript generator,
OpenAPI 3.2 generator and the CLI.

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

Because everything is exported from this one package, installing it once is
enough for TypeScript and VS Code to resolve all imports and completions.
There are no `domain-lang-core` or `domain-lang-schema` packages to install
separately.

## Model example

```ts
import {
  defineModule, defineProgram, model, optional, scalar, typeAlias, type Infer,
} from "domain-lang";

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
- `endpoint(path, { name, method, request?, responses, description? })`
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
  generateOpenApi32,
} from "domain-lang";

const getOrder = endpoint("/orders/{orderId}", {
  name: "getOrder",
  description: "Get one order.",
  method: "GET",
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

- `request.path` is a record of schema references matching `{name}` placeholders in `path`;
  the path-first signature infers the required keys from a string-literal path
- `optional(schema)` marks a query parameter or request header optional; a plain schema is required
- `request.contentType` and `request.body` must be given together
- response keys (for example `Ok`) are response branch names
- endpoints can be declared in one module and referenced by an `api` in another;
  endpoint references use direct `targetId`, just like domain type references
- paths, response status/content-type checks and other semantic diagnostics
  come from `analyzeProgram`
- `generateTypeScript(analysis)` and `generateOpenApi32(analysis, options)` are pure functions
  and return files; they do not write to disk

## Contract metadata and constraints

Field and parameter metadata is attached with `withMetadata`. It preserves
`Infer` and is typed against the wrapped schema:

```ts
import { model, optional, scalar, withMetadata } from "domain-lang";

const Order = model(
  "Order",
  {
    id: withMetadata(scalar("uuid"), {
      description: "Order identifier.",
      examples: ["00000000-0000-0000-0000-000000000000"],
      deprecated: true,
      constraints: { pattern: "^[0-9a-f-]+$" },
    }),
    note: withMetadata(optional(scalar("string")), {
      description: "Optional note.",
      constraints: { maxLength: 200 },
    }),
  },
  {
    description: "An order.",
    annotations: { owner: "sales" },
  }
);
```

`withMetadata` accepts `description`, `deprecated`, `examples`, `default`,
`constraints` and generator-specific `annotations`. Supported constraints use
JSON Schema keyword names: `minLength`, `maxLength`, `pattern`, `minimum`,
`maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf`, `minItems`,
`maxItems`, `uniqueItems`, `minProperties` and `maxProperties`.

Declaration builders accept the same metadata fields in their options.
`EndpointOptions` additionally accepts `summary`, `operationId`, `tags` and
`security`. `ApiOptions` accepts `securitySchemes` and `security`:

```ts
import {
  api,
  apiKeySecurity,
  endpoint,
  openIdConnectSecurity,
  scalar,
  securityRequirement,
} from "domain-lang";

const getOrder = endpoint("/orders/{id}", {
  name: "getOrder",
  summary: "Get one order",
  operationId: "orders.get",
  tags: ["orders"],
  deprecated: true,
  security: [securityRequirement({ ApiKeyAuth: [] })],
  method: "GET",
  request: { path: { id: scalar("uuid") } },
  responses: {
    Ok: { statusCode: 200, contentType: "application/json", body: Order },
  },
});

const OrderApi = api({
  name: "OrderApi",
  endpoints: [getOrder],
  securitySchemes: [
    apiKeySecurity({
      name: "ApiKeyAuth",
      in: "header",
      parameterName: "X-API-Key",
    }),
    openIdConnectSecurity({
      name: "Oidc",
      openIdConnectUrl: "https://example.com/.well-known/openid-configuration",
    }),
  ],
  security: [securityRequirement({ ApiKeyAuth: [] })],
});
```

`generateOpenApi32` emits field metadata as JSON Schema keywords and emits
security schemes/requirements, operation IDs, summaries, tags and deprecation.
Other generators can read the same fields from the IR directly; `annotations`
is an escape hatch for domain-specific generator metadata.

## Diagnostics

Builder construction checks locally decidable invariants immediately (duplicate
module-owned declarations, duplicate module paths, invalid metadata and
security references). TypeScript checks the shape of builder calls at
authoring time.

Whole-program checks stay in `analyzeProgram`. Diagnostics carry a logical
`module` path such as `shop/models`, never a claim that `.domain` is a
filesystem file. Module addresses inside symbol IDs remain internal.

API declarations are public entry points: a boundary's public surface includes
types reachable from `public event` declarations **and** from API
request/response signatures. Ordinary domain types are not given a separate
`public` flag.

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
```

The installed package exposes the same commands through its
`domain-lang` bin. All commands support `--json`. Schema modules
default-export a `DomainProgramIR` from `defineProgram`.

Repository examples:

- `packages/domain-lang/examples/order-flow.ts`
- `packages/domain-lang/examples/order-api.ts`
- `packages/domain-lang/examples/openapi/OrderApi.openapi.json` (generated by `pnpm generate:api-openapi`)
- `packages/domain-lang/examples/dx/01-inventory.ts` — field metadata, constraints, `Infer`
- `packages/domain-lang/examples/dx/02-ticket-api.ts` — API/operation metadata and security
- `packages/domain-lang/examples/dx/03-boundaries.ts` — public events and API-exposed types across boundaries

## Programmatic API

```ts
import {
  analyzeProgram,
  defineProgram,
  generateOpenApi32,
  generateTypeScript,
  IncrementalProjectAnalyzer,
  loadSchemaProgram,
} from "domain-lang";

const analysis = analyzeProgram(defineProgram(modules));
const files = generateTypeScript(analysis);
const [openapi] = generateOpenApi32(analysis, { apiVersion: "0.1.0" });

// Or load a schema module from disk:
const loaded = await loadSchemaProgram("./my-schema.ts");
```

`generateTypeScript(analysis)` returns `GeneratedFile[]` with `{ path, content }`.
`generateOpenApi32(analysis, options)` returns documents plus `content`.
`IncrementalProjectAnalyzer` is also exported from the same package and tracks
direct `targetId` dependencies for domain types and endpoint references.

## Not in scope yet

- Runtime `parse()` / `validate()` and a built-in Zod generator. Preserve the
  constraints in IR and let the consumer's generator emit validators.
- Full compile-time boundary visibility; the analyzer reports it once the full
  program is built

See [OPENAPI-3.2-EXPERIMENT.md](OPENAPI-3.2-EXPERIMENT.md) for generator details
and current model gaps.
