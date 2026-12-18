import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { EmptyFileSystem } from "langium";
import { parseHelper } from "langium/test";
import { createDomainServices } from "../src/language/domain-module.js";
import type { DomainFile } from "../src/language/generated/ast.js";
import { loadProject } from "../src/project/load-project.js";
import { fromLangiumSources } from "../src/ir/from-langium.js";
import type {
  ModelDeclarationIR,
  ServiceDeclarationIR,
  UnionDeclarationIR,
} from "../src/ir/types.js";

const configPath = resolve("examples/order-flow/domain.config.json");

async function exampleIr() {
  const project = await loadProject(configPath);
  const services = createDomainServices(EmptyFileSystem).domain;
  const parse = parseHelper<DomainFile>(services);
  const sources = [];
  for (const file of project.files) {
    const document = await parse(file.text, {
      documentUri: `file:///workspace/${file.projectPath}`,
    });
    sources.push({
      path: file.projectPath,
      boundary: file.boundary,
      ast: document.parseResult.value,
    });
  }
  return fromLangiumSources(sources);
}

describe("Domain IR Langium adapter", () => {
  it("converts all example modules and their metadata", async () => {
    const program = await exampleIr();
    expect(program.modules.map(module => module.path).sort()).toEqual([
      "fulfillment/shipping.domain",
      "sales/ordering.domain",
      "sales/pricing.domain",
    ]);

    const ordering = program.modules.find(module => module.path === "sales/ordering.domain")!;
    expect(ordering.boundary).toBe("sales");
    expect(ordering.declaredName).toBe("ordering");
    expect(ordering.description).toContain("订单模块");
    expect(ordering.imports.map(importNode => [importNode.kind, importNode.from])).toEqual([
      ["named", "./pricing"],
      ["namespace", "./pricing"],
    ]);
    expect(ordering.imports[0].names[0].importedName).toBe("Money");
    expect(ordering.imports[1].alias).toBe("Pricing");
    expect(ordering.range).toBeDefined();
  });

  it("keeps type-reference context and declaration structure", async () => {
    const program = await exampleIr();
    const ordering = program.modules.find(module => module.path === "sales/ordering.domain")!;
    const order = ordering.declarations.find(
      (declaration): declaration is ModelDeclarationIR =>
        declaration.kind === "model" && declaration.name === "Order"
    )!;
    expect(order.id).toBe("sales/ordering.domain#Order");
    expect(order.fields.map(field => field.name)).toContain("attributes");
    const attributes = order.fields.find(field => field.name === "attributes")!;
    expect(attributes.type).toMatchObject({
      name: "map",
      context: "field",
    });
    expect(attributes.type.args.map(arg => arg.name)).toEqual(["string", "string"]);
    expect(attributes.type.args.every(arg => arg.context === "typeArgument")).toBe(true);

    const result = ordering.declarations.find(
      (declaration): declaration is UnionDeclarationIR =>
        declaration.kind === "union" && declaration.name === "PlaceOrderResult"
    )!;
    expect(result.variants[0].payload?.context).toBe("unionPayload");
    expect(result.variants[1].payload?.name).toBe("PaymentRequest");

    const event = ordering.declarations.find(
      declaration => declaration.kind === "event" && declaration.name === "OrderSubmitted"
    )!;
    expect(event).toMatchObject({ kind: "event", isPublic: true });

    const service = ordering.declarations.find(
      (declaration): declaration is ServiceDeclarationIR =>
        declaration.kind === "service" && declaration.name === "OrderPlacement"
    )!;
    expect(service.operations.map(operation => operation.name)).toEqual(["placeOrder", "cancelOrder"]);
    expect(service.operations[0].params[0].type.context).toBe("parameter");
    expect(service.operations[0].result.context).toBe("operationResult");
    expect(service.operations[0].errors[0].context).toBe("errorReference");
    expect(service.operations[0].description).toContain("校验客户与库存");
  });

  it("normalizes module descriptions and field descriptions", async () => {
    const program = await exampleIr();
    const pricing = program.modules.find(module => module.path === "sales/pricing.domain")!;
    expect(pricing.description).toBe("定价模块。");
    const money = pricing.declarations.find(
      (declaration): declaration is ModelDeclarationIR =>
        declaration.kind === "model" && declaration.name === "Money"
    )!;
    expect(money.description).toBe("精确的十进制金额。");
    expect(money.fields[0].description).toBe("金额，以十进制文本表示，不使用二进制浮点数。");
  });
});
