import { describe, expect, it } from "vitest";
import { validate } from "@scalar/openapi-parser";
import {
  analyzeProgram,
  api,
  defineBoundary,
  defineModule,
  defineProgram,
  endpoint,
  generateOpenApi32,
  generateTypeScript,
  model,
  scalar,
  type Infer,
} from "../src/index.js";

describe("long scalar wire representation", () => {
  it("uses string in Infer, generated TypeScript and OpenAPI", async () => {
    const Ledger = model("Ledger", {
      id: scalar("long", { constraints: { minimum: 0, maximum: 100 } }),
      amount: scalar("decimal", { constraints: { minimum: 0, multipleOf: 0.01 } }),
      quantity: scalar("int", { constraints: { minimum: 0 } }),
    });
    const getLedger = endpoint("/ledger", {
      name: "getLedger",
      method: "GET",
      responses: {
        Ok: {
          statusCode: 200,
          contentType: "application/json",
          body: Ledger,
        },
      },
    });
    const LedgerApi = api({ name: "LedgerApi", endpoints: [getLedger] });
    const ledger = defineModule({
      name: "ledger",
      declarations: [Ledger],
      endpoints: [getLedger],
      apis: [LedgerApi],
    });
    const analysis = analyzeProgram(
      defineProgram([
        defineBoundary({
          name: "demo",
          modules: [ledger],
          exportedApis: [LedgerApi],
        }),
      ])
    );
    expect(analysis.diagnostics).toEqual([]);

    const value: Infer<typeof Ledger> = {
      id: "9223372036854775807",
      amount: "0.01",
      quantity: 1,
    };
    void value;
    const invalid: Infer<typeof Ledger> = {
      // @ts-expect-error -- long is a string on the JSON wire, not a number/bigint
      id: 9223372036854775807,
      amount: "0.01",
      quantity: 1,
    };
    void invalid;

    const typescript = generateTypeScript(analysis).find(file => file.path === "demo/ledger.ts")!.content;
    expect(typescript).toContain("id: string;");
    expect(typescript).not.toContain("bigint");

    const [generated] = generateOpenApi32(analysis);
    const ledgerSchema = generated.document.components.schemas.Ledger as Record<string, any>;
    expect(ledgerSchema).toMatchObject({
      properties: {
        id: { type: "string", format: "int64" },
        amount: { type: "string", format: "decimal" },
        quantity: { type: "integer", format: "int32" },
      },
    });
    expect(ledgerSchema.properties.id).not.toHaveProperty("minimum");
    expect(ledgerSchema.properties.id).not.toHaveProperty("maximum");
    expect(ledgerSchema.properties.amount).not.toHaveProperty("minimum");
    expect(ledgerSchema.properties.amount).not.toHaveProperty("multipleOf");
    expect(ledgerSchema.properties.quantity).toMatchObject({ minimum: 0 });
    expect((await validate(generated.document)).valid).toBe(true);
  });
});
