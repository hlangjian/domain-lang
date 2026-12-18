# Domain IR specification

Status: implemented. `packages/core` contains the Langium-neutral IR, analyzer
and generator. `packages/compiler` contains the Langium frontend, LSP and CLI;
`ir/from-langium.ts` is the compatibility boundary for parsed `.domain` files.
`packages/schema` provides the TypeScript code-first builder and `Infer`.

## Goal

Provide one semantic representation shared by two frontends:

```text
.domain source -> Langium AST --\
                                  +-> Domain IR -> analyze -> generators
TypeScript builder ---------------/
```

Langium-specific concepts (`$type`, `$container`, `$cstNode`, `Reference`, range
objects from CST) must not appear in the IR. Source ranges are optional metadata:
the `.domain` frontend supplies them, while a future TypeScript builder may
supply only symbol paths or no location at all.

## Shapes

The TypeScript source of truth is
[`packages/compiler/src/ir/types.ts`](../packages/compiler/src/ir/types.ts).

- `DomainProgramIR { modules }`
- `DomainModuleIR { path, boundary, declaredName?, description?, imports, declarations, range?, headerRange? }`
- `ImportIR`: `kind: "named" | "namespace"`, `from` (quotes stripped), `names`, `alias?`
- `DeclarationIR` with `kind` one of:
  `model`, `error`, `event`, `typeAlias`, `enum`, `union`, `service`
- `FieldIR`, `ParameterIR`, `OperationIR`, `EnumMemberIR`, `UnionVariantIR`
- `TypeExpressionIR { name, args, context, range? }`

Every declaration gets a stable `id` via
`symbolId(modulePath, declarationName)` (`<path>#<name>`). The type-expression
`name` is the raw written name (builtin or qualified user name) before
resolution. Args carry `context: "typeArgument"`.

### Type-expression context

Context is part of the IR because two language rules need it:

- `optional<T>` is legal only with context `field` or `parameter`.
- `void` is legal only with context `operationResult`.

Other contexts: `aliasTarget`, `unionPayload`, `errorReference`.

### Descriptions and ranges

- `description` is decoded text (without the `@description` marker or block
  indentation), not the raw token. `decodeDescription` owns that conversion.
- `range` uses `{ start: { line, character }, end: { line, character } }` with
  LSP-style zero-based positions. It is optional everywhere.
- Import `from` values have their surrounding quote characters removed.

## Semantic rules that the IR analyzer must preserve

These are currently in `src/language/project-analysis.ts` and must remain
identical after it is ported:

- path-based module resolution, named imports and namespaces, binding conflicts;
- default module name from path, explicit module header agreement;
- unresolved types and superseded legacy type names;
- builtin set and arity, including `list`, `map`, `optional`, `void`;
- context restrictions for `optional` and `void`;
- duplicate top-level declarations, fields, enum members, union variants,
  service operations and parameters;
- union must have at least one payload-bearing variant;
- type alias target must be a scalar or Model-like declaration;
- every Service error reference must resolve to an Error declaration;
- public closure starts from `public event`, follows outgoing type edges and
  is per boundary;
- cross-boundary access to a non-public symbol is `DSL4002`;
- a non-public event reachable in public closure is `DSL4003`.

The incremental analyzer must use the same per-module rule functions. It must
not keep a second copy of validation logic.

## Baseline and acceptance

The port preserves these baselines:

- existing `examples/order-flow` generated TypeScript is treated as golden;
- existing descriptions, LSP results and diagnostic codes are regression
  targets;
- `packages/compiler/test/ir-from-langium.test.ts` checks the adapter's
  metadata, imports, declaration shapes, description decoding, reference
  contexts and stable ids.

`analyzeProgram(program)` and `generateTypeScript(analysis)` accept IR objects
and produce the same output as before. The compatibility facade
`language/project-analysis.ts` builds IR from parsed Langium sources and
re-exports the IR analysis types/helpers. Full and incremental analyzers share
the per-module `createModuleState` / `bindModuleImports` /
`analyzeModuleReferences` / `validateModule` functions from `ir/analyze.ts`.
Only the adapter, LSP and CLI frontend import Langium.

## TypeScript frontend contract (implemented in `packages/schema`)

A future `packages/schema` will produce the same IR with builder values:

```ts
const OrderId = typeAlias("OrderId", scalar("uuid"));
const Order = model("Order", { id: OrderId });
type Order = Infer<typeof Order>;
```

The builder resolves object references to IR names/ids. Lazy thunks handle
recursion. Boundary visibility is enforced by the shared IR analyzer, not by
the TypeScript module system. Runtime validation (`parse`/`validate`) and an
optional Zod adapter are a later phase and are not required for the IR adapter.

## Completed in the migration

1. Moved `project-analysis.ts` validation rules to IR-driven functions.
2. Made full and incremental analyzers share those functions.
3. Ported `generators/typescript.ts` to analyzed IR; the checked-in
   `examples/order-flow` generated files are byte-identical.
4. Updated workspace analysis / LSP scope bridging to the IR symbols while
   retaining Langium ASTs for editor ranges and references.

## Optional follow-ups

- Runtime `parse()`/`validate()` helpers and an optional Zod adapter.
- Publishing `domain-lang-core`, `domain-lang-schema` and `domain-lang-cli`
  through the npm trusted-publishing flow.
