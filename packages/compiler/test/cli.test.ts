import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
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

const config = resolve("examples/order-flow/domain.config.json");

describe("domain CLI", () => {
  it("checks a project and emits machine-readable diagnostics", async () => {
    const output = capture();
    const code = await runCli(
      ["check", "--config", config, "--json"],
      output.io
    );
    expect(code).toBe(0);
    expect(output.stderr).toEqual([]);
    const result = JSON.parse(output.stdout.join("\n"));
    expect(result.ok).toBe(true);
    expect(result.summary.errors).toBe(0);
  });

  it("generates the TypeScript target into the requested directory", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "domain-cli-"));
    try {
      const output = capture();
      const code = await runCli(
        [
          "gen",
          "--config",
          config,
          "--out",
          outDir,
          "--target",
          "typescript",
          "--json",
        ],
        output.io
      );
      expect(code).toBe(0);
      const result = JSON.parse(output.stdout.join("\n"));
      expect(result.ok).toBe(true);
      expect(result.files).toHaveLength(4);
      expect(readFileSync(join(outDir, "sales/ordering.ts"), "utf8")).toContain(
        "export interface OrderPlacement"
      );
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("checks formatting for the example project", async () => {
    const output = capture();
    const code = await runCli(["fmt", "--config", config, "--check", "--json"], output.io);
    expect(code).toBe(0);
    const result = JSON.parse(output.stdout.join("\n"));
    expect(result.ok).toBe(true);
    expect(result.changed).toEqual([]);
  });

  it("formats an unformatted project in place and supports check mode", async () => {
    const root = mkdtempSync(join(tmpdir(), "domain-fmt-"));
    try {
      const modelDir = join(root, "models");
      mkdirSync(modelDir);
      const configPath = join(root, "domain.config.json");
      writeFileSync(
        configPath,
        JSON.stringify({ boundaries: { demo: "models" } }),
        "utf8"
      );
      const modelPath = join(modelDir, "thing.domain");
      writeFileSync(
        modelPath,
        `@description 演示模块。
module thing
model Thing{
name:string
}
service Demo{
run(value:int):void
}
`,
        "utf8"
      );

      const before = capture();
      expect(await runCli(["fmt", "--config", configPath, "--check"], before.io)).toBe(1);
      expect(before.stdout.join("\n")).toContain(modelPath);

      const format = capture();
      expect(await runCli(["fmt", "--config", configPath], format.io)).toBe(0);
      const content = readFileSync(modelPath, "utf8");
      expect(content).toContain("module thing\n\nmodel Thing {");
      expect(content).toContain("  name: string\n");
      expect(content).toContain("\n\nservice Demo {\n  run(value: int): void\n}\n");

      const after = capture();
      expect(await runCli(["fmt", "--config", configPath, "--check"], after.io)).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("loads a user-written TypeScript generator and emits its files", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "domain-custom-gen-"));
    try {
      const output = capture();
      const code = await runCli(
        [
          "gen",
          "--config",
          config,
          "--out",
          outDir,
          "--generator",
          resolve("examples/order-flow/generators/catalog.ts"),
          "--json",
        ],
        output.io
      );
      expect(output.stderr).toEqual([]);
      expect(code).toBe(0);
      const result = JSON.parse(output.stdout.join("\n"));
      expect(result.ok).toBe(true);
      expect(result.generator).toBe("catalog");
      const catalog = readFileSync(join(outDir, "catalog.md"), "utf8");
      expect(catalog).toContain("Order Flow domain catalog");
      expect(catalog).toContain("model `Order`");
      expect(catalog).toContain("Public surface: sales");
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("generates from a TypeScript code-first schema without domain.config.json", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "domain-schema-"));
    try {
      const output = capture();
      const code = await runCli(
        [
          "gen",
          "--schema",
          resolve("examples/order-flow-codefirst.ts"),
          "--out",
          outDir,
          "--json",
        ],
        output.io
      );
      expect(output.stderr).toEqual([]);
      expect(code).toBe(0);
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
});
