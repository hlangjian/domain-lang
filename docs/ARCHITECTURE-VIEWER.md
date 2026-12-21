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

## Recursive views (galaxy model)

The viewer follows a recursive zoom model. At any level only the immediate
children of the current scope are drawn. Descendants contribute to aggregated
counts/edges but are not rendered until you drill into them.

```text
Universe (all boundaries)
  └─ Boundary
       └─ Modules
            └─ Declarations and APIs
```

There is no toolbar switch from the universe directly to all declarations.
The path is navigated by clicking a boundary, then a module. Breadcrumb steps
and the `Up to ...` button move back one level.

### Universe → Boundaries

- Only boundary bodies are visible, arranged on a 3D ring
- Ringed "planet" styling plus a faint orbital guide and a fixed glint
- Labels: boundary name, module count, public-type count; signal counts are
  shown in the inspector and as an additional label line when present
- Curved links from `report.boundaryEdges`, with reference count and
  event/API classification in the hover tooltip
- Click a boundary to play a zoom transition into that boundary's **Module orbit**

### Boundary → Modules

- Only the modules belonging to the selected boundary are visible
- Faint orbit guide ring makes the spatial layout easier to read
- Edges aggregate descendant declaration dependencies into module→module
  references and show the summed reference count
- No declarations are drawn at this level
- Click a module to play the same zoom transition into its **Declaration constellation**
- The inspector shows boundary facts and signals

### Module → Declarations

- Only declarations and APIs of the selected module are visible, grouped into
  one 3D cluster with a faint module-colored guide ring
- Public declaration nodes and exported API nodes get an extra glow ring
- Labels avoid each other; internal nodes still show their name on hover
- Edges aggregate `declaration-dependency` graph edges within that module
- Edge colors blend their endpoint module colors; related edges brighten on
  hover and unrelated nodes/edges recede
- `Public only` hides internal declarations and unexported APIs
- Search filters/highlights matching declarations/APIs and updates the caption
  with `matched/total` counts
- Click a declaration/API for an inspector with boundary/module, public state,
  reference counts, relation kinds and API endpoint/security details
- Breadcrumb shows `All / boundary / module`; clicking a crumb or the
  `Up to modules` button returns one level

### 3D interaction

- The scene is static between interactions: no automatic camera rotation,
  moving particles or animated guide glints.
- Clicking a boundary or module plays a one-shot ~720ms zoom transition: a
  snapshot of the current view scales around the clicked body, moves it toward
  the center and fades into the next level. `prefers-reduced-motion` skips the
  transition and opens the next level immediately.
- Outside that transition the canvas redraws only after interaction.
- Drag to orbit the camera (yaw and pitch)
- Scroll or use `+` / `−` to zoom; `Reset` restores the camera
- Double-click the canvas to reset camera orientation
- Hovering a node highlights its neighborhood; moving the pointer away restores
  the full scene
- `Esc` clears the selected node
- Direction is indicated by static arrowheads and small fixed highlights on
  edge curves
- Depth fades distant nodes slightly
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
