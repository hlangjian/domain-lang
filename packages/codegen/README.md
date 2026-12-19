# domain-lang-codegen

Langium-free TypeScript code-first CLI and API for
[domain-lang](https://github.com/hlangjian/domain-lang).

It depends only on `domain-lang-core` and `domain-lang-schema`.

## CLI

```powershell
domain-lang-codegen check --schema model.ts
domain-lang-codegen gen --schema model.ts --out generated --target typescript
```

The schema module default-exports a `DomainProgramIR` from `defineProgram`.
Use `--json` for machine-readable output and `--generator` for a custom
generator. `check` and `gen` do not require `domain.config.json` or a `.domain`
parser.

## API

The package re-exports the builder, analyzer and generator:

```ts
import {
  defineProgram, defineModule, model, scalar,
  analyzeProgram, generateTypeScript, type Infer,
} from "domain-lang-codegen";
```

## License

MIT
