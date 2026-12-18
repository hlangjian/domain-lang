import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { DomainGenerator, GeneratedFile } from "../codegen-sdk.js";

export async function loadGenerator(specifier: string): Promise<DomainGenerator> {
  let loaded: unknown;
  try {
    loaded = await import(pathToFileURL(resolve(specifier)).href);
  } catch (error) {
    throw new Error(
      `Failed to load generator '${specifier}': ${error instanceof Error ? error.message : String(error)}`
    );
  }
  const module = loaded as { default?: unknown; generator?: unknown };
  const candidate = (module.default ?? module.generator) as Partial<DomainGenerator> | undefined;
  if (
    !candidate ||
    typeof candidate.name !== "string" ||
    candidate.name.length === 0 ||
    typeof candidate.generate !== "function"
  ) {
    throw new Error(
      `Generator module '${specifier}' must export an object with a non-empty name and a generate(program, context) function`
    );
  }
  return candidate as DomainGenerator;
}

export function validateGeneratorFiles(files: unknown): GeneratedFile[] {
  if (!Array.isArray(files)) {
    throw new Error("Generator.generate() must return an array of { path, content } objects");
  }
  const seen = new Set<string>();
  return files.map((entry, index) => {
    if (
      !entry ||
      typeof entry !== "object" ||
      typeof (entry as GeneratedFile).path !== "string" ||
      typeof (entry as GeneratedFile).content !== "string"
    ) {
      throw new Error(`Generator file at index ${index} must have string path and content`);
    }
    const file = entry as GeneratedFile;
    const path = file.path.replaceAll("\\", "/");
    if (
      path.length === 0 ||
      path.startsWith("/") ||
      /^[A-Za-z]:/.test(path) ||
      path.split("/").includes("..")
    ) {
      throw new Error(`Generator returned unsafe output path: ${JSON.stringify(file.path)}`);
    }
    if (seen.has(path)) {
      throw new Error(`Generator returned duplicate output path: ${JSON.stringify(file.path)}`);
    }
    seen.add(path);
    return { path, content: file.content };
  });
}
