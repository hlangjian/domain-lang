import { posix } from "node:path";
import { isTypeDeclarationIR, modulePathFromSymbolId } from "./types.js";
import type {
  DeclarationIR,
  DomainModuleIR,
  DomainProgramIR,
  SourceRange,
  SymbolId,
  TypeDeclarationIR,
  TypeExpressionIR,
} from "./types.js";

export interface SpikeDiagnostic {
  readonly code: string;
  readonly severity: "error";
  readonly message: string;
  readonly file: string;
  readonly range?: SourceRange;
}

export interface SymbolInfo {
  readonly id: SymbolId;
  readonly name: string;
  readonly declaration: TypeDeclarationIR;
  readonly module: ModuleInfo;
  readonly outgoing: Set<SymbolInfo>;
}

export type ImportBinding =
  | {
      readonly kind: "symbol";
      readonly localName: string;
      readonly target: SymbolInfo;
      readonly range?: SourceRange;
    }
  | {
      readonly kind: "namespace";
      readonly localName: string;
      readonly target: ModuleInfo;
      readonly range?: SourceRange;
    };

export interface ModuleInfo {
  readonly path: string;
  readonly boundary: string;
  readonly name: string;
  readonly ir: DomainModuleIR;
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
  readonly resolvedTypes: Map<TypeExpressionIR, TypeResolution>;
  readonly diagnostics: SpikeDiagnostic[];
}

/** State for one module; the same primitives are used by full and incremental analysis. */
export interface ModuleAnalysisState {
  readonly info: ModuleInfo;
  readonly diagnostics: SpikeDiagnostic[];
  readonly resolvedTypes: Map<TypeExpressionIR, TypeResolution>;
  readonly refs: TypeExpressionIR[];
  /** Module paths this module depends on: imports plus direct targetId references. */
  readonly dependencyTargets: Set<string>;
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
  let clean = specifier;
  if (
    clean.length >= 2 &&
    ((clean.startsWith("'") && clean.endsWith("'")) ||
      (clean.startsWith('"') && clean.endsWith('"')))
  ) {
    clean = clean.slice(1, -1);
  }
  let result = posix.normalize(posix.join(posix.dirname(importer), clean));
  if (!result.endsWith(".domain")) {
    result += ".domain";
  }
  return result;
}

/** Type references belonging to a non-Service declaration. */
export function declarationTargets(declaration: TypeDeclarationIR): TypeExpressionIR[] {
  switch (declaration.kind) {
    case "model":
    case "error":
    case "event":
      return declaration.fields.map(field => field.type);
    case "typeAlias":
      return [declaration.target];
    case "union":
      return declaration.variants.flatMap(variant => (variant.payload ? [variant.payload] : []));
    case "enum":
      return [];
  }
}

export function operationReferences(service: DeclarationIR): TypeExpressionIR[] {
  if (service.kind !== "service") {
    return [];
  }
  return service.operations.flatMap(operation => [
    ...operation.params.map(parameter => parameter.type),
    operation.result,
    ...operation.errors,
  ]);
}

function addTargetDependencies(
  expression: TypeExpressionIR,
  dependencies: Set<string>
): void {
  if (expression.targetId) {
    const targetModule = modulePathFromSymbolId(expression.targetId);
    if (targetModule) {
      dependencies.add(normalizeProjectPath(targetModule));
    }
  }
  for (const argument of expression.args) {
    addTargetDependencies(argument, dependencies);
  }
}

/**
 * Dependency module paths used by incremental invalidation. The Langium
 * frontend records dependencies as explicit imports, while code-first IR can
 * reference declarations directly through targetId without an import list;
 * both forms must produce invalidation edges.
 */
export function collectModuleDependencies(module: DomainModuleIR): Set<string> {
  const filePath = normalizeProjectPath(module.path);
  const dependencies = new Set(
    module.imports.map(importNode => resolveImportPath(filePath, importNode.from))
  );
  for (const declaration of module.declarations) {
    const references = declaration.kind === "service"
      ? operationReferences(declaration)
      : declarationTargets(declaration);
    for (const reference of references) {
      addTargetDependencies(reference, dependencies);
    }
  }
  return dependencies;
}

export function createModuleState(ir: DomainModuleIR): ModuleAnalysisState {
  const diagnostics: SpikeDiagnostic[] = [];
  const filePath = normalizeProjectPath(ir.path);
  const expectedName = defaultModuleName(filePath, ir.boundary);
  const name = ir.declaredName ?? expectedName ?? "unknown";
  if (!expectedName) {
    diagnostics.push({
      code: "DSL2005",
      severity: "error",
      message: `file '${filePath}' must live below the directory of boundary '${ir.boundary}' to derive its module name`,
      file: filePath,
    });
  } else if (ir.declaredName !== undefined && ir.declaredName !== expectedName) {
    diagnostics.push({
      code: "DSL2006",
      severity: "error",
      message: `declared module '${ir.declaredName}' does not match path-derived module name '${expectedName}'`,
      file: filePath,
      range: ir.headerRange ?? ir.range,
    });
  }

  const info: ModuleInfo = {
    path: filePath,
    boundary: ir.boundary,
    name,
    ir,
    symbols: new Map(),
    bindings: new Map(),
  };

  const declaredNames = new Set<string>();
  for (const declaration of ir.declarations) {
    if (declaredNames.has(declaration.name)) {
      diagnostics.push({
        code: "DSL2002",
        severity: "error",
        message: `duplicate declaration '${declaration.name}' in module '${filePath}'`,
        file: filePath,
        range: declaration.range,
      });
      continue;
    }
    declaredNames.add(declaration.name);
    if (!isTypeDeclarationIR(declaration)) {
      continue;
    }
    info.symbols.set(declaration.name, {
      id: declaration.id,
      name: declaration.name,
      declaration,
      module: info,
      outgoing: new Set(),
    });
  }

  return {
    info,
    diagnostics,
    resolvedTypes: new Map(),
    refs: [],
    dependencyTargets: collectModuleDependencies(ir),
  };
}

export function bindModuleImports(
  state: ModuleAnalysisState,
  statesByPath: ReadonlyMap<string, ModuleAnalysisState>
): void {
  const { info, diagnostics } = state;
  for (const importNode of info.ir.imports) {
    const targetPath = resolveImportPath(info.path, importNode.from);
    const targetState = statesByPath.get(targetPath);
    if (!targetState) {
      diagnostics.push({
        code: "DSL2001",
        severity: "error",
        message: `import target '${importNode.from}' does not resolve to a loaded .domain file (${targetPath})`,
        file: info.path,
        range: importNode.range,
      });
      continue;
    }

    if (importNode.names.length > 0) {
      for (const specifier of importNode.names) {
        const localName = specifier.alias ?? specifier.importedName;
        const target = targetState.info.symbols.get(specifier.importedName);
        if (!target) {
          diagnostics.push({
            code: "DSL2003",
            severity: "error",
            message: `module '${targetPath}' declares no importable type '${specifier.importedName}'`,
            file: info.path,
            range: specifier.range,
          });
          continue;
        }
        if (info.symbols.has(localName) || info.bindings.has(localName)) {
          diagnostics.push({
            code: "DSL2004",
            severity: "error",
            message: `import binding '${localName}' conflicts with another name in module '${info.path}'`,
            file: info.path,
            range: specifier.range,
          });
          continue;
        }
        info.bindings.set(localName, {
          kind: "symbol",
          localName,
          target,
          range: specifier.range,
        });
      }
    } else if (importNode.alias) {
      if (info.symbols.has(importNode.alias) || info.bindings.has(importNode.alias)) {
        diagnostics.push({
          code: "DSL2004",
          severity: "error",
          message: `namespace import alias '${importNode.alias}' conflicts with another name in module '${info.path}'`,
          file: info.path,
          range: importNode.range,
        });
        continue;
      }
      info.bindings.set(importNode.alias, {
        kind: "namespace",
        localName: importNode.alias,
        target: targetState.info,
        range: importNode.range,
      });
    }
  }
}

export function lookupUnqualified(
  module: ModuleInfo,
  name: string
): SymbolInfo | undefined {
  const local = module.symbols.get(name);
  if (local) {
    return local;
  }
  const binding = module.bindings.get(name);
  return binding?.kind === "symbol" ? binding.target : undefined;
}

export function resolveNamedReference(
  module: ModuleInfo,
  typeName: string
): SymbolInfo | undefined {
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
}

export function analyzeModuleReferences(
  state: ModuleAnalysisState,
  symbolsById?: ReadonlyMap<SymbolId, SymbolInfo>
): void {
  const { info, refs, resolvedTypes, diagnostics } = state;

  const visit = (ref: TypeExpressionIR, owner?: SymbolInfo): void => {
    refs.push(ref);
    const refName = ref.name;
    const isBuiltin = !refName.includes(".") && BUILTIN_TYPES.has(refName);
    if (isBuiltin) {
      resolvedTypes.set(ref, { kind: "builtin", name: refName });
    } else {
      const target = ref.targetId
        ? symbolsById?.get(ref.targetId)
        : resolveNamedReference(info, refName);
      if (!target) {
        diagnostics.push({
          code: "DSL3001",
          severity: "error",
          message: `unresolved type '${refName}' in module '${info.path}'`,
          file: info.path,
          range: ref.range,
        });
      } else {
        resolvedTypes.set(ref, { kind: "symbol", symbol: target });
        owner?.outgoing.add(target);
      }
    }
    for (const arg of ref.args) {
      visit(arg, owner);
    }
  };

  for (const declaration of info.ir.declarations) {
    if (declaration.kind === "service") {
      for (const ref of operationReferences(declaration)) {
        visit(ref);
      }
      continue;
    }
    const symbol = info.symbols.get(declaration.name);
    if (!symbol) {
      continue;
    }
    for (const ref of declarationTargets(declaration)) {
      visit(ref, symbol);
    }
  }
}

export function validateModule(state: ModuleAnalysisState): void {
  const { info, resolvedTypes, diagnostics } = state;

  const checkBuiltinUsage = (ref: TypeExpressionIR): void => {
    const resolution = resolvedTypes.get(ref);
    if (resolution?.kind === "builtin") {
      const expectedArity = BUILTIN_ARITY[resolution.name];
      if (ref.args.length !== expectedArity) {
        diagnostics.push({
          code: "DSL3101",
          severity: "error",
          message: `built-in type '${resolution.name}' expects ${expectedArity} type argument(s), got ${ref.args.length}`,
          file: info.path,
          range: ref.range,
        });
      }
      if (resolution.name === "optional") {
        const allowed = ref.context === "field" || ref.context === "parameter";
        if (!allowed) {
          diagnostics.push({
            code: "DSL3102",
            severity: "error",
            message: "'optional<T>' is only allowed as the complete type of a field or parameter",
            file: info.path,
            range: ref.range,
          });
        }
      }
      if (resolution.name === "void") {
        const allowed = ref.context === "operationResult";
        if (!allowed) {
          diagnostics.push({
            code: "DSL3103",
            severity: "error",
            message: "'void' is only allowed as the success result type of a Service operation",
            file: info.path,
            range: ref.range,
          });
        }
      }
    } else if (resolution?.kind === "symbol" && ref.args.length > 0) {
      diagnostics.push({
        code: "DSL3104",
        severity: "error",
        message: `user-defined type '${ref.name}' cannot take type arguments`,
        file: info.path,
        range: ref.range,
      });
    }
    for (const arg of ref.args) {
      checkBuiltinUsage(arg);
    }
  };

  const checkDuplicateFields = (fields: { name: string; range?: SourceRange }[]): void => {
    const seen = new Set<string>();
    for (const field of fields) {
      if (seen.has(field.name)) {
        diagnostics.push({
          code: "DSL3203",
          severity: "error",
          message: `duplicate field '${field.name}'`,
          file: info.path,
          range: field.range,
        });
      }
      seen.add(field.name);
    }
  };

  for (const declaration of info.ir.declarations) {
    if (declaration.kind === "service") {
      const operationNames = new Set<string>();
      for (const operation of declaration.operations) {
        if (operationNames.has(operation.name)) {
          diagnostics.push({
            code: "DSL5002",
            severity: "error",
            message: `service '${declaration.name}' declares operation '${operation.name}' more than once`,
            file: info.path,
            range: operation.range,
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
              file: info.path,
              range: parameter.range,
            });
          }
          paramNames.add(parameter.name);
          checkBuiltinUsage(parameter.type);
        }
        checkBuiltinUsage(operation.result);
        for (const errorRef of operation.errors) {
          checkBuiltinUsage(errorRef);
          const resolution = resolvedTypes.get(errorRef);
          if (
            resolution &&
            (resolution.kind !== "symbol" ||
              resolution.symbol.declaration.kind !== "error")
          ) {
            diagnostics.push({
              code: "DSL5001",
              severity: "error",
              message: `'${errorRef.name}' in the errors list of '${operation.name}' is not an Error declaration`,
              file: info.path,
              range: errorRef.range,
            });
          }
        }
      }
      continue;
    }

    for (const ref of declarationTargets(declaration)) {
      checkBuiltinUsage(ref);
    }

    switch (declaration.kind) {
      case "model":
      case "error":
      case "event":
        checkDuplicateFields(declaration.fields);
        break;
      case "enum": {
        const members = new Set<string>();
        for (const member of declaration.members) {
          if (members.has(member.name)) {
            diagnostics.push({
              code: "DSL3204",
              severity: "error",
              message: `duplicate enum member '${member.name}' in enum '${declaration.name}'`,
              file: info.path,
              range: member.range,
            });
          }
          members.add(member.name);
        }
        break;
      }
      case "union": {
        const variants = new Set<string>();
        for (const variant of declaration.variants) {
          if (variants.has(variant.name)) {
            diagnostics.push({
              code: "DSL3205",
              severity: "error",
              message: `duplicate union variant '${variant.name}' in union '${declaration.name}'`,
              file: info.path,
              range: variant.range,
            });
          }
          variants.add(variant.name);
        }
        if (!declaration.variants.some(variant => variant.payload !== undefined)) {
          diagnostics.push({
            code: "DSL3202",
            severity: "error",
            message: `union '${declaration.name}' has no payload-bearing variant; use enum for a payload-free closed set`,
            file: info.path,
            range: declaration.range,
          });
        }
        break;
      }
      case "typeAlias": {
        const target = resolvedTypes.get(declaration.target);
        let allowed = false;
        if (target?.kind === "builtin") {
          allowed = BUILTIN_SCALARS.has(target.name);
        } else if (target?.kind === "symbol") {
          allowed = ["model", "event", "error"].includes(
            target.symbol.declaration.kind
          );
        }
        if (target && !allowed) {
          diagnostics.push({
            code: "DSL3201",
            severity: "error",
            message: `type '${declaration.name}' may only wrap a scalar or a Model-like declaration`,
            file: info.path,
            range: declaration.range,
          });
        }
        break;
      }
    }
  }
}

export function computePublicByBoundary(
  modules: Iterable<ModuleInfo>
): Map<string, Set<SymbolInfo>> {
  const moduleList = [...modules];
  const symbols = moduleList.flatMap(module => [...module.symbols.values()]);
  const publicByBoundary = new Map<string, Set<SymbolInfo>>();
  for (const boundary of new Set(moduleList.map(module => module.boundary))) {
    const visible = new Set<SymbolInfo>();
    const stack: SymbolInfo[] = [];
    for (const symbol of symbols) {
      if (
        symbol.module.boundary === boundary &&
        symbol.declaration.kind === "event" &&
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
  return publicByBoundary;
}

export function computeVisibilityDiagnostics(
  states: Iterable<ModuleAnalysisState>,
  publicByBoundary: Map<string, Set<SymbolInfo>>
): SpikeDiagnostic[] {
  const diagnostics: SpikeDiagnostic[] = [];
  const stateList = [...states];
  const isPubliclyVisible = (symbol: SymbolInfo): boolean =>
    publicByBoundary.get(symbol.module.boundary)?.has(symbol) ?? false;

  const inaccessibleBindings = new Set<string>();
  for (const state of stateList) {
    const module = state.info;
    for (const binding of module.bindings.values()) {
      if (binding.kind !== "symbol") {
        continue;
      }
      const target = binding.target;
      if (target.module.boundary !== module.boundary && !isPubliclyVisible(target)) {
        inaccessibleBindings.add(`${module.path}:${binding.localName}`);
        diagnostics.push({
          code: "DSL4002",
          severity: "error",
          message: `type '${target.module.boundary}.${target.module.path.replace(/\.domain$/, "")}.${target.name}' is not accessible from boundary '${module.boundary}': it is not reachable from any public event of boundary '${target.module.boundary}'`,
          file: module.path,
          range: binding.range,
        });
      }
    }
  }

  const reportedNonPublicEvents = new Set<SymbolInfo>();
  for (const [boundary, visible] of publicByBoundary) {
    for (const symbol of visible) {
      if (
        symbol.module.boundary === boundary &&
        symbol.declaration.kind === "event" &&
        !symbol.declaration.isPublic &&
        !reportedNonPublicEvents.has(symbol)
      ) {
        reportedNonPublicEvents.add(symbol);
        diagnostics.push({
          code: "DSL4003",
          severity: "error",
          message: `non-public event '${symbol.name}' is reachable from the public event closure of boundary '${boundary}'; declare it as 'public event' or keep it internal`,
          file: symbol.module.path,
          range: symbol.declaration.range,
        });
      }
    }
  }

  for (const state of stateList) {
    const module = state.info;
    for (const ref of state.refs) {
      const resolution = state.resolvedTypes.get(ref);
      const target = resolution?.kind === "symbol" ? resolution.symbol : undefined;
      if (target && target.module.boundary !== module.boundary && !isPubliclyVisible(target)) {
        const refName = ref.name;
        const alreadyReportedAtBinding =
          !refName.includes(".") &&
          module.bindings.get(refName)?.kind === "symbol" &&
          inaccessibleBindings.has(`${module.path}:${refName}`);
        if (!alreadyReportedAtBinding) {
          diagnostics.push({
            code: "DSL4002",
            severity: "error",
            message: `type '${target.module.boundary}.${target.module.path.replace(/\.domain$/, "")}.${target.name}' is not accessible from boundary '${module.boundary}': it is not reachable from any public event of boundary '${target.module.boundary}'`,
            file: module.path,
            range: ref.range,
          });
        }
      }
    }
  }
  return diagnostics;
}

export function buildProjectAnalysis(
  states: ReadonlyMap<string, ModuleAnalysisState>
): ProjectAnalysis {
  const sorted = [...states.entries()].sort(([a], [b]) => a.localeCompare(b));
  const modules = new Map(sorted.map(([path, state]) => [path, state.info]));
  const symbols = sorted.flatMap(([, state]) => [...state.info.symbols.values()]);
  const resolvedTypes = new Map<TypeExpressionIR, TypeResolution>();
  for (const [, state] of sorted) {
    for (const [ref, resolution] of state.resolvedTypes) {
      resolvedTypes.set(ref, resolution);
    }
  }
  const publicByBoundary = computePublicByBoundary(modules.values());
  const diagnostics = sorted.flatMap(([, state]) => state.diagnostics);
  diagnostics.push(
    ...computeVisibilityDiagnostics(sorted.map(([, state]) => state), publicByBoundary)
  );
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

/** Analyze a neutral IR program with the full (non-incremental) pipeline. */
export function analyzeProgram(program: DomainProgramIR): ProjectAnalysis {
  const states = new Map<string, ModuleAnalysisState>();
  for (const module of program.modules) {
    const path = normalizeProjectPath(module.path);
    if (states.has(path)) {
      throw new Error(`Duplicate project path: ${path}`);
    }
    states.set(path, createModuleState(module));
  }
  for (const state of states.values()) {
    bindModuleImports(state, states);
  }
  const symbolsById = new Map<SymbolId, SymbolInfo>();
  for (const state of states.values()) {
    for (const symbol of state.info.symbols.values()) {
      symbolsById.set(symbol.declaration.id, symbol);
    }
  }
  for (const state of states.values()) {
    analyzeModuleReferences(state, symbolsById);
    validateModule(state);
  }
  return buildProjectAnalysis(states);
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
