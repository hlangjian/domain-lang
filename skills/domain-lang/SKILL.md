---
name: domain-lang
description: Work on the domain-lang repository or edit .domain models. Use for the Langium compiler, CLI, LSP, TypeScript generator, incremental analysis, Tree-sitter grammar, or Zed extension in this pnpm/Turborepo monorepo. Includes the language rules, edit/regeneration workflow, validation commands, invariants, and release pointers.
---

# domain-lang agent guide

Use this guide whenever you read or modify files in this repository or write
`.domain` source files.

## Repository map

- `packages/core/` — package `domain-lang-core`: Langium-neutral Domain IR,
  analyzer, incremental engine and TypeScript generator.
- `packages/schema/` — package `domain-lang-schema`: TypeScript code-first
  builder (`model`, `enumeration`, `union`, `typeAlias`, `service`, ...) and
  `Infer` types. Experimental API builders: `endpoint(...)`, `api(...)`, and
  `defineModule({ endpoints, apis })`; they produce the same EndpointIR/ApiIR
  as `.domain` and feed `generateOpenApi32`. TS builder is the primary surface
  for API-layer features; DSL support follows after.
- `packages/codegen/` — package `domain-lang-codegen`: Langium-free code-first
  CLI/API; depends only on core + schema.
- `packages/compiler/` — package `domain-lang-cli`: Langium grammar, AST→IR
  adapter, CLI, LSP and formatters.
- `tree-sitter-domain/` — Tree-sitter grammar used only for editor syntax
  highlighting. It does not validate models.
- `editors/zed/` — grammar-only Zed extension. It has no Rust code and does not
  start the LSP. Its `extension.toml` pins a monorepo commit for the grammar.
- `docs/` — editor distribution research and publishing notes.
- `skills/domain-lang/` — this guide.

The repository is a pnpm workspace managed with Turborepo. Run commands from the
repository root unless noted otherwise.

## Commands

```powershell
pnpm install
pnpm build
pnpm typecheck
pnpm test
pnpm check:example
pnpm check:format:example
pnpm generate:example
pnpm typecheck:example
pnpm grammar:generate
pnpm lsp
```

Run the CLI inside the compiler package:

```powershell
pnpm --dir packages/compiler exec tsx src/cli.ts check --config examples/order-flow/domain.config.json --json
pnpm --dir packages/compiler exec tsx src/cli.ts fmt --config examples/order-flow/domain.config.json --check
pnpm --dir packages/compiler exec tsx src/cli.ts gen `
  --config examples/order-flow/domain.config.json `
  --out examples/order-flow/generated --target typescript
pnpm --dir packages/compiler exec tsx src/cli.ts gen `
  --schema examples/order-flow-codefirst.ts --out generated --target typescript
```

For code-first work use the Langium-free package instead:

```powershell
pnpm --filter domain-lang-codegen exec tsx src/cli.ts check --schema ../compiler/examples/order-flow-codefirst.ts --json
pnpm --filter domain-lang-codegen exec tsx src/cli.ts gen --schema ../compiler/examples/order-flow-codefirst.ts --out ../../tmp/codefirst-out --target typescript
```

`pnpm typecheck` and `pnpm test` use Turborepo across the workspace.
`pnpm grammar:generate` regenerates the Tree-sitter parser.
`pnpm build` builds core, schema, codegen and compiler. See `docs/CODE-FIRST.md` for the
code-first builder API; `docs/IR-SPEC.md` describes the shared IR. The CLI
package also exposes programmatic exports (`analyzeProgram`,
`generateTypeScript`).

## Language rules

- Source of truth: `packages/compiler/src/language/domain.langium`.
- Description metadata is `@description inline Markdown` or an indented
  `@description { ... }` block. There is no ordinary comment syntax. Preserve
  the custom token matcher in `src/language/description.ts`.
- Top-level: optional module header, imports, then `model`, `type`, `enum`,
  `union`, `error`, optional `public` `event`, and `service`.
- `type X = Y` is a transparent alias. Do not generate brands or wrappers.
- `union` is closed and at least one variant must carry a payload
  (`Variant(Type)`). Generated branches use `kind` as the tag and `value` for the
  payload inside a same-name `declare namespace`.
- Errors generate classes extending `Error` with `static readonly code` and
  instance `data`; only that code field is intentionally readonly.
- `list<T>`, `map<K,V>`, `optional<T>` are built-ins. `optional` is only allowed
  as the complete field/parameter type; `void` only as a Service result.
- Boundary public closure is seeded by `public event`. Non-public declarations
  cannot be reached across a boundary (`DSL4002`), and a plain `event` leaking
  into the public closure is an error (`DSL4003`).
- No default values, constraints, invariants, ordinary comments, or additional
  scalar types should be invented without changing the language grammar,
  analyzer, generator, tests and examples together.

## Semantic analysis and LSP

- `src/language/project-analysis.ts` is the full semantic analyzer.
- `packages/core/src` is the Langium-free IR/analyzer/generator.
  `packages/compiler/src/ir/from-langium.ts` is the only Langium AST→IR adapter.
- Keep semantic rules in core only; the incremental analyzer must call the
  same `validateModule`/`analyzeModuleReferences` helpers as full analysis.
- `src/language/incremental-project-analysis.ts` is the module-level incremental
  analyzer used by the LSP. A changed module invalidates its transitive
  dependents using the union of old and new dependency edges: imports plus
  direct `targetId` references (so code-first nested references invalidate too);
  unrelated modules reuse state.
- `src/language/workspace-analysis.ts` owns the per-LSP shared cache.
- Boundary directories come from workspace-root `domain.config.json`; without
  it the first child directory is the boundary.
- Hover text comes from `@description`, not comments.
- `src/cli.ts` has `check`, `fmt [--check]` and `gen`; `--json` is supported.
- Experimental `endpoint`/`api` declarations are part of the same grammar;
  `docs/API-EXPERIMENT.md` documents the syntax and validation codes.
  `.api` files are parsed by the same language service and can be loaded beside
  `.domain` files; `pnpm check:api-example` checks `examples/api-flow`.
  `domain-lang openapi --config ... --out ...` generates OpenAPI 3.2;
  `pnpm generate:api-openapi` regenerates the checked-in example. The generator
  currently throws for shapes it cannot represent faithfully (same-status
  different response headers, `Accept`/`Authorization` header params, duplicate
  api names); findings are in `docs/OPENAPI-3.2-EXPERIMENT.md`.
- Custom generators export a `DomainGenerator` from
  `src/codegen-sdk.ts` and load with `gen --generator file.ts`.
  Returned paths are relative to the output directory; never touch the
  filesystem from a generator.

## Edit and regeneration workflow

1. If the grammar changes, edit `packages/compiler/src/language/domain.langium`
   and run `pnpm langium:generate`.
2. Edit code/tests. `src/language/generated/` and
   `examples/order-flow/generated/` are generated; never hand-edit them.
3. If examples or the generator change, run `pnpm generate:example` and then
   `pnpm typecheck:example`.
4. Run `pnpm typecheck`, `pnpm test`, `pnpm check:format:example` and
   `pnpm check:example`.
5. If syntax changed, update the Tree-sitter grammar as well:
   - grammar: `tree-sitter-domain/grammar.js`
   - special token scanner: `tree-sitter-domain/src/scanner.c`
   - commit it; then update the monorepo commit in
     `editors/zed/extension.toml` (`[grammars.domain].rev`)
   - run `pnpm grammar:generate` and validate examples with Tree-sitter.

Tests live in `packages/compiler/test/`. They verify description lexing,
semantic validation, incremental invalidation, LSP providers/server, formatter,
CLI, custom generators and strict compilation of the checked-in example.

## Zed extension and publishing

- `editors/zed` is grammar-only: do not add `Cargo.toml`, Rust code, or a
  `language_servers` table for this read-only highlighting extension.
- It relies on `tree-sitter-domain/`. In the monorepo `extension.toml` points at
  the public repository and uses `path = "tree-sitter-domain"` with a pinned
  commit; the license file must remain at `editors/zed/` root (MIT).
- Publishing is a PR to `zed-industries/extensions` adding this repository as a
  submodule and an `extensions.toml` entry with `path = "editors/zed"`.
- Read `docs/EDITOR-DISTRIBUTION.md` before publishing. There is no CI workflow
  by default except `.github/workflows/publish.yml`, which runs only on `v*` tags
  or manual dispatch and uses npm Trusted Publishing (no `NPM_TOKEN`). Read
  `docs/NPM-PUBLISHING.md` for the one-time first publish and trusted-publisher
  setup. Standard GitHub-hosted runners are free/unlimited on public
  repositories; set a stop-usage budget as a guard.
- The npm publish order is `domain-lang-core` → `domain-lang-schema` →
  `domain-lang-codegen` → `domain-lang-cli`, all at the same version.
  `node scripts/release-npm.mjs pack` validates tarballs without publishing;
  `publish` is reserved for the release workflow. Four separate Trusted
  Publisher configurations are required.
- Do not claim semantic diagnostics, hover or go-to-definition from the Zed
  grammar extension. Those belong to the LSP path.
