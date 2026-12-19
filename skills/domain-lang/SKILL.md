---
name: domain-lang
description: Work on the domain-lang TypeScript-first repository: schema builders, Domain IR/analyzer, TypeScript generator, OpenAPI 3.2 generator, codegen CLI, incremental analysis, tests and npm release scripts.
---

# domain-lang agent guide

Work from the repository root.

## Repository map

- `packages/core/` — `domain-lang-core`: Domain IR, analyzer, incremental
  analyzer, TypeScript generator, OpenAPI 3.2 generator, CLI loader helpers.
- `packages/schema/` — `domain-lang-schema`: TypeScript code-first builders
  (`model`, `enumeration`, `union`, `typeAlias`, `service`, `endpoint`, `api`,
  ...) and `Infer` types.
- `packages/codegen/` — `domain-lang-codegen`: Langium-free CLI and API entry
  point; depends only on core + schema. Tests and examples live here.
- `docs/` — code-first and OpenAPI notes.
- `scripts/` — npm release checks.

domain-lang is **TypeScript builder first**. The `.domain` Langium DSL,
LSP, parser, tree-sitter and Zed extension were removed. Do not reintroduce a
second text syntax unless explicitly asked.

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
node packages/codegen/dist/cli.js check --schema packages/codegen/examples/order-flow.ts
node packages/codegen/dist/cli.js gen --schema packages/codegen/examples/order-flow.ts --out generated --target typescript
node packages/codegen/dist/cli.js openapi --schema packages/codegen/examples/order-api.ts --out generated-openapi --api-version 0.1.0
```

Package graph: `domain-lang-core` → `domain-lang-schema` → `domain-lang-codegen`,
with codegen also depending directly on core. No Langium dependency exists.

## Builder/API invariants

- Builder declarations become IR and must pass `analyzeProgram(analysis)`.
- TS builder type references and endpoint refs use direct `targetId`s.
- `endpoint.request.path` names must exactly match `{name}` placeholders in
  `endpoint.path`.
- `optional(schema)` means optional query/header parameter; otherwise required.
- `request.contentType` and `request.body` must be given together.
- endpoints are attached to modules; `api` references endpoint builder objects
  and can span modules.
- `generateOpenApi32` throws for shapes it cannot faithfully map (same-status
  response branches with different headers, mixed body/no-body, `Accept` /
  `Authorization` header params). Don't weaken this silently.
- Shared diagnostics codes retain their `DSL*` prefix for compatibility.
- Keep semantic rules in core; full and incremental analyzers share
  `validateModule` / `analyzeModuleReferences`.

## Edit and verification workflow

1. Edit builder/core/codegen code and tests under `packages/codegen/test/`.
2. If examples or the OpenAPI generator change, run `pnpm generate:api-openapi`.
3. Run `pnpm build` and `pnpm check`.
4. Keep docs (`README.md`, `docs/CODE-FIRST.md`,
   `docs/OPENAPI-3.2-EXPERIMENT.md`) accurate; no `.domain`/Langium claims.
5. Clean `node_modules`, `dist`, `tmp`, `.turbo` when finishing a task.

## Current limitations / backlog

- TS builder-first; no separate text syntax.
- Runtime validation/Zod adapter and example/default/schema constraints not done.
- OpenAPI: streaming (`itemSchema` via content-type), security primitives
  (openid-connect, api-key), cookie params, response-description removal,
  `long`/map-key refinements, deprecated metadata remain not implemented.

## Releases

Three packages (`domain-lang-core`, `domain-lang-schema`,
`domain-lang-codegen`) share one version. `node scripts/release-npm.mjs pack`
validates tarballs without publishing; `publish` is reserved for the release
workflow. Read `docs/NPM-PUBLISHING.md`. Do not publish or change npm auth
without explicit user approval.
