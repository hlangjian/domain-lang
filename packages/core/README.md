# domain-lang-core

Langium-neutral IR, analyzer and TypeScript generator for
[domain-lang](https://github.com/hlangjian/domain-lang).

This package has no Langium dependency. It is used by both the `.domain`
frontend (`domain-lang-cli`) and the TypeScript code-first frontend
(`domain-lang-schema` and `domain-lang-codegen`).

## API

```ts
import { analyzeProgram, generateTypeScript, type DomainProgramIR } from "domain-lang-core";

const analysis = analyzeProgram(program);
const diagnostics = analysis.diagnostics;
const files = generateTypeScript(analysis);
```

The main exports are:

- `DomainProgramIR`, the declaration/type IR
- `analyzeProgram(program)` for full project analysis
- `generateTypeScript(analysis)` for code generation
- `loadSchemaProgram(path)` and `loadGenerator(path)` for the CLI packages
- incremental analysis state primitives used by the LSP frontend

The IR accepts both import-based references from `.domain` files and direct
`targetId` references from the TypeScript builder. Incremental invalidation
tracks both forms.

## License

MIT
