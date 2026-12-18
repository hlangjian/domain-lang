/**
 * Programmatic compiler API for domain-lang.
 *
 * @example
 * ```ts
 * import type { DomainProgramIR } from "domain-lang-cli";
 * import { analyzeProgram, generateTypeScript } from "domain-lang-cli";
 *
 * const analysis = analyzeProgram(program);
 * const files = generateTypeScript(analysis);
 * ```
 */
export {
  analyzeProgram,
  publicNamesByBoundary,
  type ProjectAnalysis,
  type SpikeDiagnostic,
} from "./ir/analyze.js";
export type {
  DeclarationIR,
  DomainModuleIR,
  DomainProgramIR,
  TypeDeclarationIR,
  TypeExpressionIR,
} from "./ir/types.js";
export {
  generateTypeScript,
  type GeneratedFile,
} from "./generators/typescript.js";
export {
  fromLangiumFile,
  fromLangiumSources,
  type LangiumDomainSource,
} from "./ir/from-langium.js";
