import type { TypeRef } from "./generated/ast.js";
import { fromLangiumSources } from "../ir/from-langium.js";
import type { LangiumDomainSource } from "../ir/from-langium.js";
import { analyzeProgram } from "../ir/analyze.js";
import type { ProjectAnalysis } from "../ir/analyze.js";
import type { TypeDeclarationIR } from "../ir/types.js";

export type {
  ImportBinding,
  ModuleInfo,
  ProjectAnalysis,
  SpikeDiagnostic,
  SymbolInfo,
  TypeResolution,
} from "../ir/analyze.js";
export {
  BUILTIN_ARITY,
  BUILTIN_SCALARS,
  BUILTIN_TYPES,
  defaultModuleName,
  normalizeProjectPath,
  publicNamesByBoundary,
  resolveImportPath,
} from "../ir/analyze.js";

/** Compatibility name for the analyzed non-Service declaration. */
export type TypeDecl = TypeDeclarationIR;

/** Legacy `.domain` source shape, used by existing tests and CLI loaders. */
export type ProjectSource = LangiumDomainSource & {
  readonly fingerprint?: string;
};

/** The raw type name as written, before or after Langium has linked the reference. */
export function typeRefText(ref: TypeRef): string {
  return ref.builtin ?? ref.target?.$refText ?? "";
}

/**
 * Compatibility facade: build IR from parsed Langium ASTs, then run the
 * Langium-neutral semantic pipeline.
 */
export function analyzeProject(sources: readonly ProjectSource[]): ProjectAnalysis {
  return analyzeProgram(fromLangiumSources(sources));
}
