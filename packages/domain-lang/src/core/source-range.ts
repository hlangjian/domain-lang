import type { SourceRange } from "./ir/types.js";

const SOURCE_RANGE_KEY = Symbol.for("domain-lang.sourceRange");

/**
 * Attach a transpiler-provided source location to a builder object.
 *
 * This is a low-level hook used by the experimental Vite plugin. The property
 * is non-enumerable and keyed by a global symbol so builder spreads and
 * metadata serialization are unaffected.
 */
export function withSourceRange<T>(value: T, range: SourceRange): T {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) {
    return value;
  }
  try {
    Object.defineProperty(value, SOURCE_RANGE_KEY, {
      value: range,
      enumerable: false,
      configurable: true,
      writable: true,
    });
  } catch {
    // Frozen or exotic user objects simply keep their existing location.
  }
  return value;
}

/** Read the builder source range attached by instrumentation, if any. */
export function getSourceRange(value: unknown): SourceRange | undefined {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) {
    return undefined;
  }
  return Reflect.get(value, SOURCE_RANGE_KEY) as SourceRange | undefined;
}
