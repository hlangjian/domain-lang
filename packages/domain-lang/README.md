# domain-lang

TypeScript code-first CLI and API for
[domain-lang](https://github.com/hlangjian/domain-lang).

It is the single installable package: builders, analyzer, TypeScript
generator, OpenAPI 3.2 generator and CLI are all included. There are no
separate core/schema packages and no runtime dependencies.

## CLI

```powershell
domain-lang check --schema model.ts
domain-lang gen --schema model.ts --out generated --target typescript
domain-lang openapi --schema model.ts --out generated-openapi --api-version 0.1.0
domain-lang report --schema model.ts --out architecture
domain-lang view --schema model.ts --out architecture-viewer
```

The schema module default-exports a `DomainProgramIR` from `defineProgram`.
Use `--json` for machine-readable output and `--generator` for a custom
TypeScript generator. `openapi` writes one `<apiName>.openapi.json` per API
exported by a boundary.

## API

The package exports builders, analyzer, TypeScript generator and OpenAPI
generator from the same root entry point:

```ts
import {
  alias,
  analyzeProgram,
  api,
  apiKeySecurity,
  buildArchitectureGraph,
  defineBoundary,
  defineModule,
  defineProgram,
  endpoint,
  generateArchitectureReport,
  generateArchitectureViewer,
  generateOpenApi32,
  generateTypeScript,
  model,
  openIdConnectSecurity,
  optional,
  scalar,
  securityFilter,
  type Infer,
} from "domain-lang";
```

Builder highlights:

- `alias` names a reusable type (`typeAlias` was renamed)
- `scalar("string", { description, examples, constraints })` puts metadata and
  constraints directly on the schema constructor
- `object()` models an arbitrary JSON object (`Record<string, unknown>` in
  `Infer` and generated TypeScript; an open `type: object` schema in OpenAPI)
- `nullable(schema)` models required fields that can be JSON `null`
  (`T | null` in Infer/generated TypeScript; OpenAPI adds `"null"` to an inline
  `type` array or uses `anyOf` for `$ref`/composed schemas); combine with
  `optional(...)` for optional nullable fields
- `endpoint("/tickets/{ticketId}", options)` infers required `request.path` keys
  from the string-literal path; `request.cookies`, `body: optional(...)` and
  `1XX`–`5XX` status ranges are supported
- OpenAPI 3.2 generator emits streaming `itemSchema` for sequential media types
  (`text/event-stream`, NDJSON/JSONL, JSON sequences, multipart/mixed)
- `api({ ..., securityFilters: [securityFilter(scheme, { endpoints, scopes,
  accessToken })] })` declares API-scoped security; multiple filters are ANDed,
  uncovered endpoints stay public
- `openIdConnectSecurity({ name, scopes, openIdConnectUrl? })` supports a local
  `as const` scope allow-list, an optional discovery URL and optional
  `accessToken: { format: "jwt" | "opaque" }` on filters
- `defineBoundary({ name, modules, exportedApis, exportedEvents })` owns its
  modules and makes exports explicit; `defineProgram(boundaries)` is the only
  program-level input and OpenAPI generation only emits exported APIs
- `declarations` is optional root list rather than a complete inventory:
  `defineProgram` auto-discovers declaration objects reachable from fields,
  union variants, list/map/optional/lazy and endpoint schemas. Different objects
  claiming the same declaration name in a module are always an error; an
  undeclared object reachable from multiple modules is an ownership error
- an `api` may reference endpoints across modules within its boundary, but not
  from another boundary
- `generateArchitectureReport(analysis)` emits `architecture.json` and
  `architecture.md` with boundary surfaces, boundary dependency graph,
  context-rich symbol dependencies, API/event catalogs and review signals
- `generateArchitectureViewer(report)` emits a self-contained 3D `index.html`
  and `architecture-graph.json`; `renderArchitectureViewerHtml(report)` returns
  the HTML string for server responses. Both are static and need no server
  framework or frontend dependency

Semantics and scope:

- `optional(...)` controls whether fields can be omitted; `default` is
  metadata only and does not make a field optional in TypeScript or OpenAPI.
- `error(...)` is a domain/service error model. HTTP error responses are
  ordinary 4xx/5xx entries in `endpoint.responses`; there is no separate API
  error list or automatic status mapping.
- Recursive `lazy(...)` schemas are emitted as named TypeScript references and
  OpenAPI `$ref`s.
- The built-in TypeScript generator emits declaration types and service
  interfaces, not Zod validators, named request-schema exports, routers,
  handlers or framework configs.

See the repository [README](https://github.com/hlangjian/domain-lang#readme)
and [code-first guide](https://github.com/hlangjian/domain-lang/blob/main/docs/CODE-FIRST.md)
for examples.

## License

MIT
