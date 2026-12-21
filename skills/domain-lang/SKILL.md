---
name: domain-lang
description: Work on the domain-lang TypeScript-first repository: schema builders, Domain IR/analyzer, TypeScript generator, OpenAPI 3.2 generator, codegen CLI, incremental analysis, tests and release scripts.
---

# domain-lang agent guide

Work from the repository root.

## Repository map

- `packages/domain-lang/` — the single package `domain-lang`.
  - `src/schema/` — TypeScript builders (`model`, `enumeration`, `union`,
    `typeAlias`, `service`, `endpoint`, `api`, ...) and `Infer`
  - `src/core/` — Domain IR, analyzer, incremental analyzer, TypeScript
    generator, OpenAPI 3.2 generator
  - `src/cli.ts` — `domain-lang` CLI
  - `test/` — all tests; `examples/` — TS examples and generated OpenAPI
- `docs/` — code-first and OpenAPI notes and publishing.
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
```

Direct CLI (after build):

```powershell
node packages/domain-lang/dist/cli.js check --schema packages/domain-lang/examples/order-flow.ts
node packages/domain-lang/dist/cli.js gen --schema packages/domain-lang/examples/order-flow.ts --out generated --target typescript
node packages/domain-lang/dist/cli.js openapi --schema packages/domain-lang/examples/order-api.ts --out generated-openapi --api-version 0.1.0
```

Turbo `typecheck` depends on `build` so examples can self-import the package
name `domain-lang` and resolve `dist` types. `test` depends on
`typecheck`.

## Builder/API invariants

- Builder declarations become IR and must pass `analyzeProgram(analysis)`.
- TS builder type refs and endpoint refs use direct `targetId`s.
- `endpoint.request.path` names must exactly match `{name}` placeholders in
  `endpoint.path`.
- `optional(schema)` means optional query/header parameter; otherwise required.
- `request.contentType` and `request.body` must be given together.
- endpoints are attached to modules; `api` references endpoint builder objects
  and can span modules.
- A boundary's public surface is `public event` closure plus types reachable
  from API request/response signatures. Do not add a `public` flag to models.
- `withMetadata` preserves `Infer`, carries field metadata into IR and lets the
  built-in OpenAPI generator emit JSON Schema keywords. Declarations and
  endpoint/API options accept contract metadata; `annotations` is the escape
  hatch for user generators.
- Builder construction checks locally decidable duplicates and metadata/security
  misuse. Whole-program semantics stay in `analyzeProgram`.
- `SpikeDiagnostic.module` is a logical module path (for example `shop/models`),
  not a filesystem path; never show `.domain` as a file location.
- `generateTypeScript` / `generateOpenApi32` are pure functions returning files;
  the CLI only adds file writing.
- `generateOpenApi32` throws for shapes it cannot faithfully map (same-status
  response branches with different headers, mixed body/no-body, `Accept` /
  `Authorization` header params). Don't weaken this silently.
- Shared diagnostics codes retain their `DSL*` prefix for compatibility.
- Keep semantic rules shared by full and incremental analysis.

## Edit and verification workflow

1. Edit `packages/domain-lang/src` and tests under `packages/domain-lang/test/`.
2. If examples or the OpenAPI generator change, run `pnpm generate:api-openapi`.
3. Run `pnpm build` and `pnpm check`.
4. Keep `README.md`, `docs/CODE-FIRST.md`, `docs/OPENAPI-3.2-EXPERIMENT.md`
   accurate; no `.domain`/Langium claims and no references to removed packages.
5. Clean `node_modules`, `dist`, `tmp`, `.turbo` when finishing a task.

## Current limitations / backlog

- Runtime validation / Zod generation is consumer-generator responsibility; core
  preserves metadata/constraints in IR.
- OpenAPI: streaming (`itemSchema` via content-type), cookie params,
  response-description removal, `long`/map-key refinements remain not
  implemented.

## Releases

Only `domain-lang` is published; it shares one version and has no runtime
dependencies. `node scripts/release-npm.mjs pack` validates the tarball without
publishing; `publish` is reserved for the release workflow. Read
`docs/NPM-PUBLISHING.md`. Do not publish or change npm auth without explicit
user approval.
