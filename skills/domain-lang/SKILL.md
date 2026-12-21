---
name: domain-lang
description: Work on the domain-lang TypeScript-first repository: schema builders, Domain IR/analyzer, TypeScript generator, OpenAPI 3.2 generator, architecture report, codegen CLI, incremental analysis, tests and release scripts.
---

# domain-lang agent guide

Work from the repository root.

## Repository map

- `packages/domain-lang/` — the single package `domain-lang`.
  - `src/schema/` — TypeScript builders (`model`, `enumeration`, `union`,
    `alias`, `service`, `endpoint`, `api`, ...) and `Infer`
  - `src/core/` — Domain IR, analyzer, incremental analyzer, TypeScript
    generator, OpenAPI 3.2 generator, architecture report and 3D viewer
  - `src/cli.ts` — `domain-lang` CLI
  - `test/` — all tests; `examples/` — TS examples, generated OpenAPI, architecture report and viewer
- `docs/` — code-first, OpenAPI, architecture report/viewer notes and publishing.
- `scripts/` — npm release checks.

domain-lang is **TypeScript builder first**. There is no `.domain` DSL, LSP,
parser, tree-sitter or Zed extension. Do not reintroduce a second text syntax
unless explicitly asked.

The package has **no runtime dependencies**. All builders, analyzer and
generators are exported from its root; do not reintroduce separate
`domain-lang-core` / `domain-lang-schema` packages.

## Commands

```powershell
pnpm install
pnpm build
pnpm typecheck
pnpm test
pnpm check
pnpm generate:api-openapi
pnpm generate:architecture-report
pnpm generate:architecture-viewer
```

Direct CLI (after build):

```powershell
node packages/domain-lang/dist/cli.js check --schema packages/domain-lang/examples/order-flow.ts
node packages/domain-lang/dist/cli.js gen --schema packages/domain-lang/examples/order-flow.ts --out generated --target typescript
node packages/domain-lang/dist/cli.js openapi --schema packages/domain-lang/examples/order-api.ts --out generated-openapi --api-version 0.1.0
node packages/domain-lang/dist/cli.js report --schema packages/domain-lang/examples/order-flow.ts --out generated-architecture
node packages/domain-lang/dist/cli.js view --schema packages/domain-lang/examples/order-flow.ts --out generated-architecture-viewer
```

Turbo `typecheck` depends on `build` so examples can self-import the package
name `domain-lang` and resolve `dist` types. `test` depends on
`typecheck`.

## Builder/API invariants

- Builder declarations become IR and must pass `analyzeProgram(analysis)`.
- TS builder type refs and endpoint refs use direct `targetId`s.
- `defineModule.declarations` is an optional root list. `defineProgram` walks
  roots and endpoint schemas, auto-registers reachable declaration objects by
  object identity, and always rejects different objects with the same
  module-level name. An undeclared object reachable from multiple modules is
  an ownership error independent of boundary order; explicit declaration
  establishes ownership. This includes sharing one `optional` / `list` / `map`
  / `lazy` wrapper object across modules; visited state is per module and
  ownership is object identity. Boundary export lists are not discovery roots.
  It never merges declarations by structural equality.
- `endpoint(path, options)` is path-first. `PathParameterNames<Path>` infers the
  exact `request.path` keys from a string-literal path; runtime checks remain for
  non-literal paths. `endpoint.request.path` must match the `{name}` placeholders.
- `alias` is the builder name (`typeAlias` was renamed).
- `optional(schema)` means optional query/header/cookie parameter or optional
  request body; otherwise required.
- `nullable(schema)` means the JSON value can be `null` (`T | null`), without
  making a field/parameter optional. `optional(nullable(T))` is the explicit
  optional-and-nullable combination. It also works in list items, map values,
  union payloads, aliases (around scalar/model-like targets) and operation
  results. OpenAPI adds `"null"` to the inline `type` array when possible
  (scalars, object, list, map) and uses `anyOf: [T, { type: "null" }]` for
  `$ref`/composed schemas.
- `object()` is an arbitrary JSON object: `Record<string, unknown>` in Infer and
  generated TypeScript; OpenAPI `{ type: "object", additionalProperties: {} }`.
  Use `model()` for known fields.
- Metadata lives directly on constructors (`scalar("string", { description,
  constraints, ... })`, `optional(item, { ... })`, etc), not in a `withMetadata`
  wrapper. Nested metadata is stored on `TypeExpressionIR.metadata`.
- `optional(...)` is the only requiredness signal. `default` is metadata only:
  it never removes a field from `required`, and built-in TypeScript/OpenAPI
  generators do not fill it. A consumer Zod generator may choose
  `.default(...)` semantics for input schemas; define that policy explicitly
  and keep it separate from output requiredness.
- `error(...)` is a domain/service error model, not an HTTP response type.
  HTTP errors are ordinary 4xx/5xx entries in `endpoint.responses` with a
  content type and body. Do not add a parallel `errorResponse`/`endpoint.errors`
  layer or derive statuses from `service.operation.errors`. A router/Zod
  generator can derive `.errors(...)` and `errorDefinitions` from endpoint
  responses (branch name, status, body schema).
- Recursive `lazy` schemas work in built-in generators through named TypeScript
  references and recursive OpenAPI `$ref`s (there is no cycle expansion).
  `z.lazy`/explicit annotations are needs of a consumer Zod generator, not a
  core limitation.
- `request.contentType` and `request.body` must be given together.
- endpoints are attached to modules; `api` may reference endpoints across
  modules inside its own boundary, but cross-boundary endpoint references are
  rejected by `defineProgram` and diagnosed as `DSL6018` by the analyzer. One
  endpoint object may be listed in exactly one module; duplicate endpoint
  ownership is rejected instead of last-wins. The same holds for one API object
  listed in multiple modules.
- Boundary owns its modules and exports: `defineBoundary({ name, modules,
  exportedEvents, exportedApis })`; `defineModule` has no `boundary` field and
  `defineProgram(boundaries)` is the only top-level program input. `event(...)` has no `public` flag; models also have no
  `public` flag. One boundary may export multiple APIs (e.g. customer/admin),
  generating separate OpenAPI files. Only exported APIs are generated. Duplicate
  entries in a boundary's exported API/event lists are rejected rather than
  leaking into report counts.
- Security is API-scoped via `securityFilter(schemeObject, { endpoints, scopes?,
  accessToken? })`. Multiple filters on one endpoint are AND; uncovered
  endpoints are public. OIDC scopes are optional (empty means auth without extra
  scopes), `openIdConnectUrl` is optional until generation, and access-token
  format (`jwt` / `opaque`) is IR-only metadata.
- Builder construction checks locally decidable duplicates and metadata/security
  misuse. Whole-program semantics stay in `analyzeProgram`; incremental analysis
  receives boundary IR as its second `analyze(sources, boundaries)` argument.
- `SpikeDiagnostic.module` is a logical module path (for example `shop/models`),
  not a filesystem path; never show `.domain` as a file location.
- `generateTypeScript` / `generateOpenApi32` are pure functions returning files;
  the CLI only adds file writing.
- `generateArchitectureReport(analysis)` is deterministic and returns
  `{ report, files }`; files are `architecture.json` and `architecture.md`.
  Report facts use logical ids/module paths (no `.domain`) and never mutate the
  model. Signals (`boundary-cycle`, `unexported-api`,
  `duplicate-declaration-name`, `duplicate-api-name`) are review candidates,
  not errors.
- The experimental 3D viewer is a pure projection of `ArchitectureReport`:
  `buildArchitectureGraph(report)` and `generateArchitectureViewer(report)`
  return self-contained `index.html` + `architecture-graph.json`;
  `renderArchitectureViewerHtml(report)` returns HTML for a server response.
  The Canvas viewer is a recursive galaxy-style zoom: Boundary → Module →
  Declaration/API, showing only immediate children and aggregating descendant
  edges at each level. It has click/breadcrumb navigation, manual drag/wheel +
  zoom/reset camera controls and a node inspector; the scene is static (no
  auto-rotation or moving particles). Module edges are aggregated client-side
  from declaration-dependency edges.
  Browser assets are plain `.js`/`.css` next to `architecture-viewer.ts` in
  `src/core/api`; package build scripts copy them to `dist/core/api` via
  `scripts/copy-viewer-assets.mjs` (keep that step when editing build scripts).
- `generateTypeScript` emits declaration types, error classes, service
  interfaces and `OperationResult`; it does not emit endpoint request/query
  schema names, Zod validators, routers, handlers, Orval configs or other
  framework glue. `generateOpenApi32` emits documents only. Request schema
  naming, runtime validation and framework integration belong to consumer
  generators.
- Core constraints are validation keywords only. There are no built-in trim or
  coerce transformations or generic `email`/`url` formats; `pattern` can
  approximate format validation. Custom generators may consume `annotations`,
  but built-in TypeScript/OpenAPI generators do not render them.
- `generateOpenApi32` throws for shapes it cannot faithfully map (same-status
  response branches with different headers, mixed body/no-body, `Accept` /
  `Authorization` header params). Don't weaken this silently.
- OpenAPI supports `request.cookies`, optional request bodies via
  `body: optional(...)`, `1XX`…`5XX` response ranges, and streaming
  `itemSchema` (SSE uses a `data` contentMediaType/contentSchema envelope).
  Numeric constraints on string-wire `long`/`decimal` stay IR-only and are not
  emitted as non-applicable numeric JSON Schema keywords. Resolve alias `$ref`
  targets through alias chains before deciding which constraints apply; union
  `oneOf` schemas use the `object` type hint.
- Response branch names are internal grouping keys and must never be copied
  into OpenAPI Response Object descriptions; absent an explicit description,
  emit `""`. Cookie parameter names must be non-empty HTTP tokens
  (`DSL6022` otherwise).
- Shared diagnostics codes retain their `DSL*` prefix for compatibility.
- Keep semantic rules shared by full and incremental analysis.

## Edit and verification workflow

1. Edit `packages/domain-lang/src` and tests under `packages/domain-lang/test/`.
2. If examples or the OpenAPI generator change, run `pnpm generate:api-openapi`.
3. If the report schema or examples change, run `pnpm generate:architecture-report`.
4. If the viewer/client assets or report projection change, run
   `pnpm generate:architecture-viewer`.
5. Run `pnpm build` and `pnpm check`.
6. Keep `README.md`, `docs/CODE-FIRST.md`, `docs/OPENAPI-3.2-EXPERIMENT.md`,
   `docs/ARCHITECTURE-REPORT.md`, `docs/ARCHITECTURE-VIEWER.md`
   accurate; no `.domain`/Langium claims and no references to removed packages.
7. Clean `node_modules`, `dist`, `tmp`, `.turbo` when finishing a task.

## Current limitations / backlog

- Runtime validation / Zod generation is consumer-generator responsibility; core
  preserves metadata/constraints in IR.
- OpenAPI responses without explicit description metadata emit `""`; response
  branch names are never used as descriptions. Generated-code wire serialization
  choices (e.g. `Map` versus JSON object) belong to generators, not to core IR
  semantics.
- `long` is a string in `Infer`, generated TypeScript and OpenAPI (format
  `int64`), matching the JSON-safe wire representation; `decimal` is string.
- Built-in generators do not implement field-level `.default()` application,
  `.trim()`/`.coerce()` transformations or named endpoint request-schema exports;
  these are consumer-generator/application decisions, not core IR semantics.

## Releases

Only `domain-lang` is published; it shares one version and has no runtime
dependencies. `node scripts/release-npm.mjs pack` validates the tarball without
publishing; `publish` is reserved for the release workflow. Read
`docs/NPM-PUBLISHING.md`. Do not publish or change npm auth without explicit
user approval.
