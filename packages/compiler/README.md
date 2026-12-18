# domain-lang-cli

Compiler, analyzer, formatter, LSP and TypeScript generator for `.domain`
models. This package is the compiler from the
[domain-lang monorepo](https://github.com/hlangjian/domain-lang).

## Requirements

- Node.js 22.18 or later

## CLI

After installing the package globally:

```powershell
npm install -g domain-lang-cli
domain-lang check --config domain.config.json
domain-lang fmt --config domain.config.json --check
domain-lang gen --config domain.config.json --out generated --target typescript
```

Without installing globally:

```powershell
npx -y -p domain-lang-cli domain-lang check --config domain.config.json
```

The CLI also exposes `domain-lang-lsp --stdio` for the stdio language server.

## Generated TypeScript

The generator emits one TypeScript file per `.domain` module plus `_runtime.ts`.
See the [monorepo README](https://github.com/hlangjian/domain-lang#readme)
for the language, examples, custom generator SDK and editor setup.
