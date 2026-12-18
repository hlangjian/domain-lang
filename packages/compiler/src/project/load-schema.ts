import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  analyzeProgram,
  type ProjectAnalysis,
} from "../ir/analyze.js";
import type { DomainProgramIR } from "../ir/types.js";

export interface LoadedSchemaProgram {
  readonly program: DomainProgramIR;
  readonly analysis: ProjectAnalysis;
  readonly rootDir: string;
  readonly realPath: string;
}

/**
 * Load a code-first schema module. The module should default-export (or named
 * export `program` / `domainProgram`) the IR returned by defineProgram().
 */
export async function loadSchemaProgram(specifier: string): Promise<LoadedSchemaProgram> {
  const realPath = resolve(specifier);
  let loaded: Record<string, unknown>;
  try {
    loaded = await import(pathToFileURL(realPath).href) as Record<string, unknown>;
  } catch (error) {
    throw new Error(
      `Failed to load schema '${specifier}': ${error instanceof Error ? error.message : String(error)}`
    );
  }
  const candidate = loaded.default ?? loaded.program ?? loaded.domainProgram;
  if (
    !candidate ||
    typeof candidate !== "object" ||
    !Array.isArray((candidate as DomainProgramIR).modules)
  ) {
    throw new Error(
      `Schema module '${specifier}' must export a DomainProgramIR from defineProgram()`
    );
  }
  const program = candidate as DomainProgramIR;
  return {
    program,
    analysis: analyzeProgram(program),
    rootDir: dirname(realPath),
    realPath,
  };
}
