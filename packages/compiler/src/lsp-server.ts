#!/usr/bin/env node
import { startLanguageServer } from "langium/lsp";
import { NodeFileSystem } from "langium/node";
import { ProposedFeatures, createConnection } from "vscode-languageserver/node";
import { createDomainServices } from "./language/domain-module.js";

// The language server is intentionally thin: parsing, workspace management,
// diagnostics, definition/reference/completion and formatting all come from
// the Langium services registered by createDomainServices.
const connection = createConnection(ProposedFeatures.all);
const { shared } = createDomainServices({
  connection,
  ...NodeFileSystem,
});

startLanguageServer(shared);
