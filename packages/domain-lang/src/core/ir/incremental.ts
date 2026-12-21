import type { DomainBoundaryIR, DomainModuleIR, SourceRange } from "./types.js";
import {
  analyzeModuleReferences,
  bindModuleImports,
  buildProjectAnalysis,
  collectModuleDependencies,
  createModuleState,
  normalizeProjectPath,
  validateModule,
  type EndpointInfo,
  type ModuleAnalysisState,
  type ProjectAnalysis,
  type SpikeDiagnostic,
  type SymbolInfo,
} from "./analyze.js";

export interface IncrementalRunStats {
  readonly recomputed: readonly string[];
  readonly reused: readonly string[];
}

export interface IncrementalModuleSource {
  readonly module: DomainModuleIR;
  /** Optional change token, e.g. a hash of the source text/IR input. */
  readonly fingerprint?: string;
}

interface IncrementalState extends ModuleAnalysisState {
  readonly changeKey: unknown;
}

/**
 * Incremental semantic analysis over the neutral IR.
 *
 * A change to module A invalidates A and its transitive dependents, using the
 * union of the old and new dependency graph (imports plus direct targetId
 * references). Unchanged ModuleAnalysisState objects are reused. Local
 * validation rules come from ir/analyze.ts, the same functions used by the
 * full analyzer; only graph invalidation is incremental.
 */
export class IncrementalProjectAnalyzer {
  private states = new Map<string, IncrementalState>();
  private lastAnalysis?: ProjectAnalysis;
  private lastRunStats?: IncrementalRunStats;
  private lastBoundaryKey?: string;

  get lastRun(): IncrementalRunStats | undefined {
    return this.lastRunStats;
  }

  analyze(
    sources: readonly IncrementalModuleSource[],
    boundaries: readonly DomainBoundaryIR[] = []
  ): ProjectAnalysis {
    const boundaryKey = JSON.stringify(boundaries);
    const boundariesChanged =
      this.lastAnalysis !== undefined && this.lastBoundaryKey !== boundaryKey;
    const byPath = new Map<string, IncrementalModuleSource>();
    for (const source of sources) {
      const path = normalizeProjectPath(source.module.path);
      if (byPath.has(path)) {
        throw new Error(`Duplicate project path: ${path}`);
      }
      byPath.set(path, source);
    }

    const previousStates = this.states;
    const seeds = new Set<string>();
    const nextDependencyTargets = new Map<string, Set<string>>();

    for (const [path, source] of byPath) {
      const previous = previousStates.get(path);
      const changeKey = source.fingerprint ?? source.module;
      if (
        !previous ||
        previous.info.boundary !== source.module.boundary ||
        previous.changeKey !== changeKey
      ) {
        seeds.add(path);
      }
      nextDependencyTargets.set(
        path,
        collectModuleDependencies({ ...source.module, path })
      );
    }
    for (const path of previousStates.keys()) {
      if (!byPath.has(path)) {
        seeds.add(path);
      }
    }
    if (boundariesChanged) {
      for (const path of byPath.keys()) {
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
      addEdges(path, state.dependencyTargets);
    }
    for (const [path, targets] of nextDependencyTargets) {
      addEdges(path, targets);
    }

    const dirty = new Set<string>();
    const queue: string[] = [];
    for (const path of seeds) {
      if (byPath.has(path) && !dirty.has(path)) {
        dirty.add(path);
        queue.push(path);
      } else if (!byPath.has(path)) {
        queue.push(path);
      }
    }
    while (queue.length > 0) {
      const changed = queue.pop()!;
      for (const importer of reverse.get(changed) ?? []) {
        if (byPath.has(importer) && !dirty.has(importer)) {
          dirty.add(importer);
          queue.push(importer);
        }
      }
    }

    if (seeds.size === 0 && this.lastAnalysis) {
      this.lastRunStats = {
        recomputed: [],
        reused: [...byPath.keys()].sort(),
      };
      return this.lastAnalysis;
    }

    const nextStates = new Map<string, IncrementalState>();
    for (const [path, previous] of previousStates) {
      if (byPath.has(path) && !dirty.has(path)) {
        nextStates.set(path, previous);
      }
    }

    // Create every dirty module before binding imports so references between
    // two dirty modules resolve to the new symbols.
    for (const path of dirty) {
      const source = byPath.get(path);
      if (!source) {
        continue;
      }
      const state = createModuleState(source.module);
      nextStates.set(path, {
        ...state,
        changeKey: source.fingerprint ?? source.module,
      });
    }
    const symbolsById = new Map<string, SymbolInfo>();
    const endpointsById = new Map<string, EndpointInfo>();
    for (const state of nextStates.values()) {
      for (const symbol of state.info.symbols.values()) {
        symbolsById.set(symbol.declaration.id, symbol);
      }
      for (const endpoint of state.info.endpoints.values()) {
        endpointsById.set(endpoint.id, endpoint);
      }
    }
    for (const path of dirty) {
      const state = nextStates.get(path);
      if (!state) {
        continue;
      }
      bindModuleImports(state, nextStates);
      analyzeModuleReferences(state, symbolsById);
      validateModule(state, endpointsById);
    }

    const analysis = buildProjectAnalysis(
      new Map<string, ModuleAnalysisState>(nextStates),
      boundaries
    );
    this.states = nextStates;
    this.lastAnalysis = analysis;
    this.lastBoundaryKey = boundaryKey;
    const recomputed = [...dirty].filter(path => byPath.has(path)).sort();
    const recomputedSet = new Set(recomputed);
    this.lastRunStats = {
      recomputed,
      reused: [...byPath.keys()].filter(path => !recomputedSet.has(path)).sort(),
    };
    return analysis;
  }
}

/** Re-exported from the shared IR analyzer for compatibility. */
export type { SpikeDiagnostic, SourceRange };
