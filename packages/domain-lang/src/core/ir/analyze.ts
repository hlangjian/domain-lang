import { posix } from "node:path";
import { isTypeDeclarationIR, modulePathFromSymbolId } from "./types.js";
import type {
  ApiIR,
  DeclarationIR,
  DomainBoundaryIR,
  DomainModuleIR,
  DomainProgramIR,
  EndpointIR,
  SourceRange,
  SymbolId,
  TypeDeclarationIR,
  TypeExpressionIR,
} from "./types.js";

export interface SpikeDiagnostic {
  readonly code: string;
  readonly severity: "error";
  readonly message: string;
  /** Stable logical module path such as `shop/models`; not a filesystem path. */
  readonly module: string;
  readonly range?: SourceRange;
}

export interface SymbolInfo {
  readonly id: SymbolId;
  readonly name: string;
  readonly declaration: TypeDeclarationIR;
  readonly module: ModuleInfo;
  readonly outgoing: Set<SymbolInfo>;
}

export interface EndpointInfo {
  readonly id: SymbolId;
  readonly name: string;
  readonly declaration: EndpointIR;
  readonly module: ModuleInfo;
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
    }
  | {
      readonly kind: "endpoint";
      readonly localName: string;
      readonly target: EndpointInfo;
      readonly range?: SourceRange;
    };

export interface ModuleInfo {
  readonly path: string;
  readonly boundary: string;
  readonly name: string;
  readonly ir: DomainModuleIR;
  readonly symbols: Map<string, SymbolInfo>;
  readonly endpoints: Map<string, EndpointInfo>;
  readonly bindings: Map<string, ImportBinding>;
}

export type TypeResolution =
  | { readonly kind: "builtin"; readonly name: string }
  | { readonly kind: "symbol"; readonly symbol: SymbolInfo };

export interface ProjectAnalysis {
  readonly modules: Map<string, ModuleInfo>;
  readonly symbols: SymbolInfo[];
  readonly boundaries: readonly DomainBoundaryIR[];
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
  "object",
  "void",
  "list",
  "map",
  "optional",
  "nullable",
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
  "object",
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
  object: 0,
  void: 0,
  list: 1,
  optional: 1,
  map: 2,
  nullable: 1,
};

export function normalizeProjectPath(input: string): string {
  return posix.normalize(input.replaceAll("\\", "/")).replace(/^\.\//, "");
}

/** Strip the legacy virtual IR extension from a module address for diagnostics. */
export function logicalModulePath(path: string): string {
  return normalizeProjectPath(path).replace(/\.(?:domain|api)$/, "");
}

export function defaultModuleName(filePath: string, boundary: string): string | undefined {
  const withoutExtension = normalizeProjectPath(filePath).replace(/\.(?:domain|api)$/, "");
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
  if (!result.endsWith(".domain") && !result.endsWith(".api")) {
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

/** Type references belonging to one experimental HTTP endpoint declaration. */
export function endpointTypeReferences(endpoint: EndpointIR): TypeExpressionIR[] {
  const references: TypeExpressionIR[] = [];
  for (const parameter of endpoint.request.path) {
    references.push(parameter.type);
  }
  for (const parameter of endpoint.request.query) {
    references.push(parameter.type);
  }
  for (const header of endpoint.request.headers) {
    references.push(header.type);
  }
  for (const parameter of endpoint.request.cookies ?? []) {
    references.push(parameter.type);
  }
  if (endpoint.request.body) {
    references.push(endpoint.request.body);
  }
  for (const response of endpoint.responses) {
    for (const header of response.headers) {
      references.push(header.type);
    }
    if (response.body) {
      references.push(response.body);
    }
  }
  return references;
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
 * Dependency module paths used by incremental invalidation. IR can record
 * dependencies as explicit imports, while code-first modules reference
 * declarations directly through targetId without an import list; both forms
 * must produce invalidation edges.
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
  for (const endpoint of module.endpoints ?? []) {
    for (const reference of endpointTypeReferences(endpoint)) {
      addTargetDependencies(reference, dependencies);
    }
  }
  for (const api of module.apis ?? []) {
    for (const reference of api.endpointRefs) {
      if (!reference.targetId) {
        continue;
      }
      const targetModule = modulePathFromSymbolId(reference.targetId);
      if (targetModule) {
        dependencies.add(normalizeProjectPath(targetModule));
      }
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
          message: `module '${logicalModulePath(filePath)}' must live below the directory of boundary '${ir.boundary}' to derive its module name`,
      module: logicalModulePath(filePath),
    });
  } else if (ir.declaredName !== undefined && ir.declaredName !== expectedName) {
    diagnostics.push({
      code: "DSL2006",
      severity: "error",
      message: `declared module '${ir.declaredName}' does not match path-derived module name '${expectedName}'`,
      module: logicalModulePath(filePath),
      range: ir.headerRange ?? ir.range,
    });
  }

  const info: ModuleInfo = {
    path: filePath,
    boundary: ir.boundary,
    name,
    ir,
    symbols: new Map(),
    endpoints: new Map(),
    bindings: new Map(),
  };

  const declaredNames = new Set<string>();
  for (const declaration of ir.declarations) {
    if (declaredNames.has(declaration.name)) {
      diagnostics.push({
        code: "DSL2002",
        severity: "error",
          message: `duplicate declaration '${declaration.name}' in module '${logicalModulePath(filePath)}'`,
        module: logicalModulePath(filePath),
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
  for (const endpoint of ir.endpoints ?? []) {
    if (declaredNames.has(endpoint.name)) {
      diagnostics.push({
        code: "DSL2002",
        severity: "error",
          message: `duplicate declaration '${endpoint.name}' in module '${logicalModulePath(filePath)}'`,
        module: logicalModulePath(filePath),
        range: endpoint.range,
      });
      continue;
    }
    declaredNames.add(endpoint.name);
    info.endpoints.set(endpoint.name, {
      id: endpoint.id,
      name: endpoint.name,
      declaration: endpoint,
      module: info,
    });
  }
  for (const api of ir.apis ?? []) {
    if (!declaredNames.has(api.name)) {
      declaredNames.add(api.name);
      continue;
    }
    diagnostics.push({
      code: "DSL2002",
      severity: "error",
          message: `duplicate declaration '${api.name}' in module '${logicalModulePath(filePath)}'`,
      module: logicalModulePath(filePath),
      range: api.range,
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
          message: `import target '${importNode.from}' does not resolve to a loaded module (${logicalModulePath(targetPath)})`,
        module: logicalModulePath(info.path),
        range: importNode.range,
      });
      continue;
    }

    if (importNode.names.length > 0) {
      for (const specifier of importNode.names) {
        const localName = specifier.alias ?? specifier.importedName;
        const typeTarget = targetState.info.symbols.get(specifier.importedName);
        const endpointTarget = targetState.info.endpoints.get(specifier.importedName);
        if (!typeTarget && !endpointTarget) {
          diagnostics.push({
            code: "DSL2003",
            severity: "error",
            message: `module '${targetPath}' declares no importable declaration '${specifier.importedName}'`,
            module: logicalModulePath(info.path),
            range: specifier.range,
          });
          continue;
        }
        if (
          info.symbols.has(localName) ||
          info.endpoints.has(localName) ||
          info.bindings.has(localName)
        ) {
          diagnostics.push({
            code: "DSL2004",
            severity: "error",
          message: `import binding '${localName}' conflicts with another name in module '${logicalModulePath(info.path)}'`,
            module: logicalModulePath(info.path),
            range: specifier.range,
          });
          continue;
        }
        if (endpointTarget) {
          info.bindings.set(localName, {
            kind: "endpoint",
            localName,
            target: endpointTarget,
            range: specifier.range,
          });
          continue;
        }
        info.bindings.set(localName, {
          kind: "symbol",
          localName,
          target: typeTarget!,
          range: specifier.range,
        });
      }
    } else if (importNode.alias) {
      if (
        info.symbols.has(importNode.alias) ||
        info.endpoints.has(importNode.alias) ||
        info.bindings.has(importNode.alias)
      ) {
        diagnostics.push({
          code: "DSL2004",
          severity: "error",
          message: `namespace import alias '${importNode.alias}' conflicts with another name in module '${logicalModulePath(info.path)}'`,
          module: logicalModulePath(info.path),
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

export function lookupEndpointUnqualified(
  module: ModuleInfo,
  name: string
): EndpointInfo | undefined {
  const local = module.endpoints.get(name);
  if (local) {
    return local;
  }
  const binding = module.bindings.get(name);
  return binding?.kind === "endpoint" ? binding.target : undefined;
}

export function resolveEndpointReference(
  module: ModuleInfo,
  name: string,
  targetId?: SymbolId,
  endpointsById?: ReadonlyMap<SymbolId, EndpointInfo>
): EndpointInfo | undefined {
  if (targetId) {
    return endpointsById?.get(targetId);
  }
  const segments = name.split(".");
  if (segments.length === 1) {
    return lookupEndpointUnqualified(module, segments[0]);
  }
  if (segments.length === 2) {
    const binding = module.bindings.get(segments[0]);
    if (binding?.kind === "namespace") {
      return binding.target.endpoints.get(segments[1]);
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
            message: `unresolved type '${refName}' in module '${logicalModulePath(info.path)}'`,
          module: logicalModulePath(info.path),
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
  for (const endpoint of info.ir.endpoints ?? []) {
    for (const ref of endpointTypeReferences(endpoint)) {
      visit(ref);
    }
  }
}

export function validateModule(
  state: ModuleAnalysisState,
  endpointsById?: ReadonlyMap<SymbolId, EndpointInfo>
): void {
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
          module: logicalModulePath(info.path),
          range: ref.range,
        });
      }
      if (resolution.name === "optional") {
        const allowed =
          ref.context === "field" ||
          ref.context === "parameter" ||
          ref.context === "apiRequestBody";
        if (!allowed) {
          diagnostics.push({
            code: "DSL3102",
            severity: "error",
            message: "'optional<T>' is only allowed as the complete type of a field, parameter, or request body",
            module: logicalModulePath(info.path),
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
            module: logicalModulePath(info.path),
            range: ref.range,
          });
        }
      }
    } else if (resolution?.kind === "symbol" && ref.args.length > 0) {
      diagnostics.push({
        code: "DSL3104",
        severity: "error",
        message: `user-defined type '${ref.name}' cannot take type arguments`,
        module: logicalModulePath(info.path),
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
          module: logicalModulePath(info.path),
          range: field.range,
        });
      }
      seen.add(field.name);
    }
  };

  const transportScalars = new Set([
    "string",
    "int",
    "long",
    "decimal",
    "bool",
    "uuid",
    "date",
    "time",
    "datetime",
    "instant",
    "duration",
  ]);
  const headerNamePattern = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
  const mediaTypePattern =
    /^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+(?:\s*;\s*[A-Za-z0-9!#$&^_.+-]+=(?:[A-Za-z0-9!#$&^_.+-]+|"[^"]*"))*$/;
  const reservedHeaders = new Set([
    "content-type",
    "content-length",
    "transfer-encoding",
    "connection",
    "host",
  ]);

  const isTransportScalar = (
    ref: TypeExpressionIR,
    seenAliases = new Set<TypeDeclarationIR>()
  ): boolean => {
    const resolution = resolvedTypes.get(ref);
    if (!resolution) {
      return true; // unresolved references already produce DSL3001
    }
    if (resolution.kind === "builtin") {
      return transportScalars.has(resolution.name);
    }
    const declaration = resolution.symbol.declaration;
    if (declaration.kind === "enum") {
      return true;
    }
    if (declaration.kind === "typeAlias") {
      if (seenAliases.has(declaration)) {
        return true;
      }
      seenAliases.add(declaration);
      return isTransportScalar(declaration.target, seenAliases);
    }
    return false;
  };

  const isHeaderOrQueryType = (ref: TypeExpressionIR): boolean => {
    const resolution = resolvedTypes.get(ref);
    if (resolution?.kind === "builtin" && resolution.name === "list") {
      return ref.args.length === 1 && isTransportScalar(ref.args[0]);
    }
    return isTransportScalar(ref);
  };

  const validateHeaderSet = (
    headers: EndpointIR["request"]["headers"],
    response: boolean,
    endpointName: string
  ): void => {
    const seen = new Set<string>();
    for (const header of headers) {
      const normalized = header.name.toLowerCase();
      if (!headerNamePattern.test(header.name)) {
        diagnostics.push({
          code: "DSL6008",
          severity: "error",
          message: `invalid HTTP header name '${header.name}' in endpoint '${endpointName}'`,
          module: logicalModulePath(info.path),
          range: header.range,
        });
      }
      if (reservedHeaders.has(normalized)) {
        diagnostics.push({
          code: "DSL6008",
          severity: "error",
          message: `header '${header.name}' is managed by the API structure and cannot be declared in ${response ? "response" : "request"} headers`,
          module: logicalModulePath(info.path),
          range: header.range,
        });
      }
      if (seen.has(normalized)) {
        diagnostics.push({
          code: "DSL6007",
          severity: "error",
          message: `duplicate ${response ? "response" : "request"} header '${header.name}' in endpoint '${endpointName}'`,
          module: logicalModulePath(info.path),
          range: header.range,
        });
      }
      seen.add(normalized);
      if (!isHeaderOrQueryType(header.type)) {
        diagnostics.push({
          code: "DSL6008",
          severity: "error",
          message: `header '${header.name}' must use a scalar, enum, scalar alias, or list of scalar values`,
          module: logicalModulePath(info.path),
          range: header.type.range ?? header.range,
        });
      }
    }
  };

  const readPathPlaceholders = (
    path: string
  ): { names: string[]; error?: string } => {
    const names: string[] = [];
    for (let index = 0; index < path.length; index++) {
      const character = path[index];
      if (character === "{") {
        const end = path.indexOf("}", index + 1);
        if (end < 0) {
          return { names, error: "unclosed '{' in endpoint path" };
        }
        const name = path.slice(index + 1, end);
        if (!/^[_a-zA-Z][\w_]*$/.test(name)) {
          return { names, error: `invalid path placeholder '{${name}}'` };
        }
        names.push(name);
        index = end;
      } else if (character === "}") {
        return { names, error: "unmatched '}' in endpoint path" };
      }
    }
    return { names };
  };

  const normalizedRouteShape = (path: string): string =>
    path.replace(/\{[^{}]*\}/g, "{}");

  for (const declaration of info.ir.declarations) {
    if (declaration.kind === "service") {
      const operationNames = new Set<string>();
      for (const operation of declaration.operations) {
        if (operationNames.has(operation.name)) {
          diagnostics.push({
            code: "DSL5002",
            severity: "error",
            message: `service '${declaration.name}' declares operation '${operation.name}' more than once`,
            module: logicalModulePath(info.path),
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
              module: logicalModulePath(info.path),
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
              module: logicalModulePath(info.path),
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
              module: logicalModulePath(info.path),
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
              module: logicalModulePath(info.path),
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
            module: logicalModulePath(info.path),
            range: declaration.range,
          });
        }
        break;
      }
      case "typeAlias": {
        let targetRef = declaration.target;
        let target = resolvedTypes.get(targetRef);
        while (
          target?.kind === "builtin" &&
          target.name === "nullable" &&
          targetRef.args.length === 1
        ) {
          targetRef = targetRef.args[0];
          target = resolvedTypes.get(targetRef);
        }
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
            module: logicalModulePath(info.path),
            range: declaration.range,
          });
        }
        break;
      }
    }
  }

  for (const endpoint of info.ir.endpoints ?? []) {
    for (const reference of endpointTypeReferences(endpoint)) {
      checkBuiltinUsage(reference);
    }

    if (!endpoint.path.startsWith("/") || /[\s?#]/.test(endpoint.path)) {
      diagnostics.push({
        code: "DSL6001",
        severity: "error",
        message: `endpoint '${endpoint.name}' path '${endpoint.path}' must start with '/' and contain no whitespace, '?' or '#'`,
        module: logicalModulePath(info.path),
        range: endpoint.range,
      });
    }
    const placeholderResult = readPathPlaceholders(endpoint.path);
    if (placeholderResult.error) {
      diagnostics.push({
        code: "DSL6001",
        severity: "error",
        message: `endpoint '${endpoint.name}': ${placeholderResult.error}`,
        module: logicalModulePath(info.path),
        range: endpoint.range,
      });
    }
    const placeholderNames = new Set<string>();
    for (const name of placeholderResult.names) {
      if (placeholderNames.has(name)) {
        diagnostics.push({
          code: "DSL6001",
          severity: "error",
          message: `endpoint '${endpoint.name}' repeats path placeholder '{${name}}'; declare each placeholder once`,
          module: logicalModulePath(info.path),
          range: endpoint.range,
        });
      }
      placeholderNames.add(name);
    }

    const pathNames = new Set<string>();
    for (const parameter of endpoint.request.path) {
      if (pathNames.has(parameter.name)) {
        diagnostics.push({
          code: "DSL6004",
          severity: "error",
          message: `endpoint '${endpoint.name}' declares path parameter '${parameter.name}' more than once`,
          module: logicalModulePath(info.path),
          range: parameter.range,
        });
      }
      pathNames.add(parameter.name);
      if (!isTransportScalar(parameter.type)) {
        diagnostics.push({
          code: "DSL6005",
          severity: "error",
          message: `path parameter '${parameter.name}' must use a URL-serializable scalar, enum, or scalar alias`,
          module: logicalModulePath(info.path),
          range: parameter.type.range ?? parameter.range,
        });
      }
    }
    for (const name of placeholderNames) {
      if (!pathNames.has(name)) {
        diagnostics.push({
          code: "DSL6002",
          severity: "error",
          message: `path placeholder '{${name}}' in endpoint '${endpoint.name}' is missing from request.path`,
          module: logicalModulePath(info.path),
          range: endpoint.range,
        });
      }
    }
    for (const name of pathNames) {
      if (!placeholderNames.has(name)) {
        diagnostics.push({
          code: "DSL6003",
          severity: "error",
          message: `request.path parameter '${name}' does not appear in endpoint '${endpoint.name}' path '${endpoint.path}'`,
          module: logicalModulePath(info.path),
          range: endpoint.request.path.find(parameter => parameter.name === name)?.range
            ?? endpoint.request.range,
        });
      }
    }

    const queryNames = new Set<string>();
    for (const parameter of endpoint.request.query) {
      if (queryNames.has(parameter.name)) {
        diagnostics.push({
          code: "DSL6004",
          severity: "error",
          message: `endpoint '${endpoint.name}' declares query parameter '${parameter.name}' more than once`,
          module: logicalModulePath(info.path),
          range: parameter.range,
        });
      }
      queryNames.add(parameter.name);
      if (!isHeaderOrQueryType(parameter.type)) {
        diagnostics.push({
          code: "DSL6006",
          severity: "error",
          message: `query parameter '${parameter.name}' must use a URL-serializable scalar, enum, alias, or list of scalar values`,
          module: logicalModulePath(info.path),
          range: parameter.type.range ?? parameter.range,
        });
      }
    }
    validateHeaderSet(endpoint.request.headers, false, endpoint.name);
    const cookieNames = new Set<string>();
    for (const parameter of endpoint.request.cookies ?? []) {
      if (cookieNames.has(parameter.name)) {
        diagnostics.push({
          code: "DSL6019",
          severity: "error",
          message: `endpoint '${endpoint.name}' declares cookie parameter '${parameter.name}' more than once`,
          module: logicalModulePath(info.path),
          range: parameter.range,
        });
      }
      cookieNames.add(parameter.name);
      if (!headerNamePattern.test(parameter.name)) {
        diagnostics.push({
          code: "DSL6022",
          severity: "error",
          message: `invalid cookie name '${parameter.name}' in endpoint '${endpoint.name}': cookie names must be non-empty HTTP tokens`,
          module: logicalModulePath(info.path),
          range: parameter.range,
        });
      }
      if (!isHeaderOrQueryType(parameter.type)) {
        diagnostics.push({
          code: "DSL6020",
          severity: "error",
          message: `cookie parameter '${parameter.name}' must use a scalar, enum, scalar alias, or list of scalar values`,
          module: logicalModulePath(info.path),
          range: parameter.type.range ?? parameter.range,
        });
      }
    }
    const requestContentType = endpoint.request.contentType;
    if (
      requestContentType !== undefined &&
      !mediaTypePattern.test(requestContentType.trim())
    ) {
      diagnostics.push({
        code: "DSL6010",
        severity: "error",
        message: `request of endpoint '${endpoint.name}' has invalid content-type '${requestContentType}'`,
        module: logicalModulePath(info.path),
        range: endpoint.request.range ?? endpoint.range,
      });
    }
    if (
      (requestContentType !== undefined) !== (endpoint.request.body !== undefined)
    ) {
      diagnostics.push({
        code: "DSL6011",
        severity: "error",
        message: `request of endpoint '${endpoint.name}' must declare both content-type and body, or neither`,
        module: logicalModulePath(info.path),
        range: endpoint.request.range ?? endpoint.range,
      });
    }

    const responseNames = new Set<string>();
    const responseKeys = new Set<string>();
    for (const response of endpoint.responses) {
      const statusCode = response.statusCode;
      const validStatusCode =
        typeof statusCode === "number"
          ? Number.isInteger(statusCode) && statusCode >= 100 && statusCode <= 599
          : /^[1-5]XX$/.test(statusCode);
      if (!validStatusCode) {
        diagnostics.push({
          code: typeof statusCode === "number" ? "DSL6009" : "DSL6021",
          severity: "error",
          message: `response '${response.name}' in endpoint '${endpoint.name}' has invalid HTTP status code ${String(statusCode)}`,
          module: logicalModulePath(info.path),
          range: response.range,
        });
      }
      const contentType = response.contentType;
      if (contentType !== undefined && !mediaTypePattern.test(contentType.trim())) {
        diagnostics.push({
          code: "DSL6010",
          severity: "error",
          message: `response '${response.name}' has invalid content-type '${contentType}'`,
          module: logicalModulePath(info.path),
          range: response.range,
        });
      }
      if ((contentType !== undefined) !== (response.body !== undefined)) {
        diagnostics.push({
          code: "DSL6011",
          severity: "error",
          message: `response '${response.name}' in endpoint '${endpoint.name}' must declare both content-type and body, or neither`,
          module: logicalModulePath(info.path),
          range: response.range,
        });
      }
      if (responseNames.has(response.name)) {
        diagnostics.push({
          code: "DSL6013",
          severity: "error",
          message: `endpoint '${endpoint.name}' declares response '${response.name}' more than once`,
          module: logicalModulePath(info.path),
          range: response.range,
        });
      }
      responseNames.add(response.name);
      const responseKey = `${response.statusCode}|${(contentType ?? "").trim().toLowerCase()}`;
      if (responseKeys.has(responseKey)) {
        diagnostics.push({
          code: "DSL6012",
          severity: "error",
          message: `endpoint '${endpoint.name}' has duplicate response key status ${response.statusCode}, content-type '${contentType ?? "<none>"}'`,
          module: logicalModulePath(info.path),
          range: response.range,
        });
      }
      responseKeys.add(responseKey);
      validateHeaderSet(response.headers, true, endpoint.name);
    }
  }

  for (const api of info.ir.apis ?? []) {
    if (api.endpointRefs.length === 0) {
      diagnostics.push({
        code: "DSL6016",
        severity: "error",
        message: `api '${api.name}' must list at least one endpoint`,
        module: logicalModulePath(info.path),
        range: api.range,
      });
    }
    const seenTargets = new Set<string>();
    const endpoints: EndpointInfo[] = [];
    for (const reference of api.endpointRefs) {
      const target = resolveEndpointReference(
        info,
        reference.name,
        reference.targetId,
        endpointsById
      );
      if (!target) {
        diagnostics.push({
          code: "DSL6014",
          severity: "error",
          message: `api '${api.name}' references unknown endpoint '${reference.name}'`,
          module: logicalModulePath(info.path),
          range: reference.range ?? api.range,
        });
        continue;
      }
      if (target.module.boundary !== info.boundary) {
        diagnostics.push({
          code: "DSL6018",
          severity: "error",
          message: `api '${api.name}' in boundary '${info.boundary}' cannot reference endpoint '${target.name}' from boundary '${target.module.boundary}'`,
          module: logicalModulePath(info.path),
          range: reference.range ?? api.range,
        });
        continue;
      }
      if (seenTargets.has(target.id)) {
        diagnostics.push({
          code: "DSL6015",
          severity: "error",
          message: `api '${api.name}' lists endpoint '${target.name}' more than once`,
          module: logicalModulePath(info.path),
          range: reference.range ?? api.range,
        });
        continue;
      }
      seenTargets.add(target.id);
      endpoints.push(target);
    }
    const routes = new Map<string, EndpointInfo>();
    for (const endpoint of endpoints) {
      const declaration = endpoint.declaration;
      const route = `${declaration.method} ${normalizedRouteShape(declaration.path)}`;
      const existing = routes.get(route);
      if (existing) {
        diagnostics.push({
          code: "DSL6017",
          severity: "error",
          message: `api '${api.name}' has conflicting route ${declaration.method} ${declaration.path} from endpoints '${existing.name}' and '${endpoint.name}'`,
          module: logicalModulePath(info.path),
          range: api.range,
        });
      } else {
        routes.set(route, endpoint);
      }
    }
  }
}

export function computePublicByBoundary(
  modules: Iterable<ModuleInfo>,
  resolvedTypes?: ReadonlyMap<TypeExpressionIR, TypeResolution>,
  endpointsById?: ReadonlyMap<SymbolId, EndpointInfo>,
  boundaries: readonly DomainBoundaryIR[] = []
): Map<string, Set<SymbolInfo>> {
  const moduleList = [...modules];
  const symbols = moduleList.flatMap(module => [...module.symbols.values()]);
  const symbolsById = new Map(symbols.map(symbol => [symbol.declaration.id, symbol]));
  const apisById = new Map<string, { api: ApiIR; module: ModuleInfo }>();
  for (const module of moduleList) {
    for (const api of module.ir.apis ?? []) {
      apisById.set(api.id, { api, module });
    }
  }
  const boundariesByName = new Map(boundaries.map(boundary => [boundary.name, boundary]));
  const publicByBoundary = new Map<string, Set<SymbolInfo>>();
  for (const boundary of new Set(moduleList.map(module => module.boundary))) {
    const visible = new Set<SymbolInfo>();
    const stack: SymbolInfo[] = [];
    const exported = boundariesByName.get(boundary);
    if (exported) {
      for (const eventId of exported.exportedEvents ?? []) {
        const symbol = symbolsById.get(eventId);
        if (symbol && symbol.module.boundary === boundary) {
          stack.push(symbol);
        }
      }
      // APIs explicitly exported by the boundary are public entry points too.
      if (resolvedTypes && endpointsById) {
        const addApiTypeReference = (reference: TypeExpressionIR): void => {
          const resolution = resolvedTypes.get(reference);
          if (resolution?.kind === "symbol") {
            stack.push(resolution.symbol);
          }
          for (const argument of reference.args) {
            addApiTypeReference(argument);
          }
        };
        for (const apiId of exported.exportedApis ?? []) {
          const entry = apisById.get(apiId);
          if (!entry || entry.module.boundary !== boundary) {
            continue;
          }
          for (const reference of entry.api.endpointRefs) {
            const endpoint = resolveEndpointReference(
              entry.module,
              reference.name,
              reference.targetId,
              endpointsById
            );
            if (!endpoint || endpoint.module.boundary !== boundary) {
              continue;
            }
            for (const typeReference of endpointTypeReferences(endpoint.declaration)) {
              addApiTypeReference(typeReference);
            }
          }
        }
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
          message: `type '${logicalModulePath(target.module.path)}#${target.name}' is not accessible from boundary '${module.boundary}': it is not reachable from any exported event or API of boundary '${target.module.boundary}'`,
          module: logicalModulePath(module.path),
          range: binding.range,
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
            message: `type '${logicalModulePath(target.module.path)}#${target.name}' is not accessible from boundary '${module.boundary}': it is not reachable from any exported event or API of boundary '${target.module.boundary}'`,
            module: logicalModulePath(module.path),
            range: ref.range,
          });
        }
      }
    }
  }
  return diagnostics;
}

export function buildProjectAnalysis(
  states: ReadonlyMap<string, ModuleAnalysisState>,
  boundaries: readonly DomainBoundaryIR[] = []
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
  const endpointsById = new Map<SymbolId, EndpointInfo>();
  for (const moduleInfo of modules.values()) {
    for (const endpoint of moduleInfo.endpoints.values()) {
      endpointsById.set(endpoint.id, endpoint);
    }
  }
  const publicByBoundary = computePublicByBoundary(
    modules.values(),
    resolvedTypes,
    endpointsById,
    boundaries
  );
  const rawDiagnostics = sorted.flatMap(([, state]) => state.diagnostics);
  rawDiagnostics.push(
    ...computeVisibilityDiagnostics(sorted.map(([, state]) => state), publicByBoundary)
  );
  const diagnostics = rawDiagnostics;
  diagnostics.sort((a, b) => {
    return (
      a.module.localeCompare(b.module) ||
      (a.range?.start.line ?? 0) - (b.range?.start.line ?? 0) ||
      (a.range?.start.character ?? 0) - (b.range?.start.character ?? 0) ||
      a.code.localeCompare(b.code)
    );
  });
  return { modules, symbols, boundaries, publicByBoundary, resolvedTypes, diagnostics };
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
  const endpointsById = new Map<SymbolId, EndpointInfo>();
  for (const state of states.values()) {
    for (const symbol of state.info.symbols.values()) {
      symbolsById.set(symbol.declaration.id, symbol);
    }
    for (const endpoint of state.info.endpoints.values()) {
      endpointsById.set(endpoint.id, endpoint);
    }
  }
  for (const state of states.values()) {
    analyzeModuleReferences(state, symbolsById);
    validateModule(state, endpointsById);
  }
  return buildProjectAnalysis(states, program.boundaries ?? []);
}

export function publicNamesByBoundary(analysis: ProjectAnalysis): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const [boundary, symbols] of analysis.publicByBoundary) {
    result[boundary] = [...symbols]
      .filter(symbol => symbol.module.boundary === boundary)
      .map(symbol => `${symbol.module.path.replace(/\.(?:domain|api)$/, "")}.${symbol.name}`)
      .sort();
  }
  return result;
}
