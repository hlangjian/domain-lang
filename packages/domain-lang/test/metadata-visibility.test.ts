import { describe, expect, it } from "vitest";
import { validate } from "@scalar/openapi-parser";
import {
  analyzeProgram,
  api,
  apiKeySecurity,
  defineModule,
  defineProgram,
  endpoint,
  generateOpenApi32,
  model,
  openIdConnectSecurity,
  optional,
  publicNamesByBoundary,
  scalar,
  securityRequirement,
  withMetadata,
  type Infer,
} from "../src/index.js";

describe("boundary visibility", () => {
  function buildProgram(includeApi: boolean) {
    const Money = model("Money", { amount: scalar("decimal") });
    const getMoney = endpoint({
      name: "getMoney",
      method: "GET",
      path: "/money",
      responses: {
        Ok: {
          statusCode: 200,
          contentType: "application/json",
          body: Money,
        },
      },
    });
    const MoneyApi = api({ name: "MoneyApi", endpoints: [getMoney] });
    const BillingView = model("BillingView", { money: Money });
    return {
      Money,
      analysis: analyzeProgram(
        defineProgram([
          defineModule({
            boundary: "sales",
            name: "money",
            declarations: [Money],
            endpoints: [getMoney],
            apis: includeApi ? [MoneyApi] : [],
          }),
          defineModule({
            boundary: "billing",
            name: "consumer",
            declarations: [BillingView],
          }),
        ])
      ),
    };
  }

  it("treats types reachable from API signatures as public", () => {
    const { analysis } = buildProgram(true);
    expect(analysis.diagnostics).toEqual([]);
    expect(publicNamesByBoundary(analysis).sales).toContain("sales/money.Money");
  });

  it("still rejects private types from another boundary and reports a logical path", () => {
    const { analysis } = buildProgram(false);
    const diagnostic = analysis.diagnostics.find(item => item.code === "DSL4002");
    expect(diagnostic).toBeDefined();
    if (!diagnostic) {
      throw new Error("expected a visibility diagnostic");
    }
    expect(diagnostic.module).toBe("billing/consumer");
    expect(diagnostic.message).toContain("sales/money#Money");
    expect(diagnostic.message).toContain("public event or API");
    expect(diagnostic.message).not.toContain(".domain");
    expect(JSON.stringify(diagnostic)).not.toContain(".domain");
  });
});

describe("builder metadata and validation", () => {
  it("carries field and declaration metadata into IR and OpenAPI", async () => {
    const Order = model(
      "Order",
      {
        id: withMetadata(scalar("uuid"), {
          description: "Order identifier.",
          deprecated: true,
          examples: ["00000000-0000-0000-0000-000000000000"],
          constraints: { pattern: "^[0-9a-f-]+$" },
          annotations: { ui: { hidden: true } },
        }),
        total: withMetadata(scalar("decimal"), {
          default: "0",
          constraints: { minimum: 0 },
        }),
        note: withMetadata(optional(scalar("string")), {
          description: "Optional note.",
          constraints: { maxLength: 200 },
        }),
      },
      {
        description: "An order.",
        deprecated: true,
        examples: [{ id: "00000000-0000-0000-0000-000000000000", total: "0" }],
        annotations: { owner: "sales" },
      }
    );
    const getOrder = endpoint({
      name: "getOrder",
      summary: "Get one order",
      operationId: "orders.get",
      description: "Returns one order.",
      tags: ["orders"],
      deprecated: true,
      security: [securityRequirement({ ApiKeyAuth: [] })],
      method: "GET",
      path: "/orders/{id}",
      request: { path: { id: scalar("uuid") } },
      responses: {
        Ok: {
          statusCode: 200,
          contentType: "application/json",
          body: Order,
        },
      },
    });
    const OrdersApi = api({
      name: "OrdersApi",
      endpoints: [getOrder],
      securitySchemes: [
        apiKeySecurity({
          name: "ApiKeyAuth",
          in: "header",
          parameterName: "X-API-Key",
          description: "API key.",
        }),
        openIdConnectSecurity({
          name: "Oidc",
          openIdConnectUrl: "https://example.com/.well-known/openid-configuration",
        }),
      ],
      security: [securityRequirement({ ApiKeyAuth: [] })],
    });
    const program = defineProgram([
      defineModule({
        boundary: "shop",
        name: "orders",
        declarations: [Order],
        endpoints: [getOrder],
        apis: [OrdersApi],
      }),
    ]);
    const analysis = analyzeProgram(program);
    expect(analysis.diagnostics).toEqual([]);

    const orderIR = analysis.symbols.find(symbol => symbol.name === "Order")!
      .declaration as Extract<(typeof program.modules)[number]["declarations"][number], { kind: "model" }>;
    expect(orderIR).toMatchObject({
      description: "An order.",
      deprecated: true,
      examples: [{ id: "00000000-0000-0000-0000-000000000000", total: "0" }],
      annotations: { owner: "sales" },
    });
    expect(orderIR.fields[0]).toMatchObject({
      description: "Order identifier.",
      deprecated: true,
      examples: ["00000000-0000-0000-0000-000000000000"],
      constraints: { pattern: "^[0-9a-f-]+$" },
      annotations: { ui: { hidden: true } },
    });
    expect(orderIR.fields[1]).toMatchObject({
      default: "0",
      constraints: { minimum: 0 },
    });
    expect(orderIR.fields[2]).toMatchObject({
      description: "Optional note.",
      constraints: { maxLength: 200 },
    });
    const value: Infer<typeof Order> = {
      id: "00000000-0000-0000-0000-000000000000",
      total: "0",
    };
    void value;

    const [generated] = generateOpenApi32(analysis, { apiVersion: "2.0.0" });
    expect((await validate(generated.document)).valid).toBe(true);
    expect(generated.document.security).toEqual([{ ApiKeyAuth: [] }]);
    expect(generated.document.components.securitySchemes).toEqual({
      ApiKeyAuth: {
        type: "apiKey",
        in: "header",
        name: "X-API-Key",
        description: "API key.",
      },
      Oidc: {
        type: "openIdConnect",
        openIdConnectUrl: "https://example.com/.well-known/openid-configuration",
      },
    });
    const operation = (generated.document.paths["/orders/{id}"] as any).get;
    expect(operation).toMatchObject({
      operationId: "orders.get",
      summary: "Get one order",
      description: "Returns one order.",
      deprecated: true,
      tags: ["orders"],
      security: [{ ApiKeyAuth: [] }],
    });
    const orderSchema = generated.document.components.schemas.Order as any;
    expect(orderSchema).toMatchObject({
      description: "An order.",
      deprecated: true,
      examples: [{ id: "00000000-0000-0000-0000-000000000000", total: "0" }],
    });
    expect(orderSchema.properties.id).toMatchObject({
      description: "Order identifier.",
      deprecated: true,
      examples: ["00000000-0000-0000-0000-000000000000"],
      pattern: "^[0-9a-f-]+$",
    });
    expect(orderSchema.properties.total).toMatchObject({
      default: "0",
      minimum: 0,
    });
    expect(orderSchema.properties.note).toMatchObject({
      description: "Optional note.",
      maxLength: 200,
    });
    expect(orderSchema.required).toEqual(["id", "total"]);
  });

  it("validates builder metadata and locally decidable invariants early", () => {
    const Thing = model("Thing", { id: scalar("string") });
    expect(() =>
      defineModule({
        boundary: "sales",
        name: "duplicate",
        declarations: [Thing, model("Thing", {})],
      })
    ).toThrow(/duplicate declaration 'Thing'/);
    expect(() =>
      defineProgram([
        defineModule({ boundary: "sales", name: "same", declarations: [] }),
        defineModule({ boundary: "sales", name: "same", declarations: [] }),
      ])
    ).toThrow(/duplicate module 'sales\/same'/);
    expect(() =>
      withMetadata(scalar("string"), { constraints: { minLength: -1 } })
    ).toThrow(/non-negative integer/);
    expect(() =>
      withMetadata(scalar("string"), { constraints: { pattern: "[" } })
    ).toThrow(/valid regular expression/);
    expect(() =>
      api({ name: "BadApi", endpoints: [], security: [securityRequirement({ missing: [] })] })
    ).toThrow(/undeclared scheme 'missing'/);

    // The generic metadata wrapper preserves Infer and checks default/examples.
    // @ts-expect-error -- default must match scalar("int") output
    withMetadata(scalar("int"), { default: "zero" });
  });
});
