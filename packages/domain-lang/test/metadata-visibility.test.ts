import { describe, expect, it } from "vitest";
import { validate } from "@scalar/openapi-parser";
import {
  analyzeProgram,
  api,
  apiKeySecurity,
  defineBoundary,
  defineModule,
  defineProgram,
  endpoint,
  generateOpenApi32,
  model,
  openIdConnectSecurity,
  optional,
  publicNamesByBoundary,
  scalar,
  securityFilter,
  type Infer,
} from "../src/index.js";

describe("boundary visibility", () => {
  function buildProgram(includeApi: boolean) {
    const Money = model("Money", { amount: scalar("decimal") });
    const getMoney = endpoint("/money", {
      name: "getMoney",
      method: "GET",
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
    const SalesBoundary = defineBoundary({
      name: "sales",
      ...(includeApi ? { exportedApis: [MoneyApi] } : {}),
    });
    const BillingBoundary = defineBoundary({ name: "billing" });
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
        ], [SalesBoundary, BillingBoundary])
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
    expect(diagnostic.message).toContain("exported event or API");
    expect(diagnostic.message).not.toContain(".domain");
    expect(JSON.stringify(diagnostic)).not.toContain(".domain");
  });
});

describe("builder metadata and validation", () => {
  it("carries field and declaration metadata into IR and OpenAPI", async () => {
    const Order = model(
      "Order",
      {
        id: scalar("uuid", {
          description: "Order identifier.",
          deprecated: true,
          examples: ["00000000-0000-0000-0000-000000000000"],
          constraints: { pattern: "^[0-9a-f-]+$" },
          annotations: { ui: { hidden: true } },
        }),
        total: scalar("decimal", {
          default: "0",
          constraints: { minimum: 0 },
        }),
        note: optional(
          scalar("string", {
            description: "Optional note.",
            constraints: { maxLength: 200 },
          }),
          { deprecated: true }
        ),
      },
      {
        description: "An order.",
        deprecated: true,
        examples: [{ id: "00000000-0000-0000-0000-000000000000", total: "0" }],
        annotations: { owner: "sales" },
      }
    );
    const getOrder = endpoint("/orders/{id}", {
      name: "getOrder",
      summary: "Get one order",
      operationId: "orders.get",
      description: "Returns one order.",
      tags: ["orders"],
      deprecated: true,
      method: "GET",
      request: { path: { id: scalar("uuid") } },
      responses: {
        Ok: {
          statusCode: 200,
          contentType: "application/json",
          body: Order,
        },
      },
    });
    const ApiKeyAuth = apiKeySecurity({
      name: "ApiKeyAuth",
      in: "header",
      parameterName: "X-API-Key",
      description: "API key.",
    });
    const OidcAuth = openIdConnectSecurity({
      name: "Oidc",
      openIdConnectUrl: "https://example.com/.well-known/openid-configuration",
      scopes: ["orders.read"] as const,
    });
    const OrdersApi = api({
      name: "OrdersApi",
      endpoints: [getOrder],
      securityFilters: [
        securityFilter(ApiKeyAuth, { endpoints: [getOrder] }),
        securityFilter(OidcAuth, {
          endpoints: [getOrder],
          scopes: ["orders.read"],
          accessToken: { format: "jwt" },
        }),
      ],
    });
    const ShopBoundary = defineBoundary({
      name: "shop",
      exportedApis: [OrdersApi],
    });
    const program = defineProgram([
      defineModule({
        boundary: "shop",
        name: "orders",
        declarations: [Order],
        endpoints: [getOrder],
        apis: [OrdersApi],
      }),
    ], [ShopBoundary]);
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
    expect(orderIR.fields[2]).toMatchObject({ deprecated: true });
    expect(orderIR.fields[2].type.args[0].metadata).toMatchObject({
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
    expect(generated.document.security).toBeUndefined();
    const apiIR = analysis.modules.get("shop/orders.domain")!.ir.apis?.[0];
    expect(apiIR?.securityFilters?.[1]).toMatchObject({
      schemeName: "Oidc",
      scopes: ["orders.read"],
      accessToken: { format: "jwt" },
    });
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
      security: [{ ApiKeyAuth: [], Oidc: ["orders.read"] }],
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
      deprecated: true,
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
      scalar("string", { constraints: { minLength: -1 } })
    ).toThrow(/non-negative integer/);
    expect(() =>
      scalar("string", { constraints: { pattern: "[" } })
    ).toThrow(/valid regular expression/);
    const Oidc = openIdConnectSecurity({
      name: "Oidc",
      scopes: ["orders.read"] as const,
    });
    expect(() =>
      securityFilter(Oidc, { endpoints: [], scopes: ["orders.write" as never] })
    ).toThrow(/not declared by security scheme/);
    const ApiKey = apiKeySecurity({
      name: "ApiKeyAuth",
      in: "header",
      parameterName: "X-API-Key",
    });
    expect(() =>
      securityFilter(ApiKey, { endpoints: [], scopes: ["orders.read"] } as any)
    ).toThrow(/cannot declare scopes/);
    const compileTimeOnly = () => {
      // @ts-expect-error -- scope is not declared by OidcAuth
      securityFilter(Oidc, { endpoints: [], scopes: ["orders.write"] });
    };
    void compileTimeOnly;

    // Scalar metadata is typed against the scalar's output.
    // @ts-expect-error -- default must match scalar("int") output
    scalar("int", { default: "zero" });
  });
});
