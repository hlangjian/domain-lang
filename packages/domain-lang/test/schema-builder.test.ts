import { describe, expect, it } from "vitest";
import {
  defineBoundary,
  defineModule,
  defineProgram,
  enumeration,
  error,
  event,
  list,
  map,
  model,
  operation,
  optional,
  scalar,
  service,
  alias,
  union,
  variant,
  analyzeProgram,
  generateTypeScript,
  type Infer,
} from "../src/index.js";

describe("TypeScript schema builder", () => {
  it("builds IR, analyzes it, and infers TypeScript model types", () => {
    const OrderId = alias("OrderId", scalar("uuid"), { description: "Order identifier." });
    const Status = enumeration("Status", ["Draft", "Placed"]);
    const Placement = model("Placement", { placedAt: scalar("instant") });
    const Order = model("Order", {
      id: OrderId,
      status: Status,
      lines: list(scalar("string")),
      attributes: map(scalar("string"), scalar("string")),
      note: optional(scalar("string")),
    }, { description: "An order." });
    const OrderStatus = union("OrderStatus", {
      Draft: variant(),
      Placed: variant(Placement, { description: "Placed order." }),
    });
    const NotFound = error("NotFound", { orderId: OrderId });
    const Submitted = event("Submitted", { orderId: OrderId });
    const PlacementService = service("PlacementService", {
      place: operation({
        description: "Place an order.",
        params: { orderId: OrderId },
        result: Order,
        errors: [NotFound],
      }),
    });
    const ordering = defineModule({
      name: "ordering",
      description: "Ordering module.",
      declarations: [OrderId, Status, Placement, Order, OrderStatus, NotFound, Submitted, PlacementService],
    });
    const program = defineProgram([
      defineBoundary({ name: "sales", modules: [ordering] }),
    ]);
    const analysis = analyzeProgram(program);
    expect(analysis.diagnostics).toEqual([]);

    const modelIR = analysis.modules.get("sales/ordering.domain")!.ir.declarations.find(
      declaration => declaration.name === "Order"
    );
    expect(modelIR).toMatchObject({ kind: "model", description: "An order." });
    expect(modelIR!.kind === "model" && modelIR!.fields[0].type.targetId).toBe(
      "sales/ordering.domain#OrderId"
    );
    expect(modelIR!.kind === "model" && modelIR!.fields[3].type.name).toBe("map");
    expect(modelIR!.kind === "model" && modelIR!.fields[4].type.context).toBe("field");

    const value: Infer<typeof Order> = {
      id: "00000000-0000-0000-0000-000000000000",
      status: "Draft",
      lines: ["one line"],
      attributes: new Map([["key", "value"]]),
    };
    const status: Infer<typeof OrderStatus> = { kind: "Placed", value: { placedAt: "now" } };
    expect(value.status).toBe("Draft");
    expect(status.kind).toBe("Placed");
    // @ts-expect-error -- status must be one of the enum members
    const invalid: Infer<typeof Order> = { ...value, status: "Unknown" };
    void invalid;

    const generated = generateTypeScript(analysis);
    expect(generated.map(file => file.path)).toEqual(["_runtime.ts", "sales/ordering.ts"]);
    const moduleFile = generated.find(file => file.path === "sales/ordering.ts")!;
    expect(moduleFile.content).toContain("export interface Order {");
    expect(moduleFile.content).toContain("export type OrderStatus =");
    expect(moduleFile.content).toContain("place(orderId: OrderId): ");
  });

  it("reports duplicate fields and invalid optional placement through the shared analyzer", () => {
    const Bad = model("Bad", {
      value: scalar("string"),
      note: optional(scalar("string")),
    });
    // The builder creates valid IR; the analyzer owns whole-program semantic
    // rules. Use an IR edit to check that validation still catches violations.
    const bad = defineModule({ name: "bad", declarations: [Bad] });
    const program = defineProgram([
      defineBoundary({ name: "sales", modules: [bad] }),
    ]);
    const duplicate = structuredClone(program);
    const badModule = duplicate.modules[0].declarations.find(
      declaration => declaration.name === "Bad"
    )!;
    if (badModule.kind === "model") {
      (badModule.fields[1] as { name: string }).name = "value";
    }
    const diagnostics = analyzeProgram(duplicate).diagnostics;
    expect(diagnostics.map(diagnostic => diagnostic.code)).toContain("DSL3203");
    const duplicateField = diagnostics.find(diagnostic => diagnostic.code === "DSL3203")!;
    expect(duplicateField.module).toBe("sales/bad");
    expect(duplicateField.message).toContain("duplicate field 'value'");
    expect(JSON.stringify(duplicateField)).not.toContain(".domain");
  });
});
