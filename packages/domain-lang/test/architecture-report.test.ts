import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  analyzeProgram,
  api,
  apiKeySecurity,
  defineBoundary,
  defineModule,
  defineProgram,
  endpoint,
  event,
  generateArchitectureReport,
  model,
  openIdConnectSecurity,
  scalar,
  securityFilter,
} from "../src/index.js";
import { runCli } from "../src/cli.js";
import orderFlow from "../examples/order-flow.js";
import boundaryExample from "../examples/dx/03-boundaries.js";

describe("architecture report", () => {
  it("reports boundaries, context-rich dependencies and exported events", () => {
    const generated = generateArchitectureReport(analyzeProgram(orderFlow));
    expect(generated.files.map(file => file.path)).toEqual([
      "architecture.json",
      "architecture.md",
    ]);
    expect(JSON.parse(generated.files[0].content)).toEqual(generated.report);
    expect(generated.report.formatVersion).toBe(1);
    expect(generated.report.summary.boundaryCount).toBe(2);
    expect(generated.report.boundaries.find(boundary => boundary.name === "sales")).toMatchObject({
      modules: ["sales/ordering", "sales/pricing"],
      exportedEvents: ["sales/ordering#OrderSubmitted"],
    });
    expect(generated.report.boundaryEdges).toContainEqual(
      expect.objectContaining({
        from: "fulfillment",
        to: "sales",
        viaEvents: ["sales/ordering#OrderSubmitted"],
      })
    );
    expect(generated.report.dependencies).toContainEqual({
      from: "fulfillment/shipping#ShipmentPlan",
      to: "sales/ordering#OrderLine",
      fromBoundary: "fulfillment",
      toBoundary: "sales",
      kind: "field",
      location: "field:lines",
    });
    expect(JSON.stringify(generated.report)).not.toContain(".domain");
    expect(generated.files[0].content).not.toContain(".domain");
    expect(generated.files[1].content).toContain("## Boundary dependencies");
    expect(generated.files[1].content).toContain("sales/ordering#OrderSubmitted");
    expect(generated.files[0].content).toBe(
      readFileSync(resolve("examples/architecture/architecture.json"), "utf8")
    );
    expect(generated.files[1].content).toBe(
      readFileSync(resolve("examples/architecture/architecture.md"), "utf8")
    );
  });

  it("classifies boundary edges by the public API or event that exposes the target", () => {
    const report = generateArchitectureReport(analyzeProgram(boundaryExample)).report;
    expect(report.boundaryEdges).toContainEqual(
      expect.objectContaining({
        from: "billing",
        to: "sales",
        viaApis: ["sales/orders#SalesApi"],
        viaEvents: [],
      })
    );
  });

  it("sorts security filters and scopes in the report", () => {
    const getProfile = endpoint("/profile", {
      name: "getProfile",
      method: "GET",
      responses: { Ok: { statusCode: 204 } },
    });
    const ZAuth = apiKeySecurity({
      name: "ZAuth",
      in: "header",
      parameterName: "X-Z",
    });
    const AAuth = apiKeySecurity({
      name: "AAuth",
      in: "header",
      parameterName: "X-A",
    });
    const OidcAuth = openIdConnectSecurity({
      name: "Oidc",
      scopes: ["read", "write"] as const,
    });
    const ProfileApi = api({
      name: "ProfileApi",
      endpoints: [getProfile],
      securityFilters: [
        securityFilter(ZAuth, { endpoints: [getProfile] }),
        securityFilter(OidcAuth, {
          endpoints: [getProfile],
          scopes: ["write", "read"],
        }),
        securityFilter(AAuth, { endpoints: [getProfile] }),
      ],
    });
    const profile = defineModule({
      name: "profile",
      endpoints: [getProfile],
      apis: [ProfileApi],
    });
    const report = generateArchitectureReport(
      analyzeProgram(
        defineProgram([
          defineBoundary({
            name: "account",
            modules: [profile],
            exportedApis: [ProfileApi],
          }),
        ])
      )
    ).report;
    const filters = report.apis.find(apiReport => apiReport.name === "ProfileApi")!.securityFilters;
    expect(filters.map(filter => filter.schemeName)).toEqual(["AAuth", "Oidc", "ZAuth"]);
    expect(filters.find(filter => filter.schemeName === "Oidc")!.scopes).toEqual([
      "read",
      "write",
    ]);
  });

  it("reports boundary cycles, duplicate names, and unexported APIs as signals", () => {
    const AlphaModel = model("AlphaModel", { value: scalar("string") });
    const BetaModel = model("BetaModel", { value: scalar("string") });
    const AlphaUsesBeta = model("AlphaUsesBeta", { beta: BetaModel });
    const BetaUsesAlpha = model("BetaUsesAlpha", { alpha: AlphaModel });
    const AlphaSharedName = model("SharedName", { value: scalar("int") });
    const BetaSharedName = model("SharedName", { value: scalar("string") });
    const AlphaPublished = event("AlphaPublished", { alpha: AlphaModel });
    const BetaPublished = event("BetaPublished", { beta: BetaModel });
    const AlphaBoundary = defineBoundary({
      name: "alpha",
      modules: [
        defineModule({
          name: "alpha",
          declarations: [AlphaModel, AlphaUsesBeta, AlphaSharedName, AlphaPublished],
        }),
      ],
      exportedEvents: [AlphaPublished],
    });
    const BetaBoundary = defineBoundary({
      name: "beta",
      modules: [
        defineModule({
          name: "beta",
          declarations: [BetaModel, BetaUsesAlpha, BetaSharedName, BetaPublished],
        }),
      ],
      exportedEvents: [BetaPublished],
    });
    const hiddenPing = endpoint("/ping", {
      name: "ping",
      method: "GET",
      responses: { Ok: { statusCode: 204 } },
    });
    const HiddenApi = api({ name: "HiddenApi", endpoints: [hiddenPing] });
    const HiddenBoundary = defineBoundary({
      name: "hidden",
      modules: [
        defineModule({ name: "hidden", declarations: [], endpoints: [hiddenPing], apis: [HiddenApi] }),
      ],
    });
    const report = generateArchitectureReport(
      analyzeProgram(defineProgram([AlphaBoundary, BetaBoundary, HiddenBoundary]))
    ).report;
    const cycle = report.signals.find(signal => signal.kind === "boundary-cycle");
    expect(cycle).toMatchObject({
      kind: "boundary-cycle",
      message: "Boundary dependency cycle involves: alpha, beta",
      details: { boundaries: ["alpha", "beta"] },
    });
    expect(report.signals).toContainEqual(
      expect.objectContaining({
        kind: "unexported-api",
        details: { api: "hidden/hidden#HiddenApi", boundary: "hidden" },
      })
    );
    expect(report.signals).toContainEqual(
      expect.objectContaining({
        kind: "duplicate-declaration-name",
        details: { name: "SharedName", boundaries: ["alpha", "beta"] },
      })
    );
  });

  it("reports duplicate API names across modules as a signal", () => {
    const first = endpoint("/first", {
      name: "first",
      method: "GET",
      responses: { Ok: { statusCode: 204 } },
    });
    const second = endpoint("/second", {
      name: "second",
      method: "GET",
      responses: { Ok: { statusCode: 204 } },
    });
    const FirstApi = api({ name: "DupApi", endpoints: [first] });
    const SecondApi = api({ name: "DupApi", endpoints: [second] });
    const a = defineModule({ name: "a", endpoints: [first], apis: [FirstApi] });
    const b = defineModule({ name: "b", endpoints: [second], apis: [SecondApi] });
    const analysis = analyzeProgram(
      defineProgram([
        defineBoundary({
          name: "demo",
          modules: [a, b],
          exportedApis: [FirstApi],
        }),
      ])
    );
    expect(analysis.diagnostics).toEqual([]);
    const report = generateArchitectureReport(analysis).report;
    expect(report.signals).toContainEqual(
      expect.objectContaining({
        kind: "duplicate-api-name",
        details: {
          name: "DupApi",
          apis: ["demo/a#DupApi", "demo/b#DupApi"],
          modules: ["demo/a", "demo/b"],
        },
      })
    );
  });

  it("writes architecture.json and architecture.md through the CLI", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "domain-architecture-"));
    try {
      const stdout: string[] = [];
      const stderr: string[] = [];
      const code = await runCli(
        ["report", "--schema", resolve("examples/order-flow.ts"), "--out", outDir, "--json"],
        {
          stdout: text => stdout.push(text),
          stderr: text => stderr.push(text),
        }
      );
      expect(stderr).toEqual([]);
      expect(code).toBe(0);
      const result = JSON.parse(stdout.join("\n"));
      expect(result.generator).toBe("architecture");
      expect(result.files.map((file: { path: string }) => file.path)).toEqual([
        "architecture.json",
        "architecture.md",
      ]);
      const report = JSON.parse(readFileSync(join(outDir, "architecture.json"), "utf8"));
      expect(report.boundaryEdges).toHaveLength(1);
      expect(report.summary.boundaryCount).toBe(2);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});
