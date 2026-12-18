# Zed grammar extension

This is the grammar-only Zed extension for `.domain` files inside the
[domain-lang monorepo](https://github.com/hlangjian/domain-lang). It needs no
Rust/WASM code and does not start the domain-lang LSP.

It provides:

- language registration for `.domain`;
- syntax highlighting from `languages/domain/highlights.scm`;
- bracket matching and a file outline;
- comment-like presentation of `@description` documentation.

## Install locally

1. Open Zed's command palette.
2. Run `zed: install dev extension`.
3. Select this `editors/zed` directory.
4. Open a `.domain` file.

Zed builds the grammar itself. This grammar-only extension has no Rust code.
If you see a grammar build error, check `zed: open log`.

`extension.toml` pins `[grammars.domain]` to this same public monorepo,
with `path = "tree-sitter-domain"` and the revision of the last grammar change.
The extension is also installable from the Zed registry after the registry PR
is merged.

## Updating the grammar

After changing anything in `tree-sitter-domain`, commit the whole monorepo:

```powershell
git add tree-sitter-domain editors/zed
git commit -m "Update grammar"
git rev-parse HEAD
```

Then update `rev` in `extension.toml` to the new commit and run
`zed: install dev extension` again.

## Publishing

The public extension is `https://github.com/hlangjian/domain-lang`. To submit
it, add that repository as a submodule under `extensions/domain-lang` in
`zed-industries/extensions` and add an `extensions.toml` entry with
`path = "editors/zed"` and the same version. The MIT license is in this
directory as Zed requires. This is a grammar-only extension, so do not add a
`language_servers` entry or Rust code.
See Zed's [Publishing Guide](https://zed.dev/docs/extensions/publishing/publishing-guide)
and [Prerequisites](https://zed.dev/docs/extensions/publishing/prerequisites).
