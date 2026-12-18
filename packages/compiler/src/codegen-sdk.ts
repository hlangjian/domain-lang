import type { ProjectAnalysis } from "./language/project-analysis.js";

/** A file returned by a generator. Paths are relative to the output directory. */
export interface GeneratedFile {
  readonly path: string;
  readonly content: string;
}

export interface GeneratorContext {
  /** Absolute path of the domain.config.json used for this generation run. */
  readonly configPath: string;
  readonly rootDir: string;
}

/**
 * Contract for user-written TypeScript generators.
 *
 * A generator module should export an object implementing this interface as
 * its default export. The CLI loads .ts modules through tsx, so no build step
 * is required.
 */
export interface DomainGenerator {
  readonly name: string;
  generate(
    program: ProjectAnalysis,
    context: GeneratorContext
  ): GeneratedFile[] | Promise<GeneratedFile[]>;
}
