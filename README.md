# domain-lang

An experimental v0 implementation of the Domain Language described in this session.

The implementation uses Langium for parsing and editor infrastructure, while the
domain type system, boundary visibility, semantic IR-like analysis, and
TypeScript emitter live in this repository.

## Repository layout

This is a pnpm workspace managed with Turborepo:

```text
packages/core/           Langium-neutral IR, analyzer, generated-file contract (domain-lang-core)
packages/schema/         TypeScript code-first builder and Infer (domain-lang-schema)
packages/codegen/        Langium-free code-first CLI/API (domain-lang-codegen)
packages/compiler/       Langium frontend, CLI, LSP and tests (package domain-lang-cli)
tree-sitter-domain/      Tree-sitter grammar for syntax highlighting
editors/zed/             grammar-only Zed extension
docs/                    editor distribution and publishing notes
turbo.json               workspace task graph and caching
pnpm-workspace.yaml      workspace packages and approved install scripts
```

Root scripts delegate to the compiler package or Turborepo, so the usual
commands still run from the repository root.

## Status

Implemented and tested:

- `.domain` files, `@description` single-line and indented Markdown blocks.
- Models, `type` (transparent TypeScript aliases), `enum`, closed tagged `union`,
  Error, Event, `public event`, Service with declared Error sets.
- Relative-path module imports, named imports with aliases, namespace imports.
- Langium cross-references for type names, backed by a custom `ScopeProvider`
  that understands path imports: go-to-definition, find references and
  completion are verified by tests.
- Public closure seeded by `public event`; cross-boundary access to non-public
  declarations is rejected (`DSL4002`), and leaking a plain event into the
  public closure is rejected (`DSL4003`).
- Type and declaration validation, including builtin arity, optional placement,
  `void` placement, union/enum shape, newtype target, service error references,
  duplicate names, and module name/path consistency.
- Module-level incremental semantic analysis shared by scoping and validation:
  unchanged modules keep their previous symbol/resolution/diagnostic state;
  changed modules invalidate only their transitive importers, with unresolved
  import paths included in the dependency graph.
- A runnable stdio LSP server (`pnpm lsp`) that uses real LSP workspace folders.
- LSP workspace parsing honors `domain.config.json` boundary directories, and
  hover shows `@description` content as Markdown.
- Canonical formatter for top-level layout, blocks, colon spacing and
  description-bearing members; exposed through LSP and `domain-lang fmt`.
- Grammar-only Zed extension for readable `.domain` files:
  [editors/zed](editors/zed) registers the language, syntax highlighting,
  bracket matching and outline. It needs no Rust and does not start the LSP.
- TypeScript generator with simple type aliases, mutable data interfaces,
  string enums, discriminated unions, Error subclasses, and `OperationResult`
  service contracts.
- Langium-neutral Domain IR shared by the `.domain` frontend and a TypeScript
  code-first builder (`domain-lang-schema` in this repo). The builder is a
  Zod-like API with `Infer` and emits the same IR; see
  [docs/CODE-FIRST.md](docs/CODE-FIRST.md).
- CLI: `check`, `fmt [--check]`, and `gen` for `.domain` projects; the separate
  `domain-lang-codegen` package provides `check`/`gen --schema model.ts`
  without depending on Langium.
- Experimental HTTP API contracts: independent `endpoint` declarations and
  cross-file `api` composition (`.api` files or `.domain` files). This experiment
  covers syntax, IR, validation, Langium cross-references and an OpenAPI 3.2
  generator (`domain-lang openapi`). See
  [docs/API-EXPERIMENT.md](docs/API-EXPERIMENT.md) and
  [docs/OPENAPI-3.2-EXPERIMENT.md](docs/OPENAPI-3.2-EXPERIMENT.md).
- Example `packages/compiler/examples/order-flow` with two boundaries, generated TypeScript,
  hand-written consumer code, and compile-time negative tests.

Not yet production-ready:

- LSP boundary lookup reads `domain.config.json` from the workspace root. If
  there is no config, the first directory below the workspace root is treated as
  the boundary. A packaged VS Code extension is not provided yet.
- Only the TypeScript emitter exists. No serializers, HTTP bindings, database
  metadata, or validators are generated.
- Generated scalar mapping is intentionally lossless-ish but not ergonomic:
  `decimal`, `date`, `time`, `datetime`, `instant`, `duration`, `uuid` map to
  `string`; `long` maps to `bigint`. A runtime library for decimals/dates can be
  added later.

## Quick start

```powershell
pnpm install
pnpm build
pnpm langium:generate
pnpm grammar:generate
pnpm typecheck
pnpm test
pnpm check:example
pnpm fmt:example
pnpm check:format:example
pnpm generate:example
pnpm typecheck:example
```

Generate directly from a TypeScript model with the Langium-free codegen
package:

```powershell
pnpm build
node packages/codegen/dist/cli.js gen `
  --schema packages/compiler/examples/order-flow-codefirst.ts `
  --out generated --target typescript
```

### npm toolchain packages

Four packages are prepared for npm: `domain-lang-core`, `domain-lang-schema`,
`domain-lang-codegen` and `domain-lang-cli` (CLI bins `domain-lang` and
`domain-lang-lsp`). Their first publish is still pending the account login.
`node scripts/release-npm.mjs pack` builds and validates all four tarballs;
the GitHub Actions workflow `.github/workflows/publish.yml` publishes them in
dependency order via npm Trusted Publishing without an `NPM_TOKEN`. See
[docs/NPM-PUBLISHING.md](docs/NPM-PUBLISHING.md) for the one-time first
publish and trusted-publisher setup.

CLI:

```powershell
pnpm --dir packages/compiler exec tsx src/cli.ts check --config examples/order-flow/domain.config.json --json
pnpm --dir packages/compiler exec tsx src/cli.ts fmt --config examples/order-flow/domain.config.json --check
pnpm --dir packages/compiler exec tsx src/cli.ts gen `
  --config examples/order-flow/domain.config.json `
  --out examples/order-flow/generated `
  --target typescript
```

Run the language server over stdio:

```powershell
pnpm lsp
```

Open `packages/compiler/examples/order-flow` as the workspace folder. Its `domain.config.json`
maps the `domain/sales` and `domain/fulfillment` directories to boundaries
`sales` and `fulfillment`. Without a config file, the workspace root's immediate
children are used as boundary directories. The smoke test in
`packages/compiler/test/lsp-server.test.ts` starts this process, performs the LSP handshake,
opens `domain/sales/ordering.domain`, receives diagnostics, and requests
go-to-definition for `Pricing.Money`.

### Zed grammar extension (read-only highlighting)

The `tree-sitter-domain` directory contains the Tree-sitter grammar. The
`editors/zed` directory is a grammar-only Zed extension with no Rust code and
no language-server entry, suitable for reading `.domain` files in Zed.

In Zed run `zed: install dev extension` and select `editors/zed`. The local
`extension.toml` points at this public monorepo (`hlangjian/domain-lang`), pins
the grammar commit and uses `path = "tree-sitter-domain"`. After a grammar
change, commit the monorepo and update `rev` in
[editors/zed/extension.toml](editors/zed/extension.toml).
See [editors/zed/README.md](editors/zed/README.md) for the publishing notes.

## Example project

`packages/compiler/examples/order-flow/domain`: two boundaries, `sales` and `fulfillment`.
The sales boundary contains pricing and ordering; fulfillment references only
the public closure reachable from `OrderSubmitted` and `Money`/`Currency`.

`packages/compiler/examples/order-flow/generated`: generated files. The generated TypeScript is
compiled with strict mode as part of the test suite.

`packages/compiler/examples/order-flow/src/demo.ts`: hand-written implementation of the generated
`OrderPlacement` and `ShipmentPlanning` interfaces. It narrows
`OperationResult` and handles `OrderStatus` exhaustively with a `never` check.

`packages/compiler/examples/order-flow/src/type-tests.ts`: compile-time negative assertions for
enum members, union payloads and exhaustive narrowing. `type` aliases over the
same scalar intentionally share the same TypeScript type and are assignable.

## Generated TypeScript conventions

| Domain construct | Generated TypeScript |
|---|---|
| `model`, Event | plain `interface` |
| Error | class extending built-in `Error`, with `static code`, instance `data`, and a merged `Namespace.Data` interface |
| `type` | plain `export type Name = Underlying`; no runtime helper, no brand |
| `enum` | string enum |
| `union` | `declare namespace` holds individually named branch interfaces; a same-name type alias is their union. Branch tag is `kind`, payload is `value` |
| `list<T>` | `Array<T>` |
| `map<K, V>` | `Map<K, V>` |
| `optional<T>` in a field | optional property |
| Service operation without declared errors | returns success type |
| Service operation with declared errors | returns `OperationResult<Success, ErrorUnion>` |
| `void` | allowed only as a Service result |

The generator emits one `.ts` file per `.domain` module and a shared
`_runtime.ts` containing `OperationResult`.

Module descriptions are emitted as a file-level JSDoc block, declaration and
field descriptions become JSDoc on their declarations, and operation parameter
descriptions become `@param` tags.

An Error declaration such as `error CustomerNotFound { customerId: CustomerId }`
is generated as:

```ts
export class CustomerNotFound extends Error {
  static readonly code = "sales.ordering.CustomerNotFound";
  data: CustomerNotFound.Data;

  constructor(data: CustomerNotFound.Data, message?: string) {
    super(message ?? CustomerNotFound.code);
    this.name = "CustomerNotFound";
    this.data = data;
  }
}

export namespace CustomerNotFound {
  export interface Data {
    customerId: CustomerId;
  }
}
```

## Custom generators

The CLI can load a user-written TypeScript generator directly; no compile step
is needed when running through tsx:

```powershell
pnpm --dir packages/compiler exec tsx src/cli.ts gen `
  --config examples/order-flow/domain.config.json `
  --out generated-catalog `
  --generator examples/order-flow/generators/catalog.ts
```

A generator module default-exports an object satisfying `DomainGenerator` from
[`packages/compiler/src/codegen-sdk.ts`](packages/compiler/src/codegen-sdk.ts):

```ts
import type { DomainGenerator } from "./src/codegen-sdk.js";

export default {
  name: "my-generator",
  generate(program, context) {
    return [{ path: "summary.md", content: "..." }];
  },
} satisfies DomainGenerator;
```

`program` is the resolved `ProjectAnalysis`; `context` contains the config path
and root directory. Generators return relative `{ path, content }` files and
must not touch the filesystem directly. The CLI validates output paths, removes
the output directory before writing, and rejects duplicate or escaping paths.

## Architecture

```text
.domain files
  -> Langium parser + generated AST
  -> DomainScopeProvider      (path imports exposed to Langium cross-references)
  -> analyzeProject           (types, visibility, closure, validation)
  -> generateTypeScript or a user generator loaded by the CLI
  -> CLI check / fmt / gen
```

Key source files:

- `packages/compiler/src/language/domain.langium`: grammar and builtin terminals.
- `packages/compiler/src/language/description.ts`: indentation-aware `@description` token matcher.
- `packages/compiler/src/language/domain-scope-provider.ts`: Langium scope provider.
- `packages/compiler/src/language/workspace-analysis.ts`: shared workspace analysis snapshot.
- `packages/compiler/src/language/incremental-project-analysis.ts`: module-level incremental analyzer.
- `packages/compiler/src/language/project-analysis.ts`: name resolution, visibility, closure, type rules.
- `packages/compiler/src/generators/typescript.ts`: TypeScript emitter.
- `packages/compiler/src/codegen-sdk.ts`: public types for custom generators.
- `packages/compiler/src/codegen/load-generator.ts`: loads and validates generator modules.
- `packages/compiler/src/project/load-project.ts`: config loader and Langium parsing.
- `packages/compiler/src/project/format-project.ts`: formatting edits and file application helpers.
- `packages/compiler/src/cli.ts`: `check` / `fmt` / `gen`.
- `packages/compiler/src/lsp-server.ts`: stdio LSP server entry point.
- `packages/compiler/src/language/workspace-layout.ts`: workspace-root and project-path mapping.
- `packages/compiler/src/language/domain-hover-provider.ts`: `@description` hover Markdown.
- `packages/compiler/src/language/domain-module.ts`: Langium service wiring, validation bridge.
- `packages/compiler/src/ir/types.ts`: Langium-neutral Domain IR types.
- `packages/compiler/src/ir/from-langium.ts`: Langium AST → Domain IR adapter.
- `tree-sitter-domain/`: generated Tree-sitter parser and external description scanner.
- `editors/zed/`: grammar-only Zed manifest, language config, highlight/bracket/outline queries.
- `docs/EDITOR-DISTRIBUTION.md`: VS Code/Zed 集成与发布调研、所需账号与步骤。
- `docs/IR-SPEC.md`: IR field contract, invariants and TypeScript-frontend roadmap.
- `skills/domain-lang/SKILL.md`: reusable context for other agents working on this repository.

## Test coverage

Run `pnpm test`; the suite covers description lexing, semantic validation,
Boundary visibility, Langium linking (definition, references, completion,
hover), the stdio LSP server and config-based boundary mapping, module-level
incremental invalidation, formatter layout/idempotence/CLI check mode, the
custom TypeScript generator loader, and strict compilation of the generated
example project including negative type assertions.
