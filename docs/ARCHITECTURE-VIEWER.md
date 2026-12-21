# Architecture viewer (experimental)

The first viewer experiment turns an `ArchitectureReport` into a self-contained
2D HTML view. It is a static snapshot: no server framework, backend runtime,
CDN, or JavaScript dependencies are required.

## CLI

```powershell
domain-lang view --schema model.ts --out architecture-viewer
```

Or from this repository:

```powershell
pnpm generate:architecture-viewer
```

The example output is checked in at:

- `packages/domain-lang/examples/architecture-viewer/index.html`
- `packages/domain-lang/examples/architecture-viewer/architecture-graph.json`

`index.html` embeds its CSS, client script and graph data, so it can be opened
directly or served as one file.

## Programmatic API

```ts
import {
  analyzeProgram,
  buildArchitectureGraph,
  generateArchitectureReport,
  generateArchitectureViewer,
  renderArchitectureViewerHtml,
} from "domain-lang";

const report = generateArchitectureReport(analyzeProgram(program)).report;
const graph = buildArchitectureGraph(report);
const files = generateArchitectureViewer(report);
// files: index.html + architecture-graph.json
const html = renderArchitectureViewerHtml(report);
```

`buildArchitectureGraph(report)` exposes the browser projection separately from
the detailed report. `architecture.json` remains the full fact source.

## First-version views

### Overview

- One card per boundary
- Card counts: modules, public types, exported APIs/events
- Cross-boundary edges from `report.boundaryEdges`, labelled with reference
  count and using the event/API classification as hover evidence
- Signal badge count per boundary
- Click a boundary card to drill down

### Boundary detail

- Module columns containing API nodes and declaration nodes
- Public declaration nodes and exported API nodes get a distinct style
- Edges from aggregated `declaration-dependency` graph edges
- Default filter shows cross-module dependencies only; disable it to see
  intra-module edges too
- Search highlights matching declarations/APIs; in overview it matches
  boundary names and their contents
- `Public only` filter hides internal declarations and unexported APIs
- Click a declaration/API for an inspector with boundary/module, public state,
  reference counts, relation kinds and API endpoint/security details
- Breadcrumb/back button returns to the overview
- Shareable hash for a boundary: `index.html#boundary=sales`

## Server integration

Because the artifact is static and self-contained, integration only requires
serving a file or directory.

Express:

```ts
app.use("/architecture", express.static("generated/architecture-viewer"));
```

FastAPI:

```python
app.mount(
    "/architecture",
    StaticFiles(directory="generated/architecture-viewer"),
    name="architecture",
)
```

Embed with an iframe:

```html
<iframe src="/architecture/" style="width: 100%; height: 900px; border: 0"></iframe>
```

Without writing the file to disk:

```ts
app.get("/architecture", (_request, response) => {
  const report = generateArchitectureReport(analysis).report;
  response.type("html").send(renderArchitectureViewerHtml(report));
});
```

The viewer makes no external requests. The generated HTML contains the graph
data and only reads names/counts from the report; it does not execute model
values or render arbitrary annotation content.

## Graph projection

`buildArchitectureGraph(report)` contains:

- nodes: boundary, module, declaration, API
- edges:
  - `boundary-dependency` (aggregated reference count + `viaEvents`/`viaApis`)
  - `declaration-dependency` (aggregated declaration-to-declaration references
    with count and relation kinds)

Endpoint-signature dependencies remain in `report.dependencies`; they are not
projected as declaration graph edges because API endpoints are not declaration
nodes in this first version.

## Deliberate first-version limits

- 2D only; no 3D/WebGL mode
- no drag, pan/zoom controls or persisted custom layouts; use browser zoom/scroll
- simple deterministic columns/rows, not a full graph-layout algorithm
- no endpoint nodes or edge routing through modules
- `architecture-graph.json` and `index.html` are snapshots; regenerate after
  schema changes
- no built-in authentication; protect the served HTML using the host server's
  normal access control if the architecture is internal

The goal is a quick review surface for boundary/domain conversations. Detailed
facts, signals and diagnostics remain available in `architecture.json`.
