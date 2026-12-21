# Vite source ranges (experimental)

`domain-lang/vite` is an experimental Vite plugin that restores real source
locations for diagnostics when schema modules are loaded through Vite.

```ts
import { defineConfig } from "vite";
import { domainLangSourceRanges } from "domain-lang/vite";

export default defineConfig({
  plugins: [domainLangSourceRanges()],
});
```

It applies in Vite's `transform` phase before TypeScript is transpiled. It
works with Vite dev/SSR module loading (including `server.ssrLoadModule`),
Vite builds, and Vitest when the same plugin configuration is used.

## What it does

The plugin parses TS/JS modules with the TypeScript compiler API and finds
direct named imports or namespace imports from `domain-lang`:

```ts
import { model, scalar } from "domain-lang";
const Order = model("Order", { id: scalar("uuid") });
```

Builder calls are wrapped with a runtime helper:

```ts
withSourceRange(model("Order", { id: withSourceRange(scalar("uuid"), range) }), range)
```

The helper stores a non-enumerable `SourceRange` under `Symbol.for` on the
builder object. Builder-to-IR conversion reads that hidden range and copies it
to existing IR range fields. The analyzer can therefore report:

```
test/fixtures/vite-source-range-schema.ts:4:10: DSL3001: unresolved type ...
```

instead of only the logical module path.

Supported builders: `scalar`, `alias`, `optional`, `list`, `map`, `lazy`,
`model`, `error`, `event`, `enumeration`, `variant`, `union`, `operation`,
`service`, `endpoint`, `apiKeySecurity`, `openIdConnectSecurity`,
`securityFilter`, `api`, `defineBoundary`, `defineModule`, `defineProgram`.

The plugin also supports direct import aliases and namespace imports:

```ts
import { model as m } from "domain-lang";
import * as domain from "domain-lang";

m("Order", {});
domain.model("Order", {});
```

## Location data

`SourceRange.file` is an optional field. The Vite plugin fills it with a
POSIX-style path relative to `config.root`; `start`/`end` are zero-based line
and UTF-16 character positions in the original module. The CLI's diagnostic
formatter uses `range.file` when present, otherwise the logical module path.

## Deliberate limits of this experiment

- Only calls reachable through a direct named import or namespace import from
  `domain-lang` are instrumented. Calls through a local wrapper function,
  re-exporting module, dynamic property, or computed access lose location.
- A range points to a builder call expression, not an individual object-property
  key or token. Diagnostics that use that call's IR range get this location;
  constructs without a builder call (for example a bare type identifier in a
  field map) still fall back to the module-level diagnostic.
- Query-suffixed ids, declaration files, and `node_modules` modules are skipped.
- The plugin does not synthesize a source map for its text insertions and
  returns `map: null`. The later Vite TypeScript transform still produces JS;
  compiler diagnostics use the embedded original ranges. Debugger stack mapping
  is not improved by this experiment.
- Only Vite-loaded modules are covered. The normal CLI loader, `tsx`, plain
  Node type stripping, and other loaders do not run this plugin.
- Injected ranges are metadata only. Builder objects, serialization, and
  semantics are unchanged; without a plugin there is simply no file/line range.

## Verification

The test suite includes a Vite SSR integration test:

```powershell
pnpm --filter domain-lang exec vitest run test/vite-source-ranges.test.ts
```

It loads a deliberately invalid schema through a real Vite server with the
plugin and asserts that the analyzer diagnostic points to the original
`scalar(...)` call in the fixture.

`withSourceRange` / `getSourceRange` are low-level helpers exported from the
package root for tool authors; normal schema code should use the plugin.
