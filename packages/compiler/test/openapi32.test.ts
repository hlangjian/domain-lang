import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { EmptyFileSystem } from "langium";
import { parseHelper } from "langium/test";
import { validate } from "@scalar/openapi-parser";
import { createDomainServices } from "../src/language/domain-module.js";
import type { DomainFile } from "../src/language/generated/ast.js";
import { analyzeProject } from "../src/language/project-analysis.js";
import { loadProject } from "../src/project/load-project.js";
import {
  generateOpenApi32,
  OpenApi32GenerationError,
} from "../src/generators/openapi32.js";
import { runCli } from "../src/cli.js";

async function analyze(path: string, text: string) {
  const services = createDomainServices(EmptyFileSystem).domain;
  const parse = parseHelper<DomainFile>(services);
  const document = await parse(text, {
    documentUri: `file:///workspace/${path}`,
  });
  expect(document.parseResult.lexerErrors).toEqual([]);
  expect(document.parseResult.parserErrors).toEqual([]);
  return analyzeProject([
    { path, boundary: path.split("/")[0], ast: document.parseResult.value },
  ]);
}

describe("OpenAPI 3.2 generator experiment", () => {
  it("generates a valid 3.2 document from the API example", async () => {
    const loaded = await loadProject(resolve("examples/api-flow/domain.config.json"));
    expect(loaded.diagnostics).toEqual([]);
    const [generated] = generateOpenApi32(loaded.analysis, { apiVersion: "1.2.3" });
    expect(generated.apiName).toBe("OrderApi");
    expect(generated.path).toBe("OrderApi.openapi.json");
    expect(generated.document.openapi).toBe("3.2.0");
    expect(generated.document.info).toEqual({
      title: "OrderApi",
      version: "1.2.3",
    });

    const validation = await validate(generated.document);
    expect(validation.valid).toBe(true);
    if (!validation.valid) {
      throw new Error(JSON.stringify(validation.errors));
    }
    expect(validation.version).toBe("3.2");

    const paths = generated.document.paths as Record<string, Record<string, any>>;
    expect(Object.keys(paths)).toEqual(["/orders/{orderId}", "/orders"]);
    const operation = paths["/orders/{orderId}"].get;
    expect(operation.operationId).toBe("getOrder");
    expect(operation.parameters[0]).toEqual({
      name: "orderId",
      in: "path",
      required: true,
      schema: { $ref: "#/components/schemas/OrderId" },
    });
    expect(operation.responses["200"].headers.ETag.required).toBe(true);
    expect(operation.responses["200"].content["application/json"].schema).toEqual({
      $ref: "#/components/schemas/Order",
    });
    expect(operation.responses["404"].content["application/problem+json"].schema).toEqual({
      $ref: "#/components/schemas/OrderNotFound",
    });

    const orderSchema = generated.document.components.schemas.Order as Record<string, any>;
    expect(orderSchema.type).toBe("object");
    expect(orderSchema.required).toEqual(["id", "status"]);
    expect(orderSchema.properties.note).toEqual({ type: "string" });
    expect(generated.document.components.schemas.OrderStatus).toEqual({
      type: "string",
      enum: ["Draft", "Placed"],
    });

    const checkedIn = readFileSync(
      resolve("examples/api-flow/openapi/OrderApi.openapi.json"),
      "utf8"
    );
    expect(generateOpenApi32(loaded.analysis)[0].content).toBe(checkedIn);
  });

  it("maps unions and same-status content alternatives", async () => {
    const analysis = await analyze(
      "sales/pet.api",
      `
model Cat { name: string }
model Dog { name: string }
union Pet {
  Cat(Cat)
  Dog(Dog)
}

endpoint getPet {
  GET "/pets/{id}"
  request {
    path { id: uuid }
  }
  responses {
    OkJson {
      content-type "application/json"
      status-code 200
      headers { "X-Rate"?: int }
      body Pet
    }
    OkText {
      content-type "text/plain"
      status-code 200
      headers { "X-Rate"?: int }
      body string
    }
  }
}

api PetApi {
  endpoints { getPet }
}
`
    );
    expect(analysis.diagnostics).toEqual([]);
    const [generated] = generateOpenApi32(analysis, { apiVersion: "1.0.0" });
    expect(generated.document.openapi).toBe("3.2.0");
    const paths = generated.document.paths as Record<string, Record<string, any>>;
    const response = paths["/pets/{id}"].get.responses["200"];
    expect(Object.keys(response.content)).toEqual(["application/json", "text/plain"]);
    expect(response.content["application/json"].schema).toEqual({
      $ref: "#/components/schemas/Pet",
    });
    expect(response.content["text/plain"].schema).toEqual({ type: "string" });
    const petSchema = generated.document.components.schemas.Pet as Record<string, any>;
    expect(petSchema.oneOf).toHaveLength(2);
    expect(petSchema.oneOf[0].properties.kind).toEqual({ const: "Cat", type: "string" });
    const validation = await validate(generated.document);
    expect(validation.valid).toBe(true);
  });

  it("reports response shapes OpenAPI 3.2 cannot represent faithfully", async () => {
    const analysis = await analyze(
      "sales/problem.api",
      `
endpoint bad {
  GET "/bad"
  request {}
  responses {
    Json {
      content-type "application/json"
      status-code 200
      headers { "X-Only-Json": string }
      body string
    }
    Text {
      content-type "text/plain"
      status-code 200
      body string
    }
  }
}

api BadApi {
  endpoints { bad }
}
`
    );
    expect(analysis.diagnostics).toEqual([]);
    expect(() => generateOpenApi32(analysis)).toThrowError(OpenApi32GenerationError);
    expect(() => generateOpenApi32(analysis)).toThrow(/same-status responses with different headers/);
  });

  it("exposes OpenAPI generation through the CLI", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "domain-openapi-"));
    try {
      const stdout: string[] = [];
      const stderr: string[] = [];
      const code = await runCli(
        [
          "openapi",
          "--config",
          resolve("examples/api-flow/domain.config.json"),
          "--out",
          outDir,
          "--api-version",
          "9.9.9",
          "--json",
        ],
        {
          stdout: text => stdout.push(text),
          stderr: text => stderr.push(text),
        }
      );
      expect(stderr).toEqual([]);
      expect(code).toBe(0);
      const result = JSON.parse(stdout.join("\n"));
      expect(result.generator).toBe("openapi3.2");
      expect(result.files.map((file: { path: string }) => file.path)).toEqual([
        "OrderApi.openapi.json",
      ]);
      const document = JSON.parse(readFileSync(join(outDir, "OrderApi.openapi.json"), "utf8"));
      expect(document.openapi).toBe("3.2.0");
      expect(document.info.version).toBe("9.9.9");
      expect((await validate(document)).valid).toBe(true);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("maps QUERY and TRACE and a typed request body with OpenAPI 3.2", async () => {
    const analysis = await analyze(
      "sales/methods.api",
      `
model SearchRequest { text: string }
model SearchResult { found: int }

endpoint traceMe {
  TRACE "/trace"
  request {}
  responses {
    Ok { status-code 204 }
  }
}

endpoint querySearch {
  QUERY "/search"
  request {
    content-type "application/json"
    body SearchRequest
  }
  responses {
    Ok { content-type "application/json" status-code 200 body SearchResult }
  }
}

api MethodsApi {
  endpoints { traceMe, querySearch }
}
`
    );
    expect(analysis.diagnostics).toEqual([]);
    const [generated] = generateOpenApi32(analysis);
    const paths = generated.document.paths as Record<string, Record<string, any>>;
    expect(paths["/trace"].trace.responses["204"]).toBeDefined();
    const queryOperation = paths["/search"].query;
    expect(queryOperation.requestBody).toEqual({
      required: true,
      content: {
        "application/json": {
          schema: { $ref: "#/components/schemas/SearchRequest" },
        },
      },
    });
    expect(queryOperation.responses["200"].content["application/json"].schema).toEqual({
      $ref: "#/components/schemas/SearchResult",
    });
    expect((await validate(generated.document)).valid).toBe(true);
  });
});
