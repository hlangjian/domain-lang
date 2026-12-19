# domain-lang-codegen

TypeScript code-first CLI and API for
[domain-lang](https://github.com/hlangjian/domain-lang).

It is the single installable package: builders, analyzer, TypeScript
generator, OpenAPI 3.2 generator and CLI are all included. There are no
separate core/schema packages and no runtime dependencies.

## CLI

```powershell
domain-lang-codegen check --schema model.ts
domain-lang-codegen gen --schema model.ts --out generated --target typescript
domain-lang-codegen openapi --schema model.ts --out generated-openapi --api-version 0.1.0
```

The schema module default-exports a `DomainProgramIR` from `defineProgram`.
Use `--json` for machine-readable output and `--generator` for a custom
TypeScript generator. `openapi` writes one `<apiName>.openapi.json` per `api`
declaration.

## API

The package exports the builder, analyzer, TypeScript generator and OpenAPI
generator from the same root entry point:

```ts
import {
  analyzeProgram,
  defineModule,
  defineProgram,
  generateOpenApi32,
  generateTypeScript,
  model,
  scalar,
  type Infer,
} from "domain-lang-codegen";
```

## License

MIT
