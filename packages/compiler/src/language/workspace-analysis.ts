import { createHash } from "node:crypto";
import type { AstNode, LangiumDocument, LangiumSharedCoreServices } from "langium";
import type { DomainFile } from "./generated/ast.js";
import type { ProjectAnalysis } from "./project-analysis.js";
import { IncrementalProjectAnalyzer } from "./incremental-project-analysis.js";
import type { IncrementalModuleSource } from "./incremental-project-analysis.js";
import { fromLangiumFile } from "../ir/from-langium.js";
import { symbolId } from "../ir/types.js";
import { projectPathForUri } from "./workspace-layout.js";

export interface WorkspaceAnalysisSnapshot {
  readonly analysis: ProjectAnalysis;
  readonly documentsByProjectPath: Map<string, LangiumDocument>;
  readonly langiumDeclarationsById: Map<string, AstNode>;
}

const cache = new WeakMap<
  LangiumSharedCoreServices,
  {
    key: string;
    analyzer: IncrementalProjectAnalyzer;
    snapshot: WorkspaceAnalysisSnapshot;
  }
>();

/**
 * Workspace-level analysis cache shared by validation and scoping.
 *
 * Langium triggers validation for each document and asks for scopes many
 * times. A fast aggregate key returns the previous snapshot when no text
 * changed; otherwise the incremental analyzer invalidates only changed modules
 * and their import dependents.
 */
export function getWorkspaceAnalysis(
  shared: LangiumSharedCoreServices
): WorkspaceAnalysisSnapshot | undefined {
  const documents = shared.workspace.LangiumDocuments.all
    .filter(document => projectPathForUri(shared, document.uri.toString()) !== undefined)
    .toArray()
    .sort((a, b) => a.uri.toString().localeCompare(b.uri.toString()));
  if (documents.length === 0) {
    return undefined;
  }

  const hash = createHash("sha1");
  const sources: IncrementalModuleSource[] = [];
  const documentsByProjectPath = new Map<string, LangiumDocument>();
  const langiumDeclarationsById = new Map<string, AstNode>();
  for (const document of documents) {
    const projectPath = projectPathForUri(shared, document.uri.toString());
    if (!projectPath) {
      continue;
    }
    const text = document.textDocument.getText();
    const fingerprint = createHash("sha1").update(text).digest("hex");
    hash.update(document.uri.toString());
    hash.update("\0");
    hash.update(fingerprint);
    hash.update("\0");
    if (document.parseResult?.value) {
      const ast = document.parseResult.value as DomainFile;
      const boundary = projectPath.split("/")[0];
      sources.push({
        module: fromLangiumFile({ path: projectPath, boundary, ast }),
        fingerprint,
      });
      documentsByProjectPath.set(projectPath, document);
      for (const declaration of ast.declarations) {
        langiumDeclarationsById.set(symbolId(projectPath, declaration.name), declaration);
      }
    }
  }
  const key = hash.digest("hex");
  const cached = cache.get(shared);
  if (cached?.key === key) {
    return cached.snapshot;
  }

  const analyzer = cached?.analyzer ?? new IncrementalProjectAnalyzer();
  const analysis = analyzer.analyze(sources);
  const snapshot: WorkspaceAnalysisSnapshot = {
    analysis,
    documentsByProjectPath,
    langiumDeclarationsById,
  };
  cache.set(shared, { key, analyzer, snapshot });
  return snapshot;
}
