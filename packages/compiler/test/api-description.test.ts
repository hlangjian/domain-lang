import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { EmptyFileSystem, URI } from "langium";
import { parseHelper } from "langium/test";
import type { ApiDecl, DomainFile } from "../src/language/generated/ast.js";
import { createDomainServices } from "../src/language/domain-module.js";
import { analyzeProject } from "../src/language/project-analysis.js";
import { resolveEndpointReference } from "../src/ir/analyze.js";
import { loadProject } from "../src/project/load-project.js";

async function parse(path: string, text: string): Promise<DomainFile> {
  const services = createDomainServices(EmptyFileSystem).domain;
  const parseText = parseHelper<DomainFile>(services);
  const document = await parseText(text, {
    documentUri: `file:///workspace/${path}`,
  });
  expect(document.parseResult.lexerErrors).toEqual([]);
  expect(document.parseResult.parserErrors).toEqual([]);
  return document.parseResult.value;
}

function source(path: string, ast: DomainFile) {
  return { path, boundary: path.split("/")[0], ast };
}

const validEndpoint = `
type OrderId = uuid

model Order {
  id: OrderId
}

error OrderNotFound {
  orderId: OrderId
}

endpoint getOrder {
  GET "/orders/{orderId}"

  request {
    path {
      orderId: OrderId
    }

    query {
      includeLines?: bool
    }

    headers {
      "Accept-Language"?: string
      "X-Request-Id": string
    }
  }

  responses {
    Ok {
      content-type "application/json"
      status-code 200
      headers {
        ETag: string
      }
      body Order
    }

    NotFound {
      content-type "application/problem+json"
      status-code 404
      body OrderNotFound
    }

    NoContent {
      status-code 204
    }
  }
}
`;

describe("experimental endpoint/API declarations", () => {
  it("parses, converts, and analyzes an endpoint with request/response structure", async () => {
    const ast = await parse("sales/get-order.api", validEndpoint);
    const module = analyzeProject([source("sales/get-order.api", ast)]).modules.get(
      "sales/get-order.api"
    )!;
    expect(module.name).toBe("get-order");
    expect(module.endpoints.size).toBe(1);
    expect(module.endpoints.get("getOrder")).toBeDefined();

    const endpoint = module.ir.endpoints?.[0];
    expect(endpoint?.method).toBe("GET");
    expect(endpoint?.path).toBe("/orders/{orderId}");
    expect(endpoint?.request.path.map(parameter => parameter.name)).toEqual(["orderId"]);
    expect(endpoint?.request.query).toEqual([
      expect.objectContaining({ name: "includeLines", required: false }),
    ]);
    expect(endpoint?.request.headers).toEqual([
      expect.objectContaining({ name: "Accept-Language", required: false }),
      expect.objectContaining({ name: "X-Request-Id", required: true }),
    ]);
    expect(endpoint?.responses.map(response => response.statusCode)).toEqual([200, 404, 204]);
    expect(endpoint?.responses[0].contentType).toBe("application/json");
    expect(endpoint?.responses[0].headers[0].name).toBe("ETag");
    expect(endpoint?.responses[2].contentType).toBeUndefined();
    expect(endpoint?.responses[2].body).toBeUndefined();

    expect(analyzeProject([source("sales/get-order.api", ast)]).diagnostics).toEqual([]);
  });

  it("requires path placeholders and request.path declarations to match", async () => {
    const ast = await parse(
      "sales/bad-path.api",
      `
type OrderId = uuid
type TenantId = uuid

endpoint broken {
  GET "/orders/{orderId}"
  request {
    path {
      id: OrderId
      tenantId: TenantId
    }
  }
  responses {
    Ok { content-type "application/json" status-code 200 body string }
  }
}
`
    );
    const diagnostics = analyzeProject([source("sales/bad-path.api", ast)]).diagnostics;
    expect(diagnostics.map(diagnostic => diagnostic.code)).toEqual(
      expect.arrayContaining(["DSL6002", "DSL6003"])
    );
    expect(diagnostics.find(diagnostic => diagnostic.code === "DSL6002")?.message).toContain(
      "orderId"
    );
    expect(
      diagnostics
        .filter(diagnostic => diagnostic.code === "DSL6003")
        .some(diagnostic => diagnostic.message.includes("tenantId"))
    ).toBe(true);
  });

  it("rejects non-scalar path parameter types and reserved response headers", async () => {
    const ast = await parse(
      "sales/bad-types.api",
      `
model Order {
  id: uuid
}

endpoint bad {
  GET "/orders/{order}"
  request {
    path { order: Order }
  }
  responses {
    Ok {
      content-type "application/json"
      status-code 200
      headers { "Content-Type": string }
      body Order
    }
  }
}
`
    );
    const diagnostics = analyzeProject([source("sales/bad-types.api", ast)]).diagnostics;
    expect(diagnostics.map(diagnostic => diagnostic.code)).toEqual(
      expect.arrayContaining(["DSL6005", "DSL6008"])
    );
  });

  it("diagnoses invalid response status, content-type/body pairing, and duplicate keys", async () => {
    const ast = await parse(
      "sales/bad-responses.api",
      `
model Order { id: uuid }

endpoint bad {
  GET "/orders"
  request {}
  responses {
    BadStatus {
      content-type "application/json"
      status-code 999
      body Order
    }
    MissingContentType {
      status-code 200
      body Order
    }
    FirstOk {
      content-type "application/json"
      status-code 200
      body Order
    }
    SecondOk {
      content-type "application/json"
      status-code 200
      body Order
    }
  }
}
`
    );
    const diagnostics = analyzeProject([source("sales/bad-responses.api", ast)]).diagnostics;
    expect(diagnostics.map(diagnostic => diagnostic.code)).toEqual(
      expect.arrayContaining(["DSL6009", "DSL6011", "DSL6012"])
    );
  });

  it("combines endpoints imported from different files into one api", async () => {
    const models = await parse(
      "sales/models.domain",
      `type OrderId = uuid
model Order { id: OrderId }
`
    );
    const getOrder = await parse(
      "sales/get-order.api",
      `import { Order, OrderId } from "./models"
endpoint getOrder {
  GET "/orders/{orderId}"
  request { path { orderId: OrderId } }
  responses { Ok { content-type "application/json" status-code 200 body Order } }
}
`
    );
    const listOrders = await parse(
      "sales/list-orders.api",
      `import { Order } from "./models"
endpoint listOrders {
  GET "/orders"
  request {}
  responses { Ok { content-type "application/json" status-code 200 body list<Order> } }
}
`
    );
    const orderApi = await parse(
      "sales/order-api.api",
      `import { getOrder } from "./get-order.api"
import { listOrders } from "./list-orders.api"
api OrderApi {
  endpoints { getOrder, listOrders }
}
`
    );
    const sources = [
      source("sales/models.domain", models),
      source("sales/get-order.api", getOrder),
      source("sales/list-orders.api", listOrders),
      source("sales/order-api.api", orderApi),
    ];
    const analysis = analyzeProject(sources);
    expect(analysis.diagnostics).toEqual([]);
    const apiModule = analysis.modules.get("sales/order-api.api")!;
    expect(apiModule.ir.apis?.[0].endpointRefs.map(reference => reference.name)).toEqual([
      "getOrder",
      "listOrders",
    ]);
    expect(apiModule.endpoints.size).toBe(0);
    expect(resolveEndpointReference(apiModule, "getOrder")?.declaration.name).toBe("getOrder");
    expect(resolveEndpointReference(apiModule, "listOrders")?.module.path).toBe(
      "sales/list-orders.api"
    );
  });

  it("detects unresolved, repeated, and conflicting endpoint references in an api", async () => {
    const ast = await parse(
      "sales/conflict.api",
      `
type OrderId = uuid

endpoint byId {
  GET "/orders/{id}"
  request { path { id: OrderId } }
  responses { Ok { content-type "application/json" status-code 200 body string } }
}

endpoint byKey {
  GET "/orders/{key}"
  request { path { key: OrderId } }
  responses { Ok { content-type "application/json" status-code 200 body string } }
}

api ShopApi {
  endpoints { byId, byKey, byId, missing }
}
`
    );
    const diagnostics = analyzeProject([source("sales/conflict.api", ast)]).diagnostics;
    expect(diagnostics.map(diagnostic => diagnostic.code)).toEqual(
      expect.arrayContaining(["DSL6014", "DSL6015", "DSL6017"])
    );
  });

  it("accepts request content-type with a body and rejects a mismatched pair", async () => {
    const valid = await parse(
      "sales/create-order.api",
      `
model CreateOrder { note: string }
model Order { id: uuid }

endpoint createOrder {
  POST "/orders"
  request {
    content-type "application/json"
    body CreateOrder
  }
  responses {
    Created {
      content-type "application/json"
      status-code 201
      body Order
    }
  }
}
`
    );
    const validModule = analyzeProject([source("sales/create-order.api", valid)]).modules.get(
      "sales/create-order.api"
    )!;
    expect(validModule.ir.endpoints?.[0].request.contentType).toBe("application/json");
    expect(validModule.ir.endpoints?.[0].request.body?.name).toBe("CreateOrder");
    expect(analyzeProject([source("sales/create-order.api", valid)]).diagnostics).toEqual([]);

    const invalid = await parse(
      "sales/bad-request.api",
      `
model CreateOrder { note: string }

endpoint createOrder {
  POST "/orders"
  request { body CreateOrder }
  responses {
    Accepted { status-code 202 }
  }
}
`
    );
    expect(
      analyzeProject([source("sales/bad-request.api", invalid)]).diagnostics
        .filter(diagnostic => diagnostic.code === "DSL6011")
        .some(diagnostic => diagnostic.message.startsWith("request of endpoint"))
    ).toBe(true);
  });

  it("loads .api endpoint files through the project loader", async () => {
    const loaded = await loadProject(resolve("examples/api-flow/domain.config.json"));
    expect(loaded.diagnostics).toEqual([]);
    expect(loaded.files.map(file => file.projectPath)).toEqual([
      "shop/get_order.api",
      "shop/list_orders.api",
      "shop/models.domain",
      "shop/order_api.api",
    ]);
    const apiModule = loaded.analysis.modules.get("shop/order_api.api")!;
    expect(apiModule.ir.apis?.[0].endpointRefs.map(reference => reference.name)).toEqual([
      "getOrder",
      "listOrders",
    ]);
    expect(apiModule.endpoints.size).toBe(0);
  });

  it("resolves endpoint references through the Langium workspace scope", async () => {
    const { shared } = createDomainServices(EmptyFileSystem);
    const documents = shared.workspace.LangiumDocuments;
    documents.createDocument(
      URI.parse("file:///workspace/sales/get-order.api"),
      `endpoint getOrder {
  GET "/orders"
  request {}
  responses { Ok { content-type "application/json" status-code 200 body string } }
}
`
    );
    const apiDocument = documents.createDocument(
      URI.parse("file:///workspace/sales/order-api.api"),
      `import { getOrder } from "./get-order.api"
api OrderApi {
  endpoints { getOrder }
}
`
    );
    await shared.workspace.DocumentBuilder.build(documents.all.toArray(), {
      validation: true,
    });
    const file = apiDocument.parseResult.value as DomainFile;
    const api = file.declarations.find(
      (declaration): declaration is ApiDecl => declaration.$type === "ApiDecl"
    )!;
    expect(api.endpoints[0].ref?.name).toBe("getOrder");
    expect(apiDocument.diagnostics ?? []).toEqual([]);
  });
});
