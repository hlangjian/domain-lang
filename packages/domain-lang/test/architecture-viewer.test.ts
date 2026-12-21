import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Script } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  analyzeProgram,
  buildArchitectureGraph,
  generateArchitectureReport,
  generateArchitectureViewer,
  renderArchitectureViewerHtml,
} from "../src/index.js";
import { runCli } from "../src/cli.js";
import orderFlow from "../examples/order-flow.js";

describe("architecture viewer", () => {
  it("projects report facts into boundary and declaration graph nodes and edges", () => {
    const report = generateArchitectureReport(analyzeProgram(orderFlow)).report;
    const graph = buildArchitectureGraph(report);
    expect(graph.formatVersion).toBe(1);
    expect(graph.nodes).toContainEqual(
      expect.objectContaining({ id: "boundary:sales", kind: "boundary", label: "sales" })
    );
    expect(graph.nodes).toContainEqual(
      expect.objectContaining({
        id: "declaration:sales/ordering#Order",
        kind: "declaration",
        declarationKind: "model",
      })
    );
    expect(graph.edges).toContainEqual(
      expect.objectContaining({
        kind: "boundary-dependency",
        from: "boundary:fulfillment",
        to: "boundary:sales",
        viaEvents: ["sales/ordering#OrderSubmitted"],
      })
    );
    expect(graph.edges).toContainEqual(
      expect.objectContaining({
        kind: "declaration-dependency",
        from: "declaration:fulfillment/shipping#ShipmentPlan",
        to: "declaration:sales/ordering#OrderLine",
        count: 1,
        relationKinds: ["field"],
      })
    );
  });

  it("renders a self-contained HTML viewer and graph projection", () => {
    const report = generateArchitectureReport(analyzeProgram(orderFlow)).report;
    const files = generateArchitectureViewer(report);
    expect(files.map(file => file.path)).toEqual([
      "index.html",
      "architecture-graph.json",
    ]);
    const html = files[0].content;
    expect(html).toBe(
      readFileSync(resolve("examples/architecture-viewer/index.html"), "utf8")
    );
    expect(files[1].content).toBe(
      readFileSync(resolve("examples/architecture-viewer/architecture-graph.json"), "utf8")
    );
    expect(html).toContain("<!doctype html>");
    expect(html).toContain('id="architecture-data"');
    expect(html).toContain("Architecture viewer");
    expect(html).toContain('data-level="boundary"');
    expect(html).toContain('data-level="module"');
    expect(html).toContain('data-level="declaration"');
    expect(html).toContain("3D experiment");
    expect(html).toContain('id="zoom-in"');
    expect(html).toContain('id="zoom-out"');
    expect(html).toContain('id="reset-view"');
    expect(html).toContain('id="auto-rotate"');
    expect(html).toBe(renderArchitectureViewerHtml(report));
    const embedded = html.match(
      /<script type="application\/json" id="architecture-data">([\s\S]*?)<\/script>/
    );
    expect(embedded).not.toBeNull();
    expect(JSON.parse(embedded![1])).toEqual({
      report,
      graph: JSON.parse(files[1].content),
    });
    const client = html.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/);
    expect(client).not.toBeNull();
    expect(() => new Script(client![1])).not.toThrow();
  });

  it("writes the viewer through the CLI", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "domain-viewer-"));
    try {
      const stdout: string[] = [];
      const stderr: string[] = [];
      const code = await runCli(
        ["view", "--schema", resolve("examples/order-flow.ts"), "--out", outDir, "--json"],
        {
          stdout: text => stdout.push(text),
          stderr: text => stderr.push(text),
        }
      );
      expect(stderr).toEqual([]);
      expect(code).toBe(0);
      const result = JSON.parse(stdout.join("\n"));
      expect(result.generator).toBe("architecture-viewer");
      expect(result.files.map((file: { path: string }) => file.path)).toEqual([
        "index.html",
        "architecture-graph.json",
      ]);
      expect(readFileSync(join(outDir, "index.html"), "utf8")).toContain(
        "Architecture viewer"
      );
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});
