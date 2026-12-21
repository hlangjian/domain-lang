# Architecture viewer (experimental)

The viewer turns an `ArchitectureReport` into a self-contained 3D perspective
HTML view. It is a static snapshot: no server framework, backend runtime, CDN,
WebGL library, or JavaScript dependency is required. The scene is rendered with
the Canvas 2D API and a small perspective/camera projection.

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

## Granularity and navigation

The toolbar has a **Boundaries / Modules / Declarations** granularity control.
Boundary and module nodes are clickable drill-down points.

### Boundaries

- One glowing body per boundary, arranged on a 3D ring
- Ringed "planet" styling plus a faint orbital guide and travelling glint
- Labels: boundary name, module count, public-type count; signal counts are
  shown in the inspector and as an additional label line when present
- Curved links from `report.boundaryEdges`, with reference count and
  event/API classification in the hover tooltip
- Click a boundary to move to its **Module** orbit

### Modules

- Module bodies arranged on an orbit; select **Modules** while no boundary is
  selected to see all modules across boundaries
- Faint orbit guide ring makes the spatial layout easier to read
- Edges aggregate declaration dependencies into module→module references and
  show the summed reference count
- Click a module to move to its **Declaration** constellation
- When inside a boundary, the inspector shows boundary facts and signals

### Declarations

- Declaration and API bodies grouped into module clusters on a 3D ellipse
- Each cluster gets its own faint colored guide ring
- Public declaration nodes and exported API nodes get an extra glow ring
- Labels avoid each other; internal nodes still show their name on hover
- Edges aggregate `declaration-dependency` graph edges
- Edge colors blend their endpoint module colors; related edges brighten on
  hover and unrelated nodes/edges recede
- At boundary scope, cross-module edges are shown by default; disable
  `Cross-module deps` to include intra-module links. Inside a module scope,
  intra-module dependencies are always shown
- `Public only` hides internal declarations and unexported APIs
- Search highlights matching declarations/APIs; at boundary level it matches
  boundary names and their contents; at module level it matches module paths
- Click a declaration/API for an inspector with boundary/module, public state,
  reference counts, relation kinds and API endpoint/security details
- Breadcrumb shows `All / boundary / module`; clicking a crumb changes scope

### 3D interaction

- Drag to orbit the camera (yaw and pitch)
- Scroll to zoom
- Double-click the canvas to reset camera orientation
- The scene auto-rotates after a short idle period; disabled when the system
  requests reduced motion; the `Orbit` checkbox toggles it manually
- `+` / `−` zoom buttons, `Reset` restores the camera; the wheel and
  double-click still work
- Hovering a node highlights its neighborhood; moving the pointer away restores
  the full scene
- `Esc` clears the selected node
- Luminous particles with fading trails travel along edge curves to show
  direction
- Depth fades distant nodes slightly; starfield twinkles and a guide glint
  moves around the orbit
- Searching updates the caption with `matched/total` counts
- Deep links:
  - `index.html#boundary=sales` opens the module orbit for `sales`
  - `index.html#module=sales%2Fordering` opens the declaration constellation
    for `sales/ordering`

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

- 3D perspective scene rendered with Canvas 2D only (no WebGL, bloom pass or
  Three.js); depth and glow are stylized rather than physically simulated
- no pan controls, node dragging or persisted custom layouts
- deterministic ring/ellipse/cluster layout, not a force-directed layout engine
- no endpoint nodes or edge routing through modules
- `architecture-graph.json` and `index.html` are snapshots; regenerate after
  schema changes
- no built-in authentication; protect the served HTML using the host server's
  normal access control if the architecture is internal

The goal is a quick review surface for boundary/domain conversations. Detailed
facts, signals and diagnostics remain available in `architecture.json`.
