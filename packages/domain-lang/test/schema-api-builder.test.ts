import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { validate } from "@scalar/openapi-parser";
import {
  api as defineApi,
  defineBoundary,
  defineModule,
  defineProgram,
  endpoint,
  enumeration,
  error,
  list,
  model,
  optional,
  scalar,
  alias,
  analyzeProgram,
  generateOpenApi32,
  IncrementalProjectAnalyzer,
} from "../src/index.js";

function orderApiBuilders() {
  const OrderId = alias("OrderId", scalar("uuid"));
  const OrderStatus = enumeration("OrderStatus", ["Draft", "Placed"]);
  const Order = model("Order", {
    id: OrderId,
    status: OrderStatus,
    note: optional(scalar("string")),
  });
  const OrderNotFound = error("OrderNotFound", { orderId: OrderId });
  const getOrder = endpoint("/orders/{orderId}", {
    name: "getOrder",
    description: "Get one order.",
    method: "GET",
    request: {
      path: { orderId: OrderId },
      headers: { "Accept-Language": optional(scalar("string")) },
    },
    responses: {
      Ok: {
        statusCode: 200,
        contentType: "application/json",
        headers: { ETag: scalar("string") },
        body: Order,
      },
      NotFound: {
        statusCode: 404,
        contentType: "application/problem+json",
        body: OrderNotFound,
      },
    },
  });
  const listOrders = endpoint("/orders", {
    name: "listOrders",
    method: "GET",
    responses: {
      Ok: {
        statusCode: 200,
        contentType: "application/json",
        body: list(Order),
      },
    },
  });
  return {
    OrderId,
    OrderStatus,
    Order,
    OrderNotFound,
    getOrder,
    listOrders,
    models: defineModule({
      boundary: "shop",
      name: "models",
      declarations: [OrderId, OrderStatus, Order, OrderNotFound],
    }),
    endpoints: defineModule({
      boundary: "shop",
      name: "order_endpoints",
      declarations: [],
      endpoints: [getOrder, listOrders],
    }),
    api: defineApi({ name: "OrderApi", endpoints: [getOrder, listOrders] }),
  };
}

describe("TypeScript schema builder endpoint/API support", () => {
  it("builds endpoint/API IR with direct endpoint targetId across modules", async () => {
    const built = orderApiBuilders();
    const apiModule = defineModule({
      boundary: "shop",
      name: "order_api",
      declarations: [],
      apis: [built.api],
    });
    const ShopBoundary = defineBoundary({ name: "shop", exportedApis: [built.api] });
    const program = defineProgram(
      [built.models, built.endpoints, apiModule],
      [ShopBoundary]
    );
    const analysis = analyzeProgram(program);
    expect(analysis.diagnostics).toEqual([]);

    const endpointModule = analysis.modules.get("shop/order_endpoints.domain")!;
    expect(endpointModule.endpoints.size).toBe(2);
    const apiAnalysisModule = analysis.modules.get("shop/order_api.domain")!;
    expect(apiAnalysisModule.endpoints.size).toBe(0);
    const references = apiAnalysisModule.ir.apis?.[0].endpointRefs ?? [];
    expect(references.map(reference => reference.name)).toEqual(["getOrder", "listOrders"]);
    expect(references[0].targetId).toBe("shop/order_endpoints.domain#getOrder");
    expect(references[1].targetId).toBe("shop/order_endpoints.domain#listOrders");

    const [generated] = generateOpenApi32(analysis, { apiVersion: "0.1.0" });
    expect(generated.path).toBe("OrderApi.openapi.json");
    expect((await validate(generated.document)).valid).toBe(true);
    const onDisk = readFileSync(
      resolve("examples/openapi/OrderApi.openapi.json"),
      "utf8"
    );
    expect(generated.content).toBe(onDisk);
  });

  it("marks optional query/header builders with optional(...)", () => {
    const Tag = alias("Tag", scalar("string"));
    const ping = endpoint("/ping", {
      name: "ping",
      method: "GET",
      request: {
        query: { verbose: optional(scalar("bool")) },
        headers: { "X-Tag": Tag },
      },
      responses: { Ok: { statusCode: 204, headers: { "X-Tag": Tag } } },
    });
    const PingApi = defineApi({ name: "PingApi", endpoints: [ping] });
    const DemoBoundary = defineBoundary({ name: "demo", exportedApis: [PingApi] });
    const program = defineProgram([
      defineModule({
        boundary: "demo",
        name: "ping",
        declarations: [Tag],
        endpoints: [ping],
        apis: [PingApi],
      }),
    ], [DemoBoundary]);
    const analysis = analyzeProgram(program);
    expect(analysis.diagnostics).toEqual([]);
    const request = analysis.modules.get("demo/ping.domain")!.ir.endpoints![0].request;
    expect(request.query[0].required).toBe(false);
    expect(request.headers[0].required).toBe(true);
    const [generated] = generateOpenApi32(analysis);
    const operation = (generated.document.paths["/ping"] as any).get;
    expect(operation.parameters[0]).toEqual({
      name: "verbose",
      in: "query",
      required: false,
      schema: { type: "boolean" },
    });
  });

  it("keeps code-first api references valid under incremental endpoint changes", () => {
    const built = orderApiBuilders();
    const apiModule = defineModule({
      boundary: "shop",
      name: "order_api",
      declarations: [],
      apis: [built.api],
    });
    const ShopBoundary = defineBoundary({ name: "shop", exportedApis: [built.api] });
    const program = defineProgram(
      [built.models, built.endpoints, apiModule],
      [ShopBoundary]
    );
    const analyzer = new IncrementalProjectAnalyzer();
    const first = analyzer.analyze(
      program.modules.map(module => ({ module })),
      program.boundaries
    );
    expect(first.diagnostics).toEqual([]);

    // Rebuild only the endpoint module with a new description; keep the old
    // api module IR whose endpoint refs point at the same symbol ids.
    const changedGetOrder = {
      ...built.getOrder,
      description: "Get one order. (incremental)",
    };
    const changedEndpoints = defineModule({
      boundary: "shop",
      name: "order_endpoints",
      declarations: [],
      endpoints: [changedGetOrder, built.listOrders],
    });
    const changedProgram = defineProgram([built.models, changedEndpoints]);
    const originalByPath = new Map(program.modules.map(module => [module.path, module]));
    const changedModuleByPath = new Map(
      changedProgram.modules.map(module => [module.path, module])
    );
    const after = analyzer.analyze(
      [
        { module: originalByPath.get("shop/models.domain")! },
        { module: changedModuleByPath.get("shop/order_endpoints.domain")! },
        { module: originalByPath.get("shop/order_api.domain")! },
      ],
      program.boundaries
    );
    expect(after.diagnostics).toEqual([]);
    expect(analyzer.lastRun?.recomputed).toEqual(
      expect.arrayContaining(["shop/order_api.domain", "shop/order_endpoints.domain"])
    );
    const generated = generateOpenApi32(after);
    expect((generated[0].document.paths["/orders/{orderId}"] as any).get.description).toBe(
      "Get one order. (incremental)"
    );
  });
});
