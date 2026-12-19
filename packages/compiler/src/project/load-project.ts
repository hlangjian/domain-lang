import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { EmptyFileSystem } from "langium";
import { parseHelper } from "langium/test";
import { createDomainServices } from "../language/domain-module.js";
import type { DomainFile } from "../language/generated/ast.js";
import {
  analyzeProject,
  type ProjectAnalysis,
  type ProjectSource,
  type SpikeDiagnostic,
} from "../language/project-analysis.js";

export interface DomainProjectConfig {
  readonly boundaries: Record<string, string>;
}

export interface LoadedProjectFile {
  readonly realPath: string;
  readonly projectPath: string;
  readonly boundary: string;
  readonly text: string;
}

export interface LoadedProject {
  readonly configPath: string;
  readonly rootDir: string;
  readonly files: LoadedProjectFile[];
  readonly analysis: ProjectAnalysis;
  readonly diagnostics: SpikeDiagnostic[];
}

function walkDomainFiles(directory: string): string[] {
  const result: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      result.push(...walkDomainFiles(fullPath));
    } else if (
      entry.isFile() &&
      (entry.name.endsWith(".domain") || entry.name.endsWith(".api"))
    ) {
      result.push(fullPath);
    }
  }
  return result.sort();
}

export function loadProjectConfig(configPath: string): {
  absolutePath: string;
  rootDir: string;
  config: DomainProjectConfig;
} {
  const absolutePath = resolve(configPath);
  const parsed = JSON.parse(readFileSync(absolutePath, "utf8")) as DomainProjectConfig;
  if (!parsed || typeof parsed !== "object" || !parsed.boundaries) {
    throw new Error(`Invalid domain project config: ${absolutePath}`);
  }
  return { absolutePath, rootDir: dirname(absolutePath), config: parsed };
}

function parserDiagnostics(document: any, file: string): SpikeDiagnostic[] {
  const result: SpikeDiagnostic[] = [];
  for (const error of document.parseResult.lexerErrors as any[]) {
    result.push({
      code: "DSL1001",
      severity: "error",
      message: error.message,
      file,
      range: {
        start: { line: Math.max(0, (error.line ?? 1) - 1), character: Math.max(0, (error.column ?? 1) - 1) },
        end: {
          line: Math.max(0, (error.line ?? 1) - 1),
          character: Math.max(0, (error.column ?? 1) - 1) + (error.length ?? 0),
        },
      },
    });
  }
  for (const error of document.parseResult.parserErrors as any[]) {
    const token = error.token;
    result.push({
      code: "DSL1002",
      severity: "error",
      message: error.message,
      file,
      range: token
        ? {
            start: {
              line: Math.max(0, (token.startLine ?? 1) - 1),
              character: Math.max(0, (token.startColumn ?? 1) - 1),
            },
            end: {
              line: Math.max(0, (token.endLine ?? token.startLine ?? 1) - 1),
              character: Math.max(0, (token.endColumn ?? token.startColumn ?? 1)),
            },
          }
        : undefined,
    });
  }
  return result;
}

/**
 * Load every .domain or .api file from explicitly configured boundary directories,
 * parse it through Langium, and return both parser diagnostics and semantic
 * analysis. The synthetic project path is `<boundary>/<path inside boundary>`;
 * it is the canonical module path used for imports and visibility.
 */
export async function loadProject(configPath: string): Promise<LoadedProject> {
  const { absolutePath, rootDir, config } = loadProjectConfig(configPath);
  const files: LoadedProjectFile[] = [];

  for (const [boundary, directory] of Object.entries(config.boundaries)) {
    const absoluteDirectory = resolve(rootDir, directory);
    if (!statSync(absoluteDirectory).isDirectory()) {
      throw new Error(`Boundary directory does not exist: ${absoluteDirectory}`);
    }
    for (const realPath of walkDomainFiles(absoluteDirectory)) {
      const relativeInsideBoundary = relative(absoluteDirectory, realPath).split(sep).join("/");
      files.push({
        realPath,
        projectPath: `${boundary}/${relativeInsideBoundary}`,
        boundary,
        text: readFileSync(realPath, "utf8"),
      });
    }
  }

  const services = createDomainServices(EmptyFileSystem).domain;
  const parse = parseHelper<DomainFile>(services);
  const parseDiagnostics: SpikeDiagnostic[] = [];
  const sources: ProjectSource[] = [];
  for (const file of files) {
    const document = await parse(file.text, {
      documentUri: `file:///workspace/${file.projectPath}`,
    });
    parseDiagnostics.push(...parserDiagnostics(document, file.projectPath));
    if (
      document.parseResult.lexerErrors.length === 0 &&
      document.parseResult.parserErrors.length === 0
    ) {
      sources.push({
        path: file.projectPath,
        boundary: file.boundary,
        ast: document.parseResult.value,
      });
    }
  }

  const analysis = analyzeProject(sources);
  const diagnostics = [...parseDiagnostics, ...analysis.diagnostics].sort((a, b) => {
    return (
      a.file.localeCompare(b.file) ||
      (a.range?.start.line ?? 0) - (b.range?.start.line ?? 0) ||
      (a.range?.start.character ?? 0) - (b.range?.start.character ?? 0) ||
      a.code.localeCompare(b.code)
    );
  });

  return {
    configPath: absolutePath,
    rootDir,
    files: files.sort((a, b) => a.projectPath.localeCompare(b.projectPath)),
    analysis,
    diagnostics,
  };
}
