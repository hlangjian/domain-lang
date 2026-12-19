# domain-lang-core

Domain IR, analyzer, incremental analysis, TypeScript generator and OpenAPI 3.2
generator for [domain-lang](https://github.com/hlangjian/domain-lang).

The package is the shared engine behind `domain-lang-schema` and
`domain-lang-codegen`; it has no parser/editor framework dependency.

## API

```ts
import {
  analyzeProgram,
  generateOpenApi32,
  generateTypeScript,
  IncrementalProjectAnalyzer,
  type DomainProgramIR,
} from "domain-lang-core";

const analysis = analyzeProgram(program);
const diagnostics = analysis.diagnostics;
const tsFiles = generateTypeScript(analysis);
const [openapi] = generateOpenApi32(analysis, { apiVersion: "0.1.0" });
```

Main exports:

- `DomainProgramIR`, `DomainModuleIR`, endpoint/API IR types
- `analyzeProgram(program)` — full semantic analysis
- `IncrementalProjectAnalyzer` — module-level incremental analysis
- `generateTypeScript(analysis)` — TypeScript emitter
- `generateOpenApi32(analysis, options?)` — OpenAPI 3.2 JSON documents
- `loadSchemaProgram(path)` / `loadGenerator(path)` — CLI helpers

References produced by the TS builder carry direct `targetId`s. Incremental
analysis tracks those edges for domain types and API endpoint references.

## License

MIT
