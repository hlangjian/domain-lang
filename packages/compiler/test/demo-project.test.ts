import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import ts from "typescript";
import { loadProject } from "../src/project/load-project.js";
import { generateTypeScript } from "../src/generators/typescript.js";

const configPath = resolve("examples/order-flow/domain.config.json");

describe("order-flow example project", () => {
  it("loads and validates without diagnostics", async () => {
    const project = await loadProject(configPath);
    expect(project.files.map(file => file.projectPath)).toEqual([
      "fulfillment/shipping.domain",
      "sales/ordering.domain",
      "sales/pricing.domain",
    ]);
    expect(project.diagnostics).toEqual([]);
  });

  it("generates TypeScript files that match the checked-in example output", async () => {
    const project = await loadProject(configPath);
    const files = generateTypeScript(project.analysis);
    expect(files.map(file => file.path)).toEqual([
      "_runtime.ts",
      "fulfillment/shipping.ts",
      "sales/ordering.ts",
      "sales/pricing.ts",
    ]);
    for (const file of files) {
      const onDisk = readFileSync(resolve("examples/order-flow/generated", file.path), "utf8");
      expect(onDisk).toBe(file.content);
    }
    const ordering = files.find(file => file.path === "sales/ordering.ts")!.content;
    expect(ordering).toContain(" * 订单模块，负责下单、订单状态和订单提交事件。\n */");
    expect(ordering).toContain("@param customerId 下单的客户编号。");
    expect(ordering).not.toContain("__brand");
    expect(ordering).not.toContain("readonly customerId");
  });

  it("type-checks the generated models, service contracts, demo implementation, and negative type tests", async () => {
    const configPath = resolve("examples/order-flow/tsconfig.json");
    const configFile = ts.readConfigFile(configPath, ts.sys.readFile);
    if (configFile.error) {
      throw new Error(ts.flattenDiagnosticMessageText(configFile.error.messageText, "\n"));
    }
    const parsed = ts.parseJsonConfigFileContent(
      configFile.config,
      ts.sys,
      dirname(configPath)
    );
    const program = ts.createProgram(parsed.fileNames, parsed.options);
    const diagnostics = ts.getPreEmitDiagnostics(program);
    const messages = diagnostics.map(diagnostic => {
      const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
      if (diagnostic.file && diagnostic.start !== undefined) {
        const position = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
        return `${diagnostic.file.fileName}:${position.line + 1}:${position.character + 1} TS${diagnostic.code}: ${message}`;
      }
      return `TS${diagnostic.code}: ${message}`;
    });
    expect(messages).toEqual([]);
  });
});
