# Zed grammar extension

This is a grammar-only Zed extension for `.domain` files. It needs no Rust/WASM
code and does not start the domain-lang LSP.

It provides:

- language registration for `.domain`;
- syntax highlighting from `languages/domain/highlights.scm`;
- bracket matching and a file outline;
- comment-like presentation of `@description` documentation.

## Install locally

The current `extension.toml` pins the local Tree-sitter grammar repository:

```text
../tree-sitter-domain  (a git repository at the rev pinned above)
```

1. Open Zed's command palette.
2. Run `zed: install dev extension`.
3. Select this `editors/zed` directory.
4. Open a `.domain` file.

Zed builds the grammar itself. On this Windows machine Rust is not needed for
this grammar-only extension; Zed may still download its grammar build tooling.
If you see a grammar build error, check `zed: open log`.

The `repository` value in `extension.toml` is a placeholder for publishing.
For a personal dev extension it is not the grammar location; the `[grammars.domain]`
entry is. Before submitting to Zed's extension registry, publish the grammar
repository to GitHub and replace the `file:///...` URL with its HTTPS URL. The
pinned `rev` can stay the same if the same commit is pushed.

## Updating the grammar

After changing anything in `tree-sitter-domain`:

```powershell
cd ../../tree-sitter-domain
git add . && git commit -m "Update grammar"
git rev-parse HEAD
```

Then update `rev` in `extension.toml` to the new commit and run
`zed: install dev extension` again.

## Publishing later

Public registry publishing requires a public GitHub extension repository,
an allowed license, English text, and a PR adding the repository as a submodule
to `zed-industries/extensions` with an entry in `extensions.toml`. This is a
grammar-only extension, so do not add a `language_servers` entry or Rust code.
See Zed's [Publishing Guide](https://zed.dev/docs/extensions/publishing/publishing-guide)
and [Prerequisites](https://zed.dev/docs/extensions/publishing/prerequisites).
