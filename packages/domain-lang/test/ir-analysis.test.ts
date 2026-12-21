import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  analyzeProgram,
  generateTypeScript,
  publicNamesByBoundary,
  symbolId,
  type DomainProgramIR,
  type ServiceDeclarationIR,
} from "../src/index.js";

const path = "sales/pricing.domain";

function buildProgram(): DomainProgramIR {
  return {
    modules: [
      {
        path,
        boundary: "sales",
        declaredName: "pricing",
        description: "pricing module",
        imports: [],
        declarations: [
          {
            id: symbolId(path, "Currency"),
            kind: "enum",
            name: "Currency",
            members: [{ name: "CNY" }],
          },
          {
            id: symbolId(path, "Money"),
            kind: "model",
            name: "Money",
            description: "money value",
            fields: [
              {
                name: "amount",
                type: { name: "decimal", context: "field", args: [] },
              },
            ],
          },
          {
            id: symbolId(path, "PriceEvent"),
            kind: "event",
            name: "PriceEvent",
            fields: [
              {
                name: "money",
                type: { name: "Money", context: "field", args: [] },
              },
            ],
          },
          {
            id: symbolId(path, "PricingService"),
            kind: "service",
            name: "PricingService",
            operations: [
              {
                name: "quote",
                params: [
                  {
                    name: "currency",
                    type: { name: "Currency", context: "parameter", args: [] },
                  },
                ],
                result: { name: "Money", context: "operationResult", args: [] },
                errors: [],
              },
            ],
          },
        ],
      },
    ],
    boundaries: [
      {
        name: "sales",
        exportedEvents: [symbolId(path, "PriceEvent")],
      },
    ],
  };
}

describe("IR-driven analysis and generation", () => {
  it("analyzes a hand-built DomainProgramIR without Langium", () => {
    const analysis = analyzeProgram(buildProgram());
    expect(analysis.diagnostics).toEqual([]);
    expect(publicNamesByBoundary(analysis).sales).toEqual([
      "sales/pricing.Money",
      "sales/pricing.PriceEvent",
    ]);
    const money = analysis.modules.get(path)!.symbols.get("Money")!;
    expect(money.declaration.kind).toBe("model");
    expect(money.declaration.id).toBe("sales/pricing.domain#Money");
    const service = analysis.modules.get(path)!.ir.declarations.find(
      declaration => declaration.kind === "service"
    ) as ServiceDeclarationIR;
    const resolution = analysis.resolvedTypes.get(service.operations[0].result);
    expect(resolution?.kind).toBe("symbol");
  });

  it("generates the same TypeScript shape from hand-built IR", () => {
    const files = generateTypeScript(analyzeProgram(buildProgram()));
    const pricing = files.find(file => file.path === "sales/pricing.ts")!;
    expect(pricing.content).toContain("export interface Money {");
    expect(pricing.content).toContain("export enum Currency {");
    expect(pricing.content).toContain("export interface PriceEvent {");
    expect(pricing.content).toContain("quote(currency: Currency): Money;");
    expect(pricing.content).toContain(" * pricing module");
  });

  it("validates optional/void contexts and retains optional-range behaviour", () => {
    const program = buildProgram();
    const pricing = program.modules[0] as any;
    pricing.declarations.push({
      id: symbolId(path, "Bad"),
      kind: "model",
      name: "Bad",
      fields: [
        {
          name: "nested",
          type: {
            name: "optional",
            context: "field",
            args: [{ name: "optional", context: "typeArgument", args: [{ name: "string", context: "typeArgument", args: [] }] }],
          },
        },
        { name: "nothing", type: { name: "void", context: "field", args: [] } },
      ],
    });
    const codes = analyzeProgram(program).diagnostics.map(diagnostic => diagnostic.code).sort();
    expect(codes).toEqual(["DSL3102", "DSL3103"]);
    const diagnostics = analyzeProgram(program).diagnostics;
    expect(diagnostics.every(diagnostic => diagnostic.range === undefined)).toBe(true);
    expect(diagnostics.every(diagnostic => diagnostic.module === "sales/pricing")).toBe(true);
  });

  it("keeps core IR analyzer and generators free of parser/editor dependencies", () => {
    const coreRoot = resolve("src/core");
    const irFiles = readdirSync(resolve(coreRoot, "ir")).filter(file => file.endsWith(".ts"));
    for (const file of irFiles) {
      const source = readFileSync(resolve(coreRoot, "ir", file), "utf8");
      expect(source).not.toMatch(/from ["']langium(?:\/[^"']*)?["']/);
      expect(source).not.toContain("language/generated/ast");
    }
    const generator = readFileSync(resolve(coreRoot, "generators/typescript.ts"), "utf8");
    expect(generator).not.toMatch(/from ["']langium(?:\/[^"']*)?["']/);
    expect(generator).not.toContain("language/generated/ast");
    const corePackage = JSON.parse(readFileSync(resolve("package.json"), "utf8"));
    expect(Object.keys(corePackage.dependencies ?? {})).not.toContain("langium");
  });
});
