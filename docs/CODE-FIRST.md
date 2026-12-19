# TypeScript code-first frontend

`packages/codegen` (package `domain-lang-codegen`) is the Langium-free
code-first CLI/API. It depends only on `domain-lang-schema` and
`domain-lang-core`; the generated IR feeds the same analyzer and generator as
`.domain` files.

```ts
import {
  model, optional, scalar, typeAlias, type Infer,
} from "domain-lang-schema";

const OrderId = typeAlias("OrderId", scalar("uuid"));
const Order = model("Order", {
  id: OrderId,
  note: optional(scalar("string")),
});
type Order = Infer<typeof Order>;
```

The repository example imports `domain-lang-schema`; the workspace package is
currently private.

## Builders

- `scalar("string" | "uuid" | "decimal" | "int" | ...)`
- `typeAlias(name, target)` — transparent TypeScript alias
- `model(name, fields, options?)`
- `error(name, fields, options?)`
- `event(name, fields, { public: true | false })`
- `enumeration(name, members)`
- `union(name, { Variant: variant(payload?) })`
- `list(item)`, `map(key, value)`, `optional(item)`, `lazy(() => schema)`
- `service(name, { operationName: operation({ params, result, errors? }) })`
- `defineModule({ boundary, name, declarations })`
- `defineProgram(modules)` returns `DomainProgramIR`

Every builder returns a runtime descriptor and a TypeScript output type usable
with `Infer<typeof Schema>`. `optional` produces an optional property in
`Infer<Model>`. `union` produces a discriminated union with `kind` and optional
`value`, matching the generated TypeScript.

## CLI

```powershell
pnpm build
node packages/codegen/dist/cli.js gen `
  --schema packages/compiler/examples/order-flow-codefirst.ts `
  --out generated --target typescript
```

The schema module default-exports a `DomainProgramIR` from `defineProgram`.
The same analysis and generator used for `.domain` files runs on it. A builder
reference uses a direct `targetId` in the IR rather than path imports; boundary
and visibility checks are still performed by the shared analyzer.

## Programmatic API

```ts
import {
  analyzeProgram, defineProgram, generateTypeScript,
} from "domain-lang-codegen";

const analysis = analyzeProgram(defineProgram(modules));
const files = generateTypeScript(analysis);
```

Package graph:

```text
domain-lang-core          (IR + analyzer + generator)
  ├─ domain-lang-schema   (builder + Infer)
  │    └─ domain-lang-codegen (CLI + API)
  └─ domain-lang-cli      (Langium frontend + .domain CLI + LSP)
```

`domain-lang-codegen` has no Langium dependency. The existing
`domain-lang-cli --schema` convenience entry remains for compatibility, but
the standalone `domain-lang-codegen` CLI is the dependency-light route.

## Not in scope yet

- Runtime `parse()`/`validate()` (like `zod.parse`)
- Zod adapter
- Compile-time boundary-visibility enforcement in TypeScript; the shared IR
  analyzer reports those diagnostics when the program is built.

See [IR-SPEC.md](IR-SPEC.md) for the IR contract and the original staged plan.
