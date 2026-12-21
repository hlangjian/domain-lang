import { readFileSync } from "node:fs";
import type { GeneratedFile } from "../codegen-sdk.js";
import type {
  ArchitectureReport,
} from "./architecture-report.js";

export type ArchitectureGraphNodeKind =
  | "boundary"
  | "module"
  | "declaration"
  | "api";

export interface ArchitectureGraphNode {
  readonly id: string;
  readonly kind: ArchitectureGraphNodeKind;
  readonly label: string;
  readonly boundary: string;
  readonly module?: string;
  readonly public?: boolean;
  readonly declarationKind?: string;
  readonly inbound?: number;
  readonly outbound?: number;
}

export interface ArchitectureGraphEdge {
  readonly id: string;
  readonly kind: "boundary-dependency" | "declaration-dependency";
  readonly from: string;
  readonly to: string;
  readonly count: number;
  readonly relationKinds?: readonly string[];
  readonly viaEvents?: readonly string[];
  readonly viaApis?: readonly string[];
}

export interface ArchitectureGraph {
  readonly formatVersion: 1;
  readonly nodes: readonly ArchitectureGraphNode[];
  readonly edges: readonly ArchitectureGraphEdge[];
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Project the detailed architecture report into a small node/edge graph used
 * by the browser viewer. Endpoint-signature dependency edges remain in the
 * report (their source ids are not declaration nodes).
 */
export function buildArchitectureGraph(report: ArchitectureReport): ArchitectureGraph {
  const nodes: ArchitectureGraphNode[] = [];

  for (const boundary of report.boundaries) {
    nodes.push({
      id: `boundary:${boundary.name}`,
      kind: "boundary",
      label: boundary.name,
      boundary: boundary.name,
    });
    for (const modulePath of boundary.modules) {
      nodes.push({
        id: `module:${modulePath}`,
        kind: "module",
        label: modulePath,
        boundary: boundary.name,
        module: modulePath,
      });
    }
  }

  const declarationIds = new Set<string>();
  for (const declaration of report.declarations) {
    const id = `declaration:${declaration.id}`;
    declarationIds.add(id);
    nodes.push({
      id,
      kind: "declaration",
      label: declaration.name,
      boundary: declaration.boundary,
      module: declaration.module,
      public: declaration.public,
      declarationKind: declaration.kind,
      inbound: declaration.inbound,
      outbound: declaration.outbound,
    });
  }

  for (const api of report.apis) {
    nodes.push({
      id: `api:${api.id}`,
      kind: "api",
      label: api.name,
      boundary: api.boundary,
      module: api.module,
      public: api.exported,
    });
  }

  const edges: ArchitectureGraphEdge[] = report.boundaryEdges.map(edge => ({
    id: `boundary-dependency:${edge.from}->${edge.to}`,
    kind: "boundary-dependency",
    from: `boundary:${edge.from}`,
    to: `boundary:${edge.to}`,
    count: edge.referenceCount,
    viaEvents: [...edge.viaEvents],
    viaApis: [...edge.viaApis],
  }));

  const aggregated = new Map<
    string,
    {
      readonly from: string;
      readonly to: string;
      count: number;
      readonly relationKinds: Set<string>;
    }
  >();
  for (const dependency of report.dependencies) {
    const from = `declaration:${dependency.from}`;
    const to = `declaration:${dependency.to}`;
    if (!declarationIds.has(from) || !declarationIds.has(to)) continue;
    const key = `${from}\u0000${to}`;
    let edge = aggregated.get(key);
    if (!edge) {
      edge = { from, to, count: 0, relationKinds: new Set<string>() };
      aggregated.set(key, edge);
    }
    edge.count++;
    edge.relationKinds.add(dependency.kind);
  }
  for (const edge of aggregated.values()) {
    edges.push({
      id: `declaration-dependency:${edge.from}->${edge.to}`,
      kind: "declaration-dependency",
      from: edge.from,
      to: edge.to,
      count: edge.count,
      relationKinds: [...edge.relationKinds].sort(compareStrings),
    });
  }

  nodes.sort((left, right) => {
    const order: Record<ArchitectureGraphNodeKind, number> = {
      boundary: 0,
      module: 1,
      declaration: 2,
      api: 3,
    };
    return order[left.kind] - order[right.kind] || compareStrings(left.id, right.id);
  });
  edges.sort(
    (left, right) => compareStrings(left.kind, right.kind) || compareStrings(left.id, right.id)
  );
  return { formatVersion: 1, nodes, edges };
}

function readViewerAsset(fileName: string): string {
  return readFileSync(new URL(fileName, import.meta.url), "utf8");
}

function inlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function renderHtml(report: ArchitectureReport, graph: ArchitectureGraph): string {
  const css = readViewerAsset("./architecture-viewer-client.css");
  const script = readViewerAsset("./architecture-viewer-client.js").replace(
    /<\/script/gi,
    "<\\/script"
  );
  const data = inlineJson({ report, graph });
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>Domain architecture viewer</title>",
    `<style>${css}</style>`,
    "</head>",
    "<body>",
    '<div id="app"></div>',
    `<script type="application/json" id="architecture-data">${data}</script>`,
    `<script>${script}</script>`,
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

/** Render the self-contained browser viewer as a single HTML document. */
export function renderArchitectureViewerHtml(report: ArchitectureReport): string {
  return renderHtml(report, buildArchitectureGraph(report));
}

/**
 * Return static files for the first experimental 2D viewer. `index.html` is
 * self-contained; `architecture-graph.json` is the graph projection.
 */
export function generateArchitectureViewer(report: ArchitectureReport): GeneratedFile[] {
  const graph = buildArchitectureGraph(report);
  return [
    { path: "index.html", content: renderHtml(report, graph) },
    {
      path: "architecture-graph.json",
      content: `${JSON.stringify(graph, null, 2)}\n`,
    },
  ];
}
