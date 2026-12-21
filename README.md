# domain-lang

A TypeScript-first domain modeling and API contract toolchain.

Models and API contracts are written as ordinary TypeScript with
`domain-lang`. Analyzer, TypeScript generator and OpenAPI 3.2 generator
are exported from the same package.

## Repository layout

```text
packages/domain-lang/   the single public package: builders, analyzer, generators, CLI
docs/               usage, OpenAPI details, publishing notes
scripts/            npm release checks
```

Inside the package:

```text
src/schema/   TypeScript builders and Infer
src/core/     Domain IR, analyzer, incremental analysis, generators
src/cli.ts    domain-lang command
```

`packages/domain-lang` has no runtime dependencies. Installing `domain-lang`
is enough for VS Code / TypeScript to see the entire API:

```ts
import {
  analyzeProgram,
  api,
  defineModule,
  defineProgram,
  endpoint,
  generateOpenApi32,
  generateTypeScript,
  model,
  scalar,
  type Infer,
} from "domain-lang";
```

## Features

- TypeScript builders for models, enums, closed unions, events, errors,
  services, type aliases, lists, maps, optional/nullable fields, arbitrary JSON
  objects and lazy refs
- Independent `endpoint` and `api` builders for HTTP API contracts
- Schema constructors take typed metadata/constraints directly:
  descriptions, examples, defaults, deprecation and custom annotations
- API-scoped `securityFilter`s: API key / OpenID Connect, scopes, access-token format and AND composition
- Static `Infer<typeof Schema>` output types for models, enums and unions
- Semantic analysis: unresolved types, builtin usage, boundary visibility,
  path/parameter matching, response structure checks, endpoint/API validation
- Incremental analysis with direct `targetId` dependency tracking
- Declaration-level TypeScript code generation (models, error classes, service
  interfaces); runtime validators, routers and framework glue are consumer generators
- OpenAPI 3.2 JSON generation from boundary-exported API declarations
- HTTP contracts support cookie parameters, optional request bodies, `1XX`–`5XX`
  status ranges and streaming `itemSchema` (including SSE envelopes)
- Architecture report generation (`architecture.json` + `architecture.md`) for boundary/domain review
- Experimental 3D architecture viewer: self-contained HTML + graph projection with recursive boundary → module → declaration zoom
- Boundary declares `exportedEvents` and `exportedApis`; diagnostics use logical module paths without fake `.domain` file locations
- Boundaries own their modules; `defineProgram(boundaries)` takes the boundary list as its only program input
- Root-driven declaration auto-discovery: inline union payloads and endpoint-reachable types are collected by object identity, with duplicate-name and ambiguous cross-module ownership errors
- APIs may reference endpoints only within their own boundary; cross-boundary endpoint references are rejected in builder and analyzer
- CLI commands `check`, `gen`, `openapi`, `report` and `view`

## Install and verify

```powershell
pnpm install
pnpm build
pnpm test
pnpm check
```

## Install from GitHub

Before the package is published to npm, another project can install the
package straight from this repository's monorepo subdirectory:

```powershell
npm install "git+https://github.com/hlangjian/domain-lang.git#2d986004498b1addfba17692140d0a5d3c67e87b::path:packages/domain-lang"
```

The `path:` subdirectory part is required. The install runs the package's
`prepare` script (`tsc -p tsconfig.build.json`) and needs Node.js >= 22.18.
Pin a commit for reproducible installs; replace the hash with a newer commit
when testing newer changes. npm rewrites the saved spec to the equivalent
`github:hlangjian/domain-lang#<commit>::path:packages/domain-lang` form.

## Quick start

Build and run the CLI from the repository:

```powershell
pnpm build
node packages/domain-lang/dist/cli.js check `
  --schema packages/domain-lang/examples/order-flow.ts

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

After installing the package, the same commands are available through the
`domain-lang` bin. All commands support `--json`.

## Minimal programmatic example

```ts
import {
  analyzeProgram,
  defineBoundary,
  defineModule,
  defineProgram,
  generateTypeScript,
  model,
  optional,
  scalar,
  type Infer,
} from "domain-lang";

const Order = model("Order", {
  id: scalar("uuid"),
  note: optional(scalar("string")),
});
type Order = Infer<typeof Order>;

const SalesBoundary = defineBoundary({
  name: "sales",
  modules: [defineModule({ name: "ordering", declarations: [Order] })],
});
const program = defineProgram([SalesBoundary]);

const analysis = analyzeProgram(program);
const files = generateTypeScript(analysis);
```

See [docs/CODE-FIRST.md](docs/CODE-FIRST.md) for the builder/API guide and
[docs/OPENAPI-3.2-EXPERIMENT.md](docs/OPENAPI-3.2-EXPERIMENT.md) for the OpenAPI
generator mapping and known gaps. See
[docs/ARCHITECTURE-REPORT.md](docs/ARCHITECTURE-REPORT.md) for the architecture
report schema and signals. See
[docs/ARCHITECTURE-VIEWER.md](docs/ARCHITECTURE-VIEWER.md) for the experimental
3D viewer and server integration options.

## Examples

- `packages/domain-lang/examples/dx/01-inventory.ts` — metadata, constraints,
  enums, unions, maps and `Infer`
- `packages/domain-lang/examples/dx/02-ticket-api.ts` — operation metadata,
  API keys, OpenID Connect, parameter constraints and security requirements
- `packages/domain-lang/examples/dx/03-boundaries.ts` — boundary-exported events/APIs
  and an API-exposed type consumable from another boundary
- `packages/domain-lang/examples/order-flow.ts` — models, unions, events, errors,
  services and boundaries
- `packages/domain-lang/examples/order-api.ts` — endpoints, API composition and
  OpenAPI 3.2 example
- `packages/domain-lang/examples/openapi/OrderApi.openapi.json` — checked-in output
  regenerated by `pnpm generate:api-openapi`
- `packages/domain-lang/examples/architecture/architecture.json` and `architecture.md`
  — checked-in architecture report generated by `pnpm generate:architecture-report`
- `packages/domain-lang/examples/architecture-viewer/index.html` and `architecture-graph.json`
  — checked-in experimental viewer generated by `pnpm generate:architecture-viewer`

## Releases

`domain-lang` is prepared for npm Trusted Publishing but has not been
published yet. See [docs/NPM-PUBLISHING.md](docs/NPM-PUBLISHING.md).
