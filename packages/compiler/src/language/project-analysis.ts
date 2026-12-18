import { posix } from "node:path";
import type { AstNode, CstNode } from "langium";
import type {
  DomainFile,
  EnumDecl,
  ErrorDecl,
  EventDecl,
  Import,
  ImportSpecifier,
  ModelDecl,
  ServiceDecl,
  TypeAliasDecl,
  TypeRef,
  UnionDecl,
} from "./generated/ast.js";

export type TypeDecl =
  | ModelDecl
  | TypeAliasDecl
  | EnumDecl
  | UnionDecl
  | ErrorDecl
  | EventDecl;

export interface ProjectSource {
  readonly path: string;
  readonly boundary: string;
  readonly ast: DomainFile;
  /** Optional change-detection token, e.g. a hash of the source text. */
  readonly fingerprint?: string;
}

export interface SpikeDiagnostic {
  readonly code: string;
  readonly severity: "error";
  readonly message: string;
  readonly file: string;
  readonly range?: CstNode["range"];
}

export interface SymbolInfo {
  readonly name: string;
  readonly declaration: TypeDecl;
  readonly module: ModuleInfo;
  readonly outgoing: Set<SymbolInfo>;
}

export type ImportBinding =
  | {
      readonly kind: "symbol";
      readonly localName: string;
      readonly target: SymbolInfo;
      readonly node: ImportSpecifier;
    }
  | {
      readonly kind: "namespace";
      readonly localName: string;
      readonly target: ModuleInfo;
      readonly node: Import;
    };

export interface ModuleInfo {
  readonly path: string;
  readonly boundary: string;
  /** Effective module name: the optional `module` header or the path-derived default. */
  readonly name: string;
  readonly ast: DomainFile;
  readonly symbols: Map<string, SymbolInfo>;
  readonly bindings: Map<string, ImportBinding>;
}

export type TypeResolution =
  | { readonly kind: "builtin"; readonly name: string }
  | { readonly kind: "symbol"; readonly symbol: SymbolInfo };

export interface ProjectAnalysis {
  readonly modules: Map<string, ModuleInfo>;
  readonly symbols: SymbolInfo[];
  readonly publicByBoundary: Map<string, Set<SymbolInfo>>;
  readonly resolvedTypes: Map<TypeRef, TypeResolution>;
  readonly diagnostics: SpikeDiagnostic[];
}

/** The raw type name as written, before or after Langium has linked the reference. */
export function typeRefText(ref: TypeRef): string {
  return ref.builtin ?? ref.target?.$refText ?? "";
}

export const BUILTIN_TYPES = new Set([
  "bool",
  "string",
  "bytes",
  "int",
  "long",
  "decimal",
  "uuid",
  "date",
  "time",
  "datetime",
  "instant",
  "duration",
  "void",
  "list",
  "map",
  "optional",
]);

export const BUILTIN_SCALARS = new Set([
  "bool",
  "string",
  "bytes",
  "int",
  "long",
  "decimal",
  "uuid",
  "date",
  "time",
  "datetime",
  "instant",
  "duration",
]);

export const BUILTIN_ARITY: Readonly<Record<string, number>> = {
  bool: 0,
  string: 0,
  bytes: 0,
  int: 0,
  long: 0,
  decimal: 0,
  uuid: 0,
  date: 0,
  time: 0,
  datetime: 0,
  instant: 0,
  duration: 0,
  void: 0,
  list: 1,
  optional: 1,
  map: 2,
};

export function isTypeDecl(declaration: DomainFile["declarations"][number]): declaration is TypeDecl {
  return declaration.$type !== "ServiceDecl";
}

function stripQuotes(value: string): string {
  if (
    value.length >= 2 &&
    ((value.startsWith("'") && value.endsWith("'")) ||
      (value.startsWith('"') && value.endsWith('"')))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

export function normalizeProjectPath(input: string): string {
  return posix.normalize(input.replaceAll("\\", "/")).replace(/^\.\//, "");
}

export function defaultModuleName(filePath: string, boundary: string): string | undefined {
  const withoutExtension = normalizeProjectPath(filePath).replace(/\.domain$/, "");
  const prefix = `${boundary}/`;
  if (!withoutExtension.startsWith(prefix)) {
    return undefined;
  }
  const relative = withoutExtension.slice(prefix.length);
  return relative.length > 0 ? relative.split("/").join(".") : undefined;
}

export function resolveImportPath(importer: string, specifier: string): string {
  const clean = stripQuotes(specifier);
  let result = posix.normalize(posix.join(posix.dirname(importer), clean));
  if (!result.endsWith(".domain")) {
    result += ".domain";
  }
  return result;
}

export function rangeOf(node: AstNode | undefined): CstNode["range"] | undefined {
  return node?.$cstNode?.range;
}

export function declarationTargets(declaration: TypeDecl): TypeRef[] {
  switch (declaration.$type) {
    case "ModelDecl":
    case "ErrorDecl":
    case "EventDecl":
      return declaration.fields.map(field => field.type).filter((type): type is TypeRef => Boolean(type));
    case "TypeAliasDecl":
      return [declaration.target];
    case "UnionDecl":
      return declaration.variants
        .flatMap(variant => (variant.payload ? [variant.payload] : []))
        .filter((type): type is TypeRef => Boolean(type));
    case "EnumDecl":
      return [];
  }
}

export function operationReferences(service: ServiceDecl): TypeRef[] {
  return service.operations.flatMap(operation => [
    ...operation.params.map(parameter => parameter.type),
    operation.result,
    ...operation.errors,
  ]);
}

/**
 * A deliberately small, self-owned semantic pass over Langium ASTs.
 *
 * It is not the final type checker. It verifies the pieces that were identified
 * as the risky Langium integration points:
 *   - relative-path module imports;
 *   - named and namespace import bindings;
 *   - resolution of qualified type names;
 *   - the public closure seeded by `public event`;
 *   - rejection of cross-boundary references to non-public declarations.
 */
export function analyzeProject(sources: readonly ProjectSource[]): ProjectAnalysis {
  const diagnostics: SpikeDiagnostic[] = [];
  const modules = new Map<string, ModuleInfo>();
  const resolvedTypes = new Map<TypeRef, TypeResolution>();

  for (const source of sources) {
    const filePath = normalizeProjectPath(source.path);
    if (modules.has(filePath)) {
      throw new Error(`Duplicate project path: ${filePath}`);
    }
    const expectedName = defaultModuleName(filePath, source.boundary);
    const name = source.ast.module?.name ?? expectedName ?? "unknown";
    if (!expectedName) {
      diagnostics.push({
        code: "DSL2005",
        severity: "error",
        message: `file '${filePath}' must live below the directory of boundary '${source.boundary}' to derive its module name`,
        file: filePath,
      });
    } else if (source.ast.module && source.ast.module.name !== expectedName) {
      diagnostics.push({
        code: "DSL2006",
        severity: "error",
        message: `declared module '${source.ast.module.name}' does not match path-derived module name '${expectedName}'`,
        file: filePath,
        range: rangeOf(source.ast.module),
      });
    }
    modules.set(filePath, {
      path: filePath,
      boundary: source.boundary,
      name,
      ast: source.ast,
      symbols: new Map(),
      bindings: new Map(),
    });
  }

  // Pass 1: collect top-level declarations.
  for (const module of modules.values()) {
    const declaredNames = new Set<string>();
    for (const declaration of module.ast.declarations) {
      if (declaredNames.has(declaration.name)) {
        diagnostics.push({
          code: "DSL2002",
          severity: "error",
          message: `duplicate declaration '${declaration.name}' in module '${module.path}'`,
          file: module.path,
          range: rangeOf(declaration),
        });
        continue;
      }
      declaredNames.add(declaration.name);
      if (!isTypeDecl(declaration)) {
        continue;
      }
      module.symbols.set(declaration.name, {
        name: declaration.name,
        declaration,
        module,
        outgoing: new Set(),
      });
    }
  }

  const symbols = [...modules.values()].flatMap(module => [...module.symbols.values()]);

  // Pass 2: resolve import paths and collect local bindings.
  for (const module of modules.values()) {
    for (const importNode of module.ast.imports) {
      const targetPath = resolveImportPath(module.path, importNode.path);
      const targetModule = modules.get(targetPath);
      if (!targetModule) {
        diagnostics.push({
          code: "DSL2001",
          severity: "error",
          message: `import target '${stripQuotes(importNode.path)}' does not resolve to a loaded .domain file (${targetPath})`,
          file: module.path,
          range: rangeOf(importNode),
        });
        continue;
      }

      if (importNode.names.length > 0) {
        for (const specifier of importNode.names) {
          const localName = specifier.alias ?? specifier.importedName;
          const target = targetModule.symbols.get(specifier.importedName);
          if (!target) {
            diagnostics.push({
              code: "DSL2003",
              severity: "error",
              message: `module '${targetPath}' declares no importable type '${specifier.importedName}'`,
              file: module.path,
              range: rangeOf(specifier),
            });
            continue;
          }
          if (module.symbols.has(localName) || module.bindings.has(localName)) {
            diagnostics.push({
              code: "DSL2004",
              severity: "error",
              message: `import binding '${localName}' conflicts with another name in module '${module.path}'`,
              file: module.path,
              range: rangeOf(specifier),
            });
            continue;
          }
          module.bindings.set(localName, {
            kind: "symbol",
            localName,
            target,
            node: specifier,
          });
        }
      } else if (importNode.alias) {
        if (module.symbols.has(importNode.alias) || module.bindings.has(importNode.alias)) {
          diagnostics.push({
            code: "DSL2004",
            severity: "error",
            message: `namespace import alias '${importNode.alias}' conflicts with another name in module '${module.path}'`,
            file: module.path,
            range: rangeOf(importNode),
          });
          continue;
        }
        module.bindings.set(importNode.alias, {
          kind: "namespace",
          localName: importNode.alias,
          target: targetModule,
          node: importNode,
        });
      }
    }
  }

  const lookupUnqualified = (module: ModuleInfo, name: string): SymbolInfo | undefined => {
    const local = module.symbols.get(name);
    if (local) {
      return local;
    }
    const binding = module.bindings.get(name);
    return binding?.kind === "symbol" ? binding.target : undefined;
  };

  const resolveNamedReference = (
    module: ModuleInfo,
    typeName: string
  ): SymbolInfo | undefined => {
    const segments = typeName.split(".");
    if (segments.length === 1) {
      return lookupUnqualified(module, segments[0]);
    }
    if (segments.length === 2) {
      const binding = module.bindings.get(segments[0]);
      if (binding?.kind === "namespace") {
        return binding.target.symbols.get(segments[1]);
      }
    }
    return undefined;
  };

  const visitTypeRef = (module: ModuleInfo, ref: TypeRef, owner?: SymbolInfo): void => {
    const refName = typeRefText(ref);
    const isBuiltin = !refName.includes(".") && BUILTIN_TYPES.has(refName);
    if (isBuiltin) {
      resolvedTypes.set(ref, { kind: "builtin", name: refName });
    } else {
      const target = resolveNamedReference(module, refName);
      if (!target) {
        diagnostics.push({
          code: "DSL3001",
          severity: "error",
          message: `unresolved type '${refName}' in module '${module.path}'`,
          file: module.path,
          range: rangeOf(ref),
        });
      } else {
        resolvedTypes.set(ref, { kind: "symbol", symbol: target });
        if (owner) {
          owner.outgoing.add(target);
        }
      }
    }
    for (const arg of ref.args) {
      visitTypeRef(module, arg, owner);
    }
  };

  // Pass 3: walk every type reference, building symbol edges.
  for (const module of modules.values()) {
    for (const declaration of module.ast.declarations) {
      if (declaration.$type === "ServiceDecl") {
        for (const ref of operationReferences(declaration)) {
          visitTypeRef(module, ref);
        }
        continue;
      }
      const symbol = module.symbols.get(declaration.name);
      if (!symbol) {
        continue;
      }
      for (const ref of declarationTargets(declaration)) {
        visitTypeRef(module, ref, symbol);
      }
    }
  }

  // Pass 3b: validate built-in usage, generic arity, and declaration shapes.
  const checkBuiltinUsage = (module: ModuleInfo, ref: TypeRef): void => {
    if (!ref) {
      return;
    }
    const resolution = resolvedTypes.get(ref);
    if (resolution?.kind === "builtin") {
      const expectedArity = BUILTIN_ARITY[resolution.name];
      if (ref.args.length !== expectedArity) {
        diagnostics.push({
          code: "DSL3101",
          severity: "error",
          message: `built-in type '${resolution.name}' expects ${expectedArity} type argument(s), got ${ref.args.length}`,
          file: module.path,
          range: rangeOf(ref),
        });
      }
      if (resolution.name === "optional") {
        const container = ref.$container;
        const allowed =
          container?.$type === "Field" || container?.$type === "Parameter";
        if (!allowed) {
          diagnostics.push({
            code: "DSL3102",
            severity: "error",
            message: "'optional<T>' is only allowed as the complete type of a field or parameter",
            file: module.path,
            range: rangeOf(ref),
          });
        }
      }
      if (resolution.name === "void") {
        const container = ref.$container;
        const allowed = container?.$type === "Operation" && container.result === ref;
        if (!allowed) {
          diagnostics.push({
            code: "DSL3103",
            severity: "error",
            message: "'void' is only allowed as the success result type of a Service operation",
            file: module.path,
            range: rangeOf(ref),
          });
        }
      }
    } else if (resolution?.kind === "symbol" && ref.args.length > 0) {
      diagnostics.push({
        code: "DSL3104",
        severity: "error",
        message: `user-defined type '${typeRefText(ref)}' cannot take type arguments`,
        file: module.path,
        range: rangeOf(ref),
      });
    }
    for (const arg of ref.args) {
      checkBuiltinUsage(module, arg);
    }
  };

  const checkDuplicateFields = (
    module: ModuleInfo,
    fields: { name: string; $cstNode?: CstNode }[]
  ): void => {
    const seen = new Set<string>();
    for (const field of fields) {
      if (seen.has(field.name)) {
        diagnostics.push({
          code: "DSL3203",
          severity: "error",
          message: `duplicate field '${field.name}'`,
          file: module.path,
          range: field.$cstNode?.range,
        });
      }
      seen.add(field.name);
    }
  };

  for (const module of modules.values()) {
    for (const declaration of module.ast.declarations) {
      if (declaration.$type === "ServiceDecl") {
        const operationNames = new Set<string>();
        for (const operation of declaration.operations) {
          if (operationNames.has(operation.name)) {
            diagnostics.push({
              code: "DSL5002",
              severity: "error",
              message: `service '${declaration.name}' declares operation '${operation.name}' more than once`,
              file: module.path,
              range: rangeOf(operation),
            });
          }
          operationNames.add(operation.name);
          const paramNames = new Set<string>();
          for (const parameter of operation.params) {
            if (paramNames.has(parameter.name)) {
              diagnostics.push({
                code: "DSL5003",
                severity: "error",
                message: `operation '${operation.name}' declares parameter '${parameter.name}' more than once`,
                file: module.path,
                range: rangeOf(parameter),
              });
            }
            paramNames.add(parameter.name);
            checkBuiltinUsage(module, parameter.type);
          }
          checkBuiltinUsage(module, operation.result);
          for (const errorRef of operation.errors) {
            checkBuiltinUsage(module, errorRef);
            const resolution = resolvedTypes.get(errorRef);
            if (
              resolution &&
              (resolution.kind !== "symbol" ||
                resolution.symbol.declaration.$type !== "ErrorDecl")
            ) {
              diagnostics.push({
                code: "DSL5001",
                severity: "error",
                message: `'${typeRefText(errorRef)}' in the errors list of '${operation.name}' is not an Error declaration`,
                file: module.path,
                range: rangeOf(errorRef),
              });
            }
          }
        }
        continue;
      }

      for (const ref of declarationTargets(declaration)) {
        checkBuiltinUsage(module, ref);
      }

      switch (declaration.$type) {
        case "ModelDecl":
        case "ErrorDecl":
        case "EventDecl":
          checkDuplicateFields(module, declaration.fields);
          break;
        case "EnumDecl": {
          const members = new Set<string>();
          for (const member of declaration.members) {
            if (members.has(member.name)) {
              diagnostics.push({
                code: "DSL3204",
                severity: "error",
                message: `duplicate enum member '${member.name}' in enum '${declaration.name}'`,
                file: module.path,
                range: rangeOf(member),
              });
            }
            members.add(member.name);
          }
          break;
        }
        case "UnionDecl": {
          const variants = new Set<string>();
          for (const variant of declaration.variants) {
            if (variants.has(variant.name)) {
              diagnostics.push({
                code: "DSL3205",
                severity: "error",
                message: `duplicate union variant '${variant.name}' in union '${declaration.name}'`,
                file: module.path,
                range: rangeOf(variant),
              });
            }
            variants.add(variant.name);
          }
          if (!declaration.variants.some(variant => variant.payload !== undefined)) {
            diagnostics.push({
              code: "DSL3202",
              severity: "error",
              message: `union '${declaration.name}' has no payload-bearing variant; use enum for a payload-free closed set`,
              file: module.path,
              range: rangeOf(declaration),
            });
          }
          break;
        }
        case "TypeAliasDecl": {
          const target = resolvedTypes.get(declaration.target);
          let allowed = false;
          if (target?.kind === "builtin") {
            allowed = BUILTIN_SCALARS.has(target.name);
          } else if (target?.kind === "symbol") {
            allowed = ["ModelDecl", "EventDecl", "ErrorDecl"].includes(
              target.symbol.declaration.$type
            );
          }
          if (target && !allowed) {
            diagnostics.push({
              code: "DSL3201",
              severity: "error",
              message: `type '${declaration.name}' may only wrap a scalar or a Model-like declaration`,
              file: module.path,
              range: rangeOf(declaration),
            });
          }
          break;
        }
      }
    }
  }

  // Pass 4: compute each boundary's public closure. Seeds are its `public event`s.
  const publicByBoundary = new Map<string, Set<SymbolInfo>>();
  const boundaries = new Set([...modules.values()].map(module => module.boundary));
  for (const boundary of boundaries) {
    const visible = new Set<SymbolInfo>();
    const stack: SymbolInfo[] = [];
    for (const symbol of symbols) {
      if (
        symbol.module.boundary === boundary &&
        symbol.declaration.$type === "EventDecl" &&
        symbol.declaration.isPublic
      ) {
        stack.push(symbol);
      }
    }
    while (stack.length > 0) {
      const current = stack.pop()!;
      if (visible.has(current)) {
        continue;
      }
      visible.add(current);
      for (const next of current.outgoing) {
        stack.push(next);
      }
    }
    publicByBoundary.set(boundary, visible);
  }

  const isPubliclyVisible = (symbol: SymbolInfo): boolean => {
    return publicByBoundary.get(symbol.module.boundary)?.has(symbol) ?? false;
  };

  // Point at the import binding itself when a named import crosses a boundary
  // and is not part of the target boundary's public closure.
  const inaccessibleBindings = new Set<string>();
  for (const module of modules.values()) {
    for (const binding of module.bindings.values()) {
      if (binding.kind !== "symbol") {
        continue;
      }
      const target = binding.target;
      if (
        target.module.boundary !== module.boundary &&
        !isPubliclyVisible(target)
      ) {
        inaccessibleBindings.add(`${module.path}:${binding.localName}`);
        diagnostics.push({
          code: "DSL4002",
          severity: "error",
          message: `type '${target.module.boundary}.${target.module.path.replace(/\.domain$/, "")}.${target.name}' is not accessible from boundary '${module.boundary}': it is not reachable from any public event of boundary '${target.module.boundary}'`,
          file: module.path,
          range: rangeOf(binding.node),
        });
      }
    }
  }

  // Ordinary domain events must not become publicly reachable by accident.
  const reportedNonPublicEvents = new Set<SymbolInfo>();
  for (const [boundary, visible] of publicByBoundary) {
    for (const symbol of visible) {
      if (
        symbol.module.boundary === boundary &&
        symbol.declaration.$type === "EventDecl" &&
        !symbol.declaration.isPublic &&
        !reportedNonPublicEvents.has(symbol)
      ) {
        reportedNonPublicEvents.add(symbol);
        diagnostics.push({
          code: "DSL4003",
          severity: "error",
          message: `non-public event '${symbol.name}' is reachable from the public event closure of boundary '${boundary}'; declare it as 'public event' or keep it internal`,
          file: symbol.module.path,
          range: rangeOf(symbol.declaration),
        });
      }
    }
  }

  // Pass 5: enforce visibility across boundaries for every reference.
  const checkedUses = new Set<string>();
  for (const module of modules.values()) {
    const refs: TypeRef[] = [];
    for (const declaration of module.ast.declarations) {
      if (declaration.$type === "ServiceDecl") {
        refs.push(...operationReferences(declaration));
      } else {
        refs.push(...declarationTargets(declaration));
      }
    }

    const checkRef = (ref: TypeRef): void => {
      if (!ref) {
        return;
      }
      const resolution = resolvedTypes.get(ref);
      const target = resolution?.kind === "symbol" ? resolution.symbol : undefined;
      if (target && target.module.boundary !== module.boundary && !isPubliclyVisible(target)) {
        const refName = typeRefText(ref);
        const key = `${module.path}:${refName}:${ref.$cstNode?.offset}`;
        const alreadyReportedAtBinding =
          !refName.includes(".") &&
          module.bindings.get(refName)?.kind === "symbol" &&
          inaccessibleBindings.has(`${module.path}:${refName}`);
        if (!alreadyReportedAtBinding && !checkedUses.has(key)) {
          checkedUses.add(key);
          diagnostics.push({
            code: "DSL4002",
            severity: "error",
            message: `type '${target.module.boundary}.${target.module.path.replace(/\.domain$/, "")}.${target.name}' is not accessible from boundary '${module.boundary}': it is not reachable from any public event of boundary '${target.module.boundary}'`,
            file: module.path,
            range: rangeOf(ref),
          });
        }
      }
      for (const arg of ref.args) {
        checkRef(arg);
      }
    };

    for (const ref of refs) {
      checkRef(ref);
    }
  }

  diagnostics.sort((a, b) => {
    return (
      a.file.localeCompare(b.file) ||
      (a.range?.start.line ?? 0) - (b.range?.start.line ?? 0) ||
      (a.range?.start.character ?? 0) - (b.range?.start.character ?? 0) ||
      a.code.localeCompare(b.code)
    );
  });

  return { modules, symbols, publicByBoundary, resolvedTypes, diagnostics };
}

export function publicNamesByBoundary(analysis: ProjectAnalysis): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const [boundary, symbols] of analysis.publicByBoundary) {
    result[boundary] = [...symbols]
      .filter(symbol => symbol.module.boundary === boundary)
      .map(symbol => `${symbol.module.path.replace(/\.domain$/, "")}.${symbol.name}`)
      .sort();
  }
  return result;
}
