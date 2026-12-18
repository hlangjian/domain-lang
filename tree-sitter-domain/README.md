# tree-sitter-domain

Tree-sitter grammar for the `.domain` files produced by `domain-lang`.

This grammar is intentionally for **syntax highlighting and structural reading in
editors**. The Langium grammar in `../packages/compiler/src/language/domain.langium` remains the
source of truth for parsing, references and validation. This package does not
implement semantic diagnostics.

## What it recognizes

- Module headers, both forms of import, and `@description` documentation tokens
  (single-line and indentation-delimited block forms).
- `model`, `type`, `enum`, `union`, `error`, (public) `event`, and `service`
  declarations.
- Fields, union payloads, operation parameters, return types, `errors { ... }`
  clauses, built-in generic types, and qualified references.

`@description` is an external token implemented by `src/scanner.c`. It mirrors
`../packages/compiler/src/language/description.ts`: block bodies may contain nested braces, and a
closing brace only terminates the token when its indentation matches the
annotation's indentation.

## Build and check

```powershell
tree-sitter generate
tree-sitter test
tree-sitter parse ../packages/compiler/examples/order-flow/domain/sales/ordering.domain
```

`src/parser.c`, `src/grammar.json`, `src/node-types.json`, and the small
`src/tree_sitter` headers are generated and committed because Zed builds from a
pinned grammar repository revision.

On Windows without Visual Studio Build Tools, `tree-sitter parse` needs a C
compiler. The grammar was validated locally using `ziglang`'s `zig cc`; the
compiler is a development-machine requirement, not a dependency shipped with
this grammar.
