# TypeScript code-first frontend

`packages/schema` is the code-first alternative to `.domain` files. It produces
the same `DomainProgramIR` as the Langium adapter, so validation, boundary
visibility and TypeScript generation are shared.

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

(In this repository's example, import from `../../schema/src/index.js`; the
workspace package is `domain-lang-schema` and is currently private.)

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
pnpm --dir packages/compiler exec tsx src/cli.ts gen `
  --schema examples/order-flow-codefirst.ts `
  --out generated `
  --target typescript
```

The schema module default-exports a `DomainProgramIR` from `defineProgram`.
The same analysis and generator used for `.domain` files runs on it. A builder
reference uses a direct `targetId` in the IR rather than path imports; boundary
and visibility checks are still performed by the shared analyzer.

## Programmatic API

```ts
import { analyzeProgram, generateTypeScript } from "domain-lang-cli";
import { defineProgram } from "domain-lang-schema";

const analysis = analyzeProgram(defineProgram(modules));
const files = generateTypeScript(analysis);
```

`domain-lang-core` exposes the Langium-neutral IR, analyzer and generator.
`domain-lang-cli` depends on it and adds the Langium frontend, CLI, LSP and
compatibility exports. `domain-lang-schema` depends only on `domain-lang-core`.

## Not in scope yet

- Runtime `parse()`/`validate()` (like `zod.parse`)
- Zod adapter
- Compile-time boundary-visibility enforcement in TypeScript; the shared IR
  analyzer reports those diagnostics when the program is built.

See [IR-SPEC.md](IR-SPEC.md) for the IR contract and the original staged plan.
