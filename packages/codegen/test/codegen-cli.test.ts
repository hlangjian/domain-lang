import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  analyzeProgram,
  defineModule,
  defineProgram,
  generateTypeScript,
  model,
  scalar,
} from "../src/index.js";
import { runCli } from "../src/cli.js";

function capture() {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    io: {
      stdout: (text: string) => stdout.push(text),
      stderr: (text: string) => stderr.push(text),
    },
  };
}

const schema = resolve("../compiler/examples/order-flow-codefirst.ts");

describe("Langium-free code-first CLI/API", () => {
  it("depends only on core and schema", () => {
    const pkg = JSON.parse(readFileSync(resolve("package.json"), "utf8"));
    expect(Object.keys(pkg.dependencies).sort()).toEqual([
      "domain-lang-core",
      "domain-lang-schema",
    ]);
    expect(JSON.stringify(pkg.dependencies)).not.toContain("langium");
  });

  it("checks a TypeScript schema and emits JSON diagnostics", async () => {
    const output = capture();
    const code = await runCli(["check", "--schema", schema, "--json"], output.io);
    expect(code).toBe(0);
    expect(output.stderr).toEqual([]);
    const result = JSON.parse(output.stdout.join("\n"));
    expect(result.ok).toBe(true);
    expect(result.summary.errors).toBe(0);
    expect(result.summary.modules).toBe(3);
  });

  it("generates the same files as the Langium frontend using only schema+core", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "domain-codegen-"));
    try {
      const output = capture();
      const code = await runCli(
        ["gen", "--schema", schema, "--out", outDir, "--json"],
        output.io
      );
      expect(code).toBe(0);
      expect(output.stderr).toEqual([]);
      const result = JSON.parse(output.stdout.join("\n"));
      expect(result.ok).toBe(true);
      expect(result.files.map((file: { path: string }) => file.path)).toEqual([
        "_runtime.ts",
        "fulfillment/shipping.ts",
        "sales/ordering.ts",
        "sales/pricing.ts",
      ]);
      expect(readFileSync(join(outDir, "sales/ordering.ts"), "utf8")).toContain(
        "export type OrderStatus ="
      );
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("exposes the builder and analyzer through the codegen API", () => {
    const Value = model("Value", { text: scalar("string") });
    const program = defineProgram([
      defineModule({ boundary: "demo", name: "value", declarations: [Value] }),
    ]);
    const analysis = analyzeProgram(program);
    expect(analysis.diagnostics).toEqual([]);
    expect(generateTypeScript(analysis).some(file => file.path === "demo/value.ts")).toBe(true);
  });
});
