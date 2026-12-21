import type { GeneratedFile } from "../codegen-sdk.js";
import {
  endpointTypeReferences,
  logicalModulePath,
  resolveEndpointReference,
  type EndpointInfo,
  type ModuleInfo,
  type ProjectAnalysis,
  type SpikeDiagnostic,
  type SymbolInfo,
} from "../ir/analyze.js";
import type { ApiIR, DeclarationIR, TypeExpressionIR } from "../ir/types.js";

export type ArchitectureDependencyKind =
  | "field"
  | "variantPayload"
  | "aliasTarget"
  | "operationParam"
  | "operationResult"
  | "operationError"
  | "endpointPath"
  | "endpointQuery"
  | "endpointHeader"
  | "endpointCookie"
  | "requestBody"
  | "responseBody"
  | "responseHeader";

export interface ArchitectureSummary {
  readonly boundaryCount: number;
  readonly moduleCount: number;
  readonly declarationCount: number;
  readonly typeCount: number;
  readonly endpointCount: number;
  readonly apiCount: number;
  readonly exportedApiCount: number;
  readonly exportedEventCount: number;
  readonly dependencyCount: number;
  readonly crossBoundaryDependencyCount: number;
  readonly diagnosticCount: number;
  readonly signalCount: number;
}

export interface ArchitectureBoundaryReport {
  readonly name: string;
  readonly modules: readonly string[];
  readonly exportedEvents: readonly string[];
  readonly exportedApis: readonly string[];
  readonly publicTypes: readonly string[];
  readonly internalTypes: readonly string[];
}

export interface ArchitectureDeclarationReport {
  readonly id: string;
  readonly name: string;
  readonly kind: DeclarationIR["kind"];
  readonly module: string;
  readonly boundary: string;
  readonly public: boolean;
  readonly inbound: number;
  readonly outbound: number;
}

export interface ArchitectureDependency {
  readonly from: string;
  readonly to: string;
  readonly fromBoundary: string;
  readonly toBoundary: string;
  readonly kind: ArchitectureDependencyKind;
  readonly location: string;
}

export interface ArchitectureBoundaryEdge {
  readonly from: string;
  readonly to: string;
  readonly referenceCount: number;
  readonly viaEvents: readonly string[];
  readonly viaApis: readonly string[];
}

export interface ArchitectureEndpointReport {
  readonly id: string;
  readonly name: string;
  readonly method: string;
  readonly path: string;
  readonly operationId: string;
}

export interface ArchitectureSecurityFilterReport {
  readonly schemeName: string;
  readonly endpointIds: readonly string[];
  readonly scopes: readonly string[];
  readonly accessToken?: { readonly format: "jwt" | "opaque" };
}

export interface ArchitectureApiReport {
  readonly id: string;
  readonly name: string;
  readonly boundary: string;
  readonly module: string;
  readonly exported: boolean;
  readonly endpoints: readonly ArchitectureEndpointReport[];
  readonly securitySchemeNames: readonly string[];
  readonly securityFilters: readonly ArchitectureSecurityFilterReport[];
}

export interface ArchitectureEventReport {
  readonly id: string;
  readonly name: string;
  readonly boundary: string;
  readonly module: string;
  readonly exported: boolean;
  readonly description?: string;
}

export type ArchitectureSignalKind =
  | "boundary-cycle"
  | "unexported-api"
  | "duplicate-declaration-name"
  | "duplicate-api-name";

export interface ArchitectureSignal {
  readonly kind: ArchitectureSignalKind;
  readonly message: string;
  readonly details: Readonly<Record<string, unknown>>;
}

export interface ArchitectureDiagnosticReport {
  readonly code: string;
  readonly severity: SpikeDiagnostic["severity"];
  readonly module: string;
  readonly message: string;
}

export interface ArchitectureReport {
  readonly formatVersion: 1;
  readonly summary: ArchitectureSummary;
  readonly boundaries: readonly ArchitectureBoundaryReport[];
  readonly declarations: readonly ArchitectureDeclarationReport[];
  readonly dependencies: readonly ArchitectureDependency[];
  readonly boundaryEdges: readonly ArchitectureBoundaryEdge[];
  readonly apis: readonly ArchitectureApiReport[];
  readonly events: readonly ArchitectureEventReport[];
  readonly signals: readonly ArchitectureSignal[];
  readonly diagnostics: readonly ArchitectureDiagnosticReport[];
}

export interface GeneratedArchitectureReport {
  readonly report: ArchitectureReport;
  /** `architecture.json` and `architecture.md`, relative to an output directory. */
  readonly files: readonly GeneratedFile[];
}

interface DeclarationEntry {
  readonly declaration: DeclarationIR;
  readonly module: ModuleInfo;
}

interface ExposureSource {
  readonly events: Set<string>;
  readonly apis: Set<string>;
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function logicalSymbolId(id: string): string {
  return id.replace(/\.(?:domain|api)(?=#)/, "");
}

function collectResolvedSymbols(
  expression: TypeExpressionIR,
  analysis: ProjectAnalysis,
  result: SymbolInfo[]
): void {
  const resolution = analysis.resolvedTypes.get(expression);
  if (resolution?.kind === "symbol") {
    result.push(resolution.symbol);
  }
  for (const argument of expression.args) {
    collectResolvedSymbols(argument, analysis, result);
  }
}

function sortStrings(values: Iterable<string>): string[] {
  return [...values].sort(compareStrings);
}

function collectDependencies(analysis: ProjectAnalysis): ArchitectureDependency[] {
  const dependencies = new Map<string, ArchitectureDependency>();
  const addReferences = (
    from: string,
    sourceModule: ModuleInfo,
    expression: TypeExpressionIR,
    kind: ArchitectureDependencyKind,
    location: string
  ): void => {
    const targets: SymbolInfo[] = [];
    collectResolvedSymbols(expression, analysis, targets);
    for (const target of targets) {
      const to = logicalSymbolId(target.id);
      const key = `${from}\u0000${to}\u0000${kind}\u0000${location}`;
      if (dependencies.has(key)) continue;
      dependencies.set(key, {
        from,
        to,
        fromBoundary: sourceModule.boundary,
        toBoundary: target.module.boundary,
        kind,
        location,
      });
    }
  };

  for (const module of analysis.modules.values()) {
    for (const declaration of module.ir.declarations) {
      const from = logicalSymbolId(declaration.id);
      switch (declaration.kind) {
        case "model":
        case "error":
        case "event":
          for (const field of declaration.fields) {
            addReferences(from, module, field.type, "field", `field:${field.name}`);
          }
          break;
        case "union":
          for (const variant of declaration.variants) {
            if (variant.payload) {
              addReferences(
                from,
                module,
                variant.payload,
                "variantPayload",
                `variant:${variant.name}`
              );
            }
          }
          break;
        case "typeAlias":
          addReferences(from, module, declaration.target, "aliasTarget", "target");
          break;
        case "service":
          for (const operation of declaration.operations) {
            for (const parameter of operation.params) {
              addReferences(
                from,
                module,
                parameter.type,
                "operationParam",
                `operation:${operation.name}.param:${parameter.name}`
              );
            }
            addReferences(
              from,
              module,
              operation.result,
              "operationResult",
              `operation:${operation.name}.result`
            );
            operation.errors.forEach((errorReference, index) => {
              addReferences(
                from,
                module,
                errorReference,
                "operationError",
                `operation:${operation.name}.error:${index}`
              );
            });
          }
          break;
        case "enum":
          break;
      }
    }

    for (const endpoint of module.endpoints.values()) {
      const from = logicalSymbolId(endpoint.id);
      const declaration = endpoint.declaration;
      for (const parameter of declaration.request.path) {
        addReferences(
          from,
          module,
          parameter.type,
          "endpointPath",
          `request.path:${parameter.name}`
        );
      }
      for (const parameter of declaration.request.query) {
        addReferences(
          from,
          module,
          parameter.type,
          "endpointQuery",
          `request.query:${parameter.name}`
        );
      }
      for (const header of declaration.request.headers) {
        addReferences(
          from,
          module,
          header.type,
          "endpointHeader",
          `request.header:${header.name}`
        );
      }
      for (const parameter of declaration.request.cookies ?? []) {
        addReferences(
          from,
          module,
          parameter.type,
          "endpointCookie",
          `request.cookie:${parameter.name}`
        );
      }
      if (declaration.request.body) {
        addReferences(from, module, declaration.request.body, "requestBody", "request.body");
      }
      for (const response of declaration.responses) {
        for (const header of response.headers) {
          addReferences(
            from,
            module,
            header.type,
            "responseHeader",
            `response:${response.name}.header:${header.name}`
          );
        }
        if (response.body) {
          addReferences(
            from,
            module,
            response.body,
            "responseBody",
            `response:${response.name}.body`
          );
        }
      }
    }
  }

  return [...dependencies.values()].sort((left, right) => {
    return (
      compareStrings(left.from, right.from) ||
      compareStrings(left.to, right.to) ||
      compareStrings(left.kind, right.kind) ||
      compareStrings(left.location, right.location)
    );
  });
}

function collectEndpoints(analysis: ProjectAnalysis): Map<string, EndpointInfo> {
  const endpoints = new Map<string, EndpointInfo>();
  for (const module of analysis.modules.values()) {
    for (const endpoint of module.endpoints.values()) {
      endpoints.set(endpoint.id, endpoint);
    }
  }
  return endpoints;
}

function collectApis(
  analysis: ProjectAnalysis
): Map<string, { api: ApiIR; module: ModuleInfo }> {
  const apis = new Map<string, { api: ApiIR; module: ModuleInfo }>();
  for (const module of analysis.modules.values()) {
    for (const api of module.ir.apis ?? []) {
      apis.set(api.id, { api, module });
    }
  }
  return apis;
}

function collectExposure(analysis: ProjectAnalysis): Map<string, Map<string, ExposureSource>> {
  const result = new Map<string, Map<string, ExposureSource>>();
  const symbolsById = new Map(analysis.symbols.map(symbol => [symbol.id, symbol]));
  const endpointsById = collectEndpoints(analysis);
  const apisById = collectApis(analysis);

  const addClosure = (
    boundaryName: string,
    seeds: readonly SymbolInfo[],
    kind: "events" | "apis",
    source: string
  ): void => {
    const bySymbol = result.get(boundaryName)!;
    const seen = new Set<SymbolInfo>();
    const stack = [...seeds];
    while (stack.length > 0) {
      const symbol = stack.pop()!;
      if (seen.has(symbol)) continue;
      seen.add(symbol);
      if (symbol.module.boundary === boundaryName) {
        const id = logicalSymbolId(symbol.id);
        const sources = bySymbol.get(id) ?? { events: new Set<string>(), apis: new Set<string>() };
        sources[kind].add(source);
        bySymbol.set(id, sources);
      }
      for (const next of symbol.outgoing) {
        stack.push(next);
      }
    }
  };

  for (const boundary of analysis.boundaries) {
    result.set(boundary.name, new Map<string, ExposureSource>());
    for (const eventId of boundary.exportedEvents ?? []) {
      const symbol = symbolsById.get(eventId);
      if (symbol) {
        addClosure(boundary.name, [symbol], "events", logicalSymbolId(eventId));
      }
    }
    for (const apiId of boundary.exportedApis ?? []) {
      const entry = apisById.get(apiId);
      if (!entry) continue;
      const seeds: SymbolInfo[] = [];
      for (const reference of entry.api.endpointRefs) {
        const endpoint = resolveEndpointReference(
          entry.module,
          reference.name,
          reference.targetId,
          endpointsById
        );
        if (!endpoint || endpoint.module.boundary !== boundary.name) continue;
        for (const referenceType of endpointTypeReferences(endpoint.declaration)) {
          collectResolvedSymbols(referenceType, analysis, seeds);
        }
      }
      addClosure(boundary.name, seeds, "apis", logicalSymbolId(apiId));
    }
  }
  return result;
}

function collectBoundaryEdges(
  dependencies: readonly ArchitectureDependency[],
  exposure: Map<string, Map<string, ExposureSource>>
): ArchitectureBoundaryEdge[] {
  const edges = new Map<
    string,
    {
      from: string;
      to: string;
      count: number;
      viaEvents: Set<string>;
      viaApis: Set<string>;
    }
  >();
  for (const dependency of dependencies) {
    if (dependency.fromBoundary === dependency.toBoundary) continue;
    const key = `${dependency.fromBoundary}\u0000${dependency.toBoundary}`;
    let edge = edges.get(key);
    if (!edge) {
      edge = {
        from: dependency.fromBoundary,
        to: dependency.toBoundary,
        count: 0,
        viaEvents: new Set<string>(),
        viaApis: new Set<string>(),
      };
      edges.set(key, edge);
    }
    edge.count++;
    const source = exposure.get(dependency.toBoundary)?.get(dependency.to);
    for (const eventId of source?.events ?? []) edge.viaEvents.add(eventId);
    for (const apiId of source?.apis ?? []) edge.viaApis.add(apiId);
  }
  return [...edges.values()]
    .map(edge => ({
      from: edge.from,
      to: edge.to,
      referenceCount: edge.count,
      viaEvents: sortStrings(edge.viaEvents),
      viaApis: sortStrings(edge.viaApis),
    }))
    .sort(
      (left, right) => compareStrings(left.from, right.from) || compareStrings(left.to, right.to)
    );
}

function boundaryCycles(boundaryNames: readonly string[], edges: readonly ArchitectureBoundaryEdge[]): string[][] {
  const adjacency = new Map<string, string[]>();
  for (const name of boundaryNames) adjacency.set(name, []);
  for (const edge of edges) {
    if (!adjacency.has(edge.from)) adjacency.set(edge.from, []);
    if (!adjacency.has(edge.to)) adjacency.set(edge.to, []);
    adjacency.get(edge.from)!.push(edge.to);
  }
  const visited = new Set<string>();
  const order: string[] = [];
  const visit = (node: string): void => {
    if (visited.has(node)) return;
    visited.add(node);
    for (const next of adjacency.get(node) ?? []) visit(next);
    order.push(node);
  };
  for (const node of sortStrings(adjacency.keys())) visit(node);

  const reversed = new Map<string, string[]>();
  for (const node of adjacency.keys()) reversed.set(node, []);
  for (const [from, targets] of adjacency) {
    for (const to of targets) reversed.get(to)!.push(from);
  }
  const assigned = new Set<string>();
  const cycles: string[][] = [];
  const visitReversed = (node: string, component: string[]): void => {
    if (assigned.has(node)) return;
    assigned.add(node);
    component.push(node);
    for (const previous of reversed.get(node) ?? []) visitReversed(previous, component);
  };
  for (const node of [...order].reverse()) {
    if (assigned.has(node)) continue;
    const component: string[] = [];
    visitReversed(node, component);
    if (component.length > 1) {
      cycles.push(sortStrings(component));
    }
  }
  return cycles.sort((left, right) => compareStrings(left.join(","), right.join(",")));
}

function buildReport(analysis: ProjectAnalysis): ArchitectureReport {
  const dependencies = collectDependencies(analysis);
  const exposure = collectExposure(analysis);
  const boundaryEdges = collectBoundaryEdges(dependencies, exposure);
  const endpointsById = collectEndpoints(analysis);
  const apisById = collectApis(analysis);
  const exportedEventIds = new Set(
    analysis.boundaries.flatMap(boundary => boundary.exportedEvents ?? [])
  );
  const exportedApiIds = new Set(
    analysis.boundaries.flatMap(boundary => boundary.exportedApis ?? [])
  );

  const inbound = new Map<string, number>();
  const outbound = new Map<string, number>();
  for (const dependency of dependencies) {
    inbound.set(dependency.to, (inbound.get(dependency.to) ?? 0) + 1);
    outbound.set(dependency.from, (outbound.get(dependency.from) ?? 0) + 1);
  }

  const declarationEntries: DeclarationEntry[] = [];
  for (const module of analysis.modules.values()) {
    for (const declaration of module.ir.declarations) {
      declarationEntries.push({ declaration, module });
    }
  }
  const declarations: ArchitectureDeclarationReport[] = declarationEntries
    .map(({ declaration, module }) => {
      const id = logicalSymbolId(declaration.id);
      const symbol =
        declaration.kind === "service" ? undefined : module.symbols.get(declaration.name);
      const isPublic =
        symbol !== undefined &&
        (analysis.publicByBoundary.get(module.boundary)?.has(symbol) ?? false);
      return {
        id,
        name: declaration.name,
        kind: declaration.kind,
        module: logicalModulePath(module.path),
        boundary: module.boundary,
        public: isPublic,
        inbound: inbound.get(id) ?? 0,
        outbound: outbound.get(id) ?? 0,
      };
    })
    .sort((left, right) => compareStrings(left.id, right.id));

  const boundaryNames = sortStrings(
    new Set([
      ...[...analysis.modules.values()].map(module => module.boundary),
      ...analysis.boundaries.map(boundary => boundary.name),
    ])
  );

  const boundaries: ArchitectureBoundaryReport[] = boundaryNames.map(name => {
    const boundary = analysis.boundaries.find(candidate => candidate.name === name);
    const publicSet = analysis.publicByBoundary.get(name) ?? new Set<SymbolInfo>();
    const symbols = analysis.symbols.filter(symbol => symbol.module.boundary === name);
    return {
      name,
      modules: sortStrings(
        [...analysis.modules.values()]
          .filter(module => module.boundary === name)
          .map(module => logicalModulePath(module.path))
      ),
      exportedEvents: sortStrings((boundary?.exportedEvents ?? []).map(logicalSymbolId)),
      exportedApis: sortStrings((boundary?.exportedApis ?? []).map(logicalSymbolId)),
      publicTypes: sortStrings(
        symbols.filter(symbol => publicSet.has(symbol)).map(symbol => logicalSymbolId(symbol.id))
      ),
      internalTypes: sortStrings(
        symbols.filter(symbol => !publicSet.has(symbol)).map(symbol => logicalSymbolId(symbol.id))
      ),
    };
  });

  const apis: ArchitectureApiReport[] = [...apisById.values()]
    .map(({ api, module }) => {
      const endpoints: ArchitectureEndpointReport[] = [];
      for (const reference of api.endpointRefs) {
        const endpoint = resolveEndpointReference(
          module,
          reference.name,
          reference.targetId,
          endpointsById
        );
        if (!endpoint) continue;
        endpoints.push({
          id: logicalSymbolId(endpoint.id),
          name: endpoint.name,
          method: endpoint.declaration.method,
          path: endpoint.declaration.path,
          operationId: endpoint.declaration.operationId ?? endpoint.name,
        });
      }
      endpoints.sort((left, right) => compareStrings(left.id, right.id));
      return {
        id: logicalSymbolId(api.id),
        name: api.name,
        boundary: module.boundary,
        module: logicalModulePath(module.path),
        exported: exportedApiIds.has(api.id),
        endpoints,
        securitySchemeNames: sortStrings(
          (api.securitySchemes ?? []).map(scheme => scheme.name)
        ),
        securityFilters: (api.securityFilters ?? [])
          .map(filter => ({
            schemeName: filter.schemeName,
            endpointIds: sortStrings(filter.endpointIds.map(logicalSymbolId)),
            scopes: sortStrings(filter.scopes),
            ...(filter.accessToken !== undefined
              ? { accessToken: { ...filter.accessToken } }
              : {}),
          }))
          .sort(
            (left, right) =>
              compareStrings(left.schemeName, right.schemeName) ||
              compareStrings(left.endpointIds.join("\u0000"), right.endpointIds.join("\u0000")) ||
              compareStrings(left.scopes.join("\u0000"), right.scopes.join("\u0000")) ||
              compareStrings(left.accessToken?.format ?? "", right.accessToken?.format ?? "")
          ),
      };
    })
    .sort((left, right) => compareStrings(left.id, right.id));

  const events: ArchitectureEventReport[] = declarationEntries
    .filter(
      (entry): entry is DeclarationEntry & { declaration: Extract<DeclarationIR, { kind: "event" }> } =>
        entry.declaration.kind === "event"
    )
    .map(({ declaration, module }) => ({
      id: logicalSymbolId(declaration.id),
      name: declaration.name,
      boundary: module.boundary,
      module: logicalModulePath(module.path),
      exported: exportedEventIds.has(declaration.id),
      ...(declaration.description !== undefined ? { description: declaration.description } : {}),
    }))
    .sort((left, right) => compareStrings(left.id, right.id));

  const signals: ArchitectureSignal[] = [];
  for (const component of boundaryCycles(boundaryNames, boundaryEdges)) {
    signals.push({
      kind: "boundary-cycle",
      message: `Boundary dependency cycle involves: ${component.join(", ")}`,
      details: { boundaries: component },
    });
  }
  for (const api of apis) {
    if (!api.exported) {
      signals.push({
        kind: "unexported-api",
        message: `API '${api.name}' is declared in boundary '${api.boundary}' but is not exported`,
        details: { api: api.id, boundary: api.boundary },
      });
    }
  }
  const apisByName = new Map<string, { ids: string[]; modules: Set<string> }>();
  for (const api of apis) {
    const group = apisByName.get(api.name) ?? { ids: [], modules: new Set<string>() };
    group.ids.push(api.id);
    group.modules.add(api.module);
    apisByName.set(api.name, group);
  }
  for (const [name, group] of [...apisByName.entries()].sort(([a], [b]) =>
    compareStrings(a, b)
  )) {
    if (group.ids.length > 1) {
      signals.push({
        kind: "duplicate-api-name",
        message: `API name '${name}' appears in multiple modules: ${sortStrings(group.modules).join(", ")}`,
        details: { name, apis: sortStrings(group.ids), modules: sortStrings(group.modules) },
      });
    }
  }
  const boundariesByName = new Map<string, Set<string>>();
  for (const declaration of declarations) {
    const names = boundariesByName.get(declaration.name) ?? new Set<string>();
    names.add(declaration.boundary);
    boundariesByName.set(declaration.name, names);
  }
  for (const [name, names] of [...boundariesByName.entries()].sort(([a], [b]) => compareStrings(a, b))) {
    if (names.size > 1) {
      signals.push({
        kind: "duplicate-declaration-name",
        message: `Declaration name '${name}' appears in multiple boundaries: ${sortStrings(names).join(", ")}`,
        details: { name, boundaries: sortStrings(names) },
      });
    }
  }
  signals.sort(
    (left, right) =>
      compareStrings(left.kind, right.kind) || compareStrings(left.message, right.message)
  );

  const diagnostics: ArchitectureDiagnosticReport[] = analysis.diagnostics.map(diagnostic => ({
    code: diagnostic.code,
    severity: diagnostic.severity,
    module: diagnostic.module,
    message: diagnostic.message,
  }));

  const exportedEvents = boundaries.flatMap(boundary => boundary.exportedEvents);
  const exportedApis = boundaries.flatMap(boundary => boundary.exportedApis);
  return {
    formatVersion: 1,
    summary: {
      boundaryCount: boundaries.length,
      moduleCount: analysis.modules.size,
      declarationCount: declarations.length,
      typeCount: analysis.symbols.length,
      endpointCount: endpointsById.size,
      apiCount: apis.length,
      exportedApiCount: new Set(exportedApis).size,
      exportedEventCount: new Set(exportedEvents).size,
      dependencyCount: dependencies.length,
      crossBoundaryDependencyCount: dependencies.filter(
        dependency => dependency.fromBoundary !== dependency.toBoundary
      ).length,
      diagnosticCount: diagnostics.length,
      signalCount: signals.length,
    },
    boundaries,
    declarations,
    dependencies,
    boundaryEdges,
    apis,
    events,
    signals,
    diagnostics,
  };
}

function markdownList(values: readonly string[]): string {
  return values.length === 0 ? "_none_" : values.map(value => `\`${value}\``).join(", ");
}

function renderMarkdown(report: ArchitectureReport): string {
  const lines: string[] = [
    "# Architecture report",
    "",
    "> Deterministic facts and heuristic signals from the TS builder IR.",
    "> Signals are review candidates, not automatic architecture decisions.",
    "",
    "## Summary",
    "",
    `- Boundaries: ${report.summary.boundaryCount}`,
    `- Modules: ${report.summary.moduleCount}`,
    `- Declarations: ${report.summary.declarationCount} (${report.summary.typeCount} type symbols)`,
    `- Endpoints: ${report.summary.endpointCount}`,
    `- APIs: ${report.summary.apiCount} (${report.summary.exportedApiCount} exported)`,
    `- Exported events: ${report.summary.exportedEventCount}`,
    `- Dependencies: ${report.summary.dependencyCount} (${report.summary.crossBoundaryDependencyCount} cross-boundary)`,
    `- Diagnostics: ${report.summary.diagnosticCount}`,
    `- Signals: ${report.summary.signalCount}`,
    "",
    "## Boundaries",
    "",
  ];

  for (const boundary of report.boundaries) {
    lines.push(`### ${boundary.name}`, "");
    lines.push(`- Modules: ${markdownList(boundary.modules)}`);
    lines.push(`- Exported APIs: ${markdownList(boundary.exportedApis)}`);
    lines.push(`- Exported events: ${markdownList(boundary.exportedEvents)}`);
    lines.push(`- Public types: ${markdownList(boundary.publicTypes)}`);
    lines.push(`- Internal types: ${markdownList(boundary.internalTypes)}`);
    lines.push("");
  }

  lines.push("## Boundary dependencies", "");
  if (report.boundaryEdges.length === 0) {
    lines.push("_none_");
  } else {
    lines.push("| From | To | References | Via events | Via APIs |");
    lines.push("|---|---|---:|---|---|");
    for (const edge of report.boundaryEdges) {
      lines.push(
        `| ${edge.from} | ${edge.to} | ${edge.referenceCount} | ${edge.viaEvents.join("<br>") || "—"} | ${edge.viaApis.join("<br>") || "—"} |`
      );
    }
  }
  lines.push("");

  lines.push("## APIs", "");
  if (report.apis.length === 0) {
    lines.push("_none_");
  }
  for (const api of report.apis) {
    lines.push(
      `### ${api.name} (${api.id})`,
      "",
      `- Boundary: ${api.boundary}`,
      `- Exported: ${api.exported ? "yes" : "no"}`,
      `- Security schemes: ${markdownList(api.securitySchemeNames)}`,
    );
    if (api.endpoints.length === 0) {
      lines.push("- Endpoints: _none_");
    } else {
      lines.push("- Endpoints:");
      for (const endpoint of api.endpoints) {
        lines.push(`  - ${endpoint.method} ${endpoint.path} — ${endpoint.operationId}`);
      }
    }
    if (api.securityFilters.length > 0) {
      lines.push("- Security filters:");
      for (const filter of api.securityFilters) {
        const scopes = filter.scopes.length > 0 ? filter.scopes.join(", ") : "no scopes";
        const token = filter.accessToken ? `; access token ${filter.accessToken.format}` : "";
        lines.push(`  - ${filter.schemeName} on ${filter.endpointIds.length} endpoint(s): ${scopes}${token}`);
      }
    }
    lines.push("");
  }

  lines.push("## Events", "");
  if (report.events.length === 0) {
    lines.push("_none_");
  }
  for (const event of report.events) {
    lines.push(`- \`${event.id}\` — exported: ${event.exported ? "yes" : "no"}${event.description ? ` — ${event.description}` : ""}`);
  }
  lines.push("");

  lines.push("## Signals", "");
  if (report.signals.length === 0) {
    lines.push("_none_");
  }
  for (const signal of report.signals) {
    lines.push(`- **[${signal.kind}]** ${signal.message}`);
  }
  lines.push("");

  lines.push("## Diagnostics", "");
  if (report.diagnostics.length === 0) {
    lines.push("_none_");
  }
  for (const diagnostic of report.diagnostics) {
    lines.push(`- \`${diagnostic.module}\` — ${diagnostic.code}: ${diagnostic.message}`);
  }
  lines.push("");

  return lines.join("\n");
}

/**
 * Build a deterministic architecture report from the analyzed program.
 * Returns machine-readable JSON and a human/agent-readable Markdown summary.
 */
export function generateArchitectureReport(
  analysis: ProjectAnalysis
): GeneratedArchitectureReport {
  const report = buildReport(analysis);
  return {
    report,
    files: [
      { path: "architecture.json", content: `${JSON.stringify(report, null, 2)}\n` },
      { path: "architecture.md", content: renderMarkdown(report) },
    ],
  };
}
