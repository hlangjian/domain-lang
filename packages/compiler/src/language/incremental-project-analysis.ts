import type { CstNode } from "langium";
import type {
  DomainFile,
  ErrorDecl,
  EventDecl,
  ModelDecl,
  ServiceDecl,
  TypeAliasDecl,
  TypeRef,
  UnionDecl,
} from "./generated/ast.js";
import {
  BUILTIN_ARITY,
  BUILTIN_SCALARS,
  BUILTIN_TYPES,
  defaultModuleName,
  declarationTargets,
  isTypeDecl,
  normalizeProjectPath,
  operationReferences,
  rangeOf,
  resolveImportPath,
  typeRefText,
  type ImportBinding,
  type ModuleInfo,
  type ProjectAnalysis,
  type ProjectSource,
  type SpikeDiagnostic,
  type SymbolInfo,
  type TypeResolution,
} from "./project-analysis.js";

export interface IncrementalRunStats {
  readonly recomputed: readonly string[];
  readonly reused: readonly string[];
}

interface IncrementalModuleState {
  readonly path: string;
  readonly boundary: string;
  readonly ast: DomainFile;
  readonly changeKey: unknown;
  readonly info: ModuleInfo;
  readonly importTargets: Set<string>;
  readonly localDiagnostics: SpikeDiagnostic[];
  readonly refs: TypeRef[];
  readonly resolvedTypes: Map<TypeRef, TypeResolution>;
}

function createState(source: ProjectSource, path: string): IncrementalModuleState {
  const diagnostics: SpikeDiagnostic[] = [];
  const expectedName = defaultModuleName(path, source.boundary);
  const name = source.ast.module?.name ?? expectedName ?? "unknown";
  if (!expectedName) {
    diagnostics.push({
      code: "DSL2005",
      severity: "error",
      message: `file '${path}' must live below the directory of boundary '${source.boundary}' to derive its module name`,
      file: path,
    });
  } else if (source.ast.module && source.ast.module.name !== expectedName) {
    diagnostics.push({
      code: "DSL2006",
      severity: "error",
      message: `declared module '${source.ast.module.name}' does not match path-derived module name '${expectedName}'`,
      file: path,
      range: rangeOf(source.ast.module),
    });
  }

  const info: ModuleInfo = {
    path,
    boundary: source.boundary,
    name,
    ast: source.ast,
    symbols: new Map(),
    bindings: new Map(),
  };

  const declaredNames = new Set<string>();
  for (const declaration of source.ast.declarations) {
    if (declaredNames.has(declaration.name)) {
      diagnostics.push({
        code: "DSL2002",
        severity: "error",
        message: `duplicate declaration '${declaration.name}' in module '${path}'`,
        file: path,
        range: rangeOf(declaration),
      });
      continue;
    }
    declaredNames.add(declaration.name);
    if (!isTypeDecl(declaration)) {
      continue;
    }
    info.symbols.set(declaration.name, {
      name: declaration.name,
      declaration,
      module: info,
      outgoing: new Set(),
    });
  }

  return {
    path,
    boundary: source.boundary,
    ast: source.ast,
    changeKey: source.fingerprint ?? source.ast,
    info,
    importTargets: new Set(
      source.ast.imports.map(importNode =>
        resolveImportPath(path, importNode.path)
      )
    ),
    localDiagnostics: diagnostics,
    refs: [],
    resolvedTypes: new Map(),
  };
}


function bindImports(
  state: IncrementalModuleState,
  statesByPath: Map<string, IncrementalModuleState>
): void {
  const { info, localDiagnostics: diagnostics } = state;
  for (const importNode of state.ast.imports) {
    const targetPath = resolveImportPath(state.path, importNode.path);
    const targetState = statesByPath.get(targetPath);
    if (!targetState) {
      diagnostics.push({
        code: "DSL2001",
        severity: "error",
        message: `import target '${importNode.path}' does not resolve to a loaded .domain file (${targetPath})`,
        file: state.path,
        range: rangeOf(importNode),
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
            file: state.path,
            range: rangeOf(specifier),
          });
          continue;
        }
        if (info.symbols.has(localName) || info.bindings.has(localName)) {
          diagnostics.push({
            code: "DSL2004",
            severity: "error",
            message: `import binding '${localName}' conflicts with another name in module '${state.path}'`,
            file: state.path,
            range: rangeOf(specifier),
          });
          continue;
        }
        info.bindings.set(localName, {
          kind: "symbol",
          localName,
          target,
          node: specifier,
        });
      }
    } else if (importNode.alias) {
      if (info.symbols.has(importNode.alias) || info.bindings.has(importNode.alias)) {
        diagnostics.push({
          code: "DSL2004",
          severity: "error",
          message: `namespace import alias '${importNode.alias}' conflicts with another name in module '${state.path}'`,
          file: state.path,
          range: rangeOf(importNode),
        });
        continue;
      }
      info.bindings.set(importNode.alias, {
        kind: "namespace",
        localName: importNode.alias,
        target: targetState.info,
        node: importNode,
      });
    }
  }
}


function lookupUnqualified(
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

function resolveNamedReference(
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

function analyzeReferences(state: IncrementalModuleState): void {
  const { info, refs, resolvedTypes } = state;
  const diagnostics = state.localDiagnostics;

  const visit = (ref: TypeRef | undefined, owner?: SymbolInfo): void => {
    if (!ref) {
      return;
    }
    refs.push(ref);
    const refName = typeRefText(ref);
    const isBuiltin = !refName.includes(".") && BUILTIN_TYPES.has(refName);
    if (isBuiltin) {
      resolvedTypes.set(ref, { kind: "builtin", name: refName });
    } else {
      const target = resolveNamedReference(info, refName);
      if (!target) {
        diagnostics.push({
          code: "DSL3001",
          severity: "error",
          message: `unresolved type '${refName}' in module '${state.path}'`,
          file: state.path,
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
      visit(arg, owner);
    }
  };

  for (const declaration of state.ast.declarations) {
    if (declaration.$type === "ServiceDecl") {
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

function validateModuleShapes(state: IncrementalModuleState): void {
  const { info, resolvedTypes, localDiagnostics: diagnostics } = state;
  const checkBuiltinUsage = (ref: TypeRef): void => {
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
          file: info.path,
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
            file: info.path,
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
            file: info.path,
            range: rangeOf(ref),
          });
        }
      }
    } else if (resolution?.kind === "symbol" && ref.args.length > 0) {
      diagnostics.push({
        code: "DSL3104",
        severity: "error",
        message: `user-defined type '${typeRefText(ref)}' cannot take type arguments`,
        file: info.path,
        range: rangeOf(ref),
      });
    }
    for (const arg of ref.args) {
      checkBuiltinUsage(arg);
    }
  };

  const checkDuplicateFields = (
    fields: { name: string; $cstNode?: CstNode }[]
  ): void => {
    const seen = new Set<string>();
    for (const field of fields) {
      if (seen.has(field.name)) {
        diagnostics.push({
          code: "DSL3203",
          severity: "error",
          message: `duplicate field '${field.name}'`,
          file: info.path,
          range: field.$cstNode?.range,
        });
      }
      seen.add(field.name);
    }
  };

  for (const declaration of state.ast.declarations) {
    if (declaration.$type === "ServiceDecl") {
      const operationNames = new Set<string>();
      for (const operation of declaration.operations) {
        if (operationNames.has(operation.name)) {
          diagnostics.push({
            code: "DSL5002",
            severity: "error",
            message: `service '${declaration.name}' declares operation '${operation.name}' more than once`,
            file: info.path,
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
              file: info.path,
              range: rangeOf(parameter),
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
              resolution.symbol.declaration.$type !== "ErrorDecl")
          ) {
            diagnostics.push({
              code: "DSL5001",
              severity: "error",
              message: `'${typeRefText(errorRef)}' in the errors list of '${operation.name}' is not an Error declaration`,
              file: info.path,
              range: rangeOf(errorRef),
            });
          }
        }
      }
      continue;
    }

    for (const ref of declarationTargets(declaration)) {
      checkBuiltinUsage(ref);
    }

    switch (declaration.$type) {
      case "ModelDecl":
      case "ErrorDecl":
      case "EventDecl":
        checkDuplicateFields(declaration.fields);
        break;
      case "EnumDecl": {
        const members = new Set<string>();
        for (const member of declaration.members) {
          if (members.has(member.name)) {
            diagnostics.push({
              code: "DSL3204",
              severity: "error",
              message: `duplicate enum member '${member.name}' in enum '${declaration.name}'`,
              file: info.path,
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
              file: info.path,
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
            file: info.path,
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
            file: info.path,
            range: rangeOf(declaration),
          });
        }
        break;
      }
    }
  }
}

function sortDiagnostics(diagnostics: SpikeDiagnostic[]): void {
  diagnostics.sort((a, b) => {
    return (
      a.file.localeCompare(b.file) ||
      (a.range?.start.line ?? 0) - (b.range?.start.line ?? 0) ||
      (a.range?.start.character ?? 0) - (b.range?.start.character ?? 0) ||
      a.code.localeCompare(b.code)
    );
  });
}

/**
 * Incremental semantic analysis at the module level.
 *
 * A change to module A invalidates A and the transitive set of modules that
 * import A (using the union of the old and new import graphs). Modules outside
 * that dependency cone reuse their previous ModuleInfo, SymbolInfo objects,
 * resolved references and local diagnostics. Public-boundary closures and
 * visibility diagnostics are cheap graph operations recomputed for all modules
 * after local recomputation.
 */
export class IncrementalProjectAnalyzer {
  private states = new Map<string, IncrementalModuleState>();
  private lastAnalysis?: ProjectAnalysis;
  private lastRunStats?: IncrementalRunStats;

  get lastRun(): IncrementalRunStats | undefined {
    return this.lastRunStats;
  }

  analyze(sources: readonly ProjectSource[]): ProjectAnalysis {
    const normalizedSources = new Map<string, ProjectSource>();
    for (const source of sources) {
      const path = normalizeProjectPath(source.path);
      if (normalizedSources.has(path)) {
        throw new Error(`Duplicate project path: ${path}`);
      }
      normalizedSources.set(path, source);
    }

    const previousStates = this.states;
    const seeds = new Set<string>();
    const nextImportTargets = new Map<string, Set<string>>();

    for (const [path, source] of normalizedSources) {
      const previous = previousStates.get(path);
      const key = source.fingerprint ?? source.ast;
      if (
        !previous ||
        previous.boundary !== source.boundary ||
        previous.changeKey !== key
      ) {
        seeds.add(path);
      }
      nextImportTargets.set(
        path,
        new Set(
          source.ast.imports.map(importNode =>
            resolveImportPath(path, importNode.path)
          )
        )
      );
    }
    for (const path of previousStates.keys()) {
      if (!normalizedSources.has(path)) {
        seeds.add(path);
      }
    }

    const reverse = new Map<string, Set<string>>();
    const addEdges = (importer: string, targets: Iterable<string>): void => {
      for (const target of targets) {
        let importers = reverse.get(target);
        if (!importers) {
          importers = new Set();
          reverse.set(target, importers);
        }
        importers.add(importer);
      }
    };
    for (const [path, state] of previousStates) {
      addEdges(path, state.importTargets);
    }
    for (const [path, targets] of nextImportTargets) {
      addEdges(path, targets);
    }

    const dirty = new Set<string>();
    const queue: string[] = [];
    for (const path of seeds) {
      if (normalizedSources.has(path) && !dirty.has(path)) {
        dirty.add(path);
        queue.push(path);
      } else if (!normalizedSources.has(path)) {
        queue.push(path);
      }
    }
    while (queue.length > 0) {
      const changed = queue.pop()!;
      for (const importer of reverse.get(changed) ?? []) {
        if (normalizedSources.has(importer) && !dirty.has(importer)) {
          dirty.add(importer);
          queue.push(importer);
        }
      }
    }

    if (seeds.size === 0 && this.lastAnalysis) {
      this.lastRunStats = {
        recomputed: [],
        reused: [...normalizedSources.keys()].sort(),
      };
      return this.lastAnalysis;
    }

    const nextStates = new Map<string, IncrementalModuleState>();
    for (const [path, previous] of previousStates) {
      if (normalizedSources.has(path) && !dirty.has(path)) {
        nextStates.set(path, previous);
      }
    }

    // Phase A: create every dirty module and collect its declarations first,
    // so imports between two dirty modules can resolve to the new symbols.
    for (const path of dirty) {
      const source = normalizedSources.get(path);
      if (source) {
        nextStates.set(path, createState(source, path));
      }
    }
    for (const path of dirty) {
      const state = nextStates.get(path);
      if (!state) {
        continue;
      }
      bindImports(state, nextStates);
      analyzeReferences(state);
      validateModuleShapes(state);
    }

    const sortedStates = [...nextStates.entries()].sort(([a], [b]) => a.localeCompare(b));
    const modules = new Map<string, ModuleInfo>();
    for (const [path, state] of sortedStates) {
      modules.set(path, state.info);
    }
    const symbols = [...modules.values()].flatMap(module => [...module.symbols.values()]);
    const resolvedTypes = new Map<TypeRef, TypeResolution>();
    for (const [, state] of sortedStates) {
      for (const [ref, resolution] of state.resolvedTypes) {
        resolvedTypes.set(ref, resolution);
      }
    }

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

    const globalDiagnostics: SpikeDiagnostic[] = [];
    const isPubliclyVisible = (symbol: SymbolInfo): boolean =>
      publicByBoundary.get(symbol.module.boundary)?.has(symbol) ?? false;

    const inaccessibleBindings = new Set<string>();
    for (const state of sortedStates.map(([, value]) => value)) {
      const info = state.info;
      for (const binding of info.bindings.values()) {
        if (binding.kind !== "symbol") {
          continue;
        }
        const target = binding.target;
        if (
          target.module.boundary !== info.boundary &&
          !isPubliclyVisible(target)
        ) {
          inaccessibleBindings.add(`${info.path}:${binding.localName}`);
          globalDiagnostics.push({
            code: "DSL4002",
            severity: "error",
            message: `type '${target.module.boundary}.${target.module.path.replace(/\.domain$/, "")}.${target.name}' is not accessible from boundary '${info.boundary}': it is not reachable from any public event of boundary '${target.module.boundary}'`,
            file: info.path,
            range: rangeOf(binding.node),
          });
        }
      }
    }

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
          globalDiagnostics.push({
            code: "DSL4003",
            severity: "error",
            message: `non-public event '${symbol.name}' is reachable from the public event closure of boundary '${boundary}'; declare it as 'public event' or keep it internal`,
            file: symbol.module.path,
            range: rangeOf(symbol.declaration),
          });
        }
      }
    }

    for (const state of sortedStates.map(([, value]) => value)) {
      const info = state.info;
      for (const ref of state.refs) {
        const resolution = state.resolvedTypes.get(ref);
        const target = resolution?.kind === "symbol" ? resolution.symbol : undefined;
        if (
          target &&
          target.module.boundary !== info.boundary &&
          !isPubliclyVisible(target)
        ) {
          const refName = typeRefText(ref);
          const alreadyReportedAtBinding =
            !refName.includes(".") &&
            info.bindings.get(refName)?.kind === "symbol" &&
            inaccessibleBindings.has(`${info.path}:${refName}`);
          if (!alreadyReportedAtBinding) {
            globalDiagnostics.push({
              code: "DSL4002",
              severity: "error",
              message: `type '${target.module.boundary}.${target.module.path.replace(/\.domain$/, "")}.${target.name}' is not accessible from boundary '${info.boundary}': it is not reachable from any public event of boundary '${target.module.boundary}'`,
              file: info.path,
              range: rangeOf(ref),
            });
          }
        }
      }
    }

    const diagnostics: SpikeDiagnostic[] = [];
    for (const [, state] of sortedStates) {
      diagnostics.push(...state.localDiagnostics);
    }
    diagnostics.push(...globalDiagnostics);
    sortDiagnostics(diagnostics);

    const analysis: ProjectAnalysis = {
      modules,
      symbols,
      publicByBoundary,
      resolvedTypes,
      diagnostics,
    };
    this.states = nextStates;
    this.lastAnalysis = analysis;
    const recomputed = [...dirty].filter(path => normalizedSources.has(path)).sort();
    const recomputedSet = new Set(recomputed);
    this.lastRunStats = {
      recomputed,
      reused: [...normalizedSources.keys()].filter(path => !recomputedSet.has(path)).sort(),
    };
    return analysis;
  }
}
