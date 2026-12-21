import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { validate } from "@scalar/openapi-parser";
import {
  analyzeProgram,
  api,
  defineBoundary,
  defineModule,
  defineProgram,
  endpoint,
  error,
  generateOpenApi32,
  model,
  OpenApi32GenerationError,
  optional,
  scalar,
  union,
  variant,
  type DomainProgramIR,
} from "../src/index.js";
import { runCli } from "../src/cli.js";
import exampleProgram from "../examples/order-api.js";

function analyze(program: DomainProgramIR) {
  const analysis = analyzeProgram(program);
  expect(analysis.diagnostics).toEqual([]);
  return analysis;
}

describe("OpenAPI 3.2 generator", () => {
  it("generates a valid 3.2 document from the TS builder example", async () => {
    const analysis = analyze(exampleProgram);
    const [generated] = generateOpenApi32(analysis, { apiVersion: "1.2.3" });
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
      resolve("examples/openapi/OrderApi.openapi.json"),
      "utf8"
    );
    expect(generateOpenApi32(analysis)[0].content).toBe(checkedIn);
  });

  it("maps unions and same-status content alternatives", async () => {
    const Cat = model("Cat", { name: scalar("string") });
    const Dog = model("Dog", { name: scalar("string") });
    const Pet = union("Pet", { Cat: variant(Cat), Dog: variant(Dog) });
    const getPet = endpoint("/pets/{id}", {
      name: "getPet",
      method: "GET",
      request: { path: { id: scalar("uuid") } },
      responses: {
        OkJson: {
          statusCode: 200,
          contentType: "application/json",
          headers: { "X-Rate": optional(scalar("int")) },
          body: Pet,
        },
        OkText: {
          statusCode: 200,
          contentType: "text/plain",
          headers: { "X-Rate": optional(scalar("int")) },
          body: scalar("string"),
        },
      },
    });
    const PetApi = api({ name: "PetApi", endpoints: [getPet] });
    const PetBoundary = defineBoundary({ name: "sales", exportedApis: [PetApi] });
    const analysis = analyze(
      defineProgram([
        defineModule({
          boundary: "sales",
          name: "pet",
          declarations: [Cat, Dog, Pet],
          endpoints: [getPet],
          apis: [PetApi],
        }),
      ], [PetBoundary])
    );
    const [generated] = generateOpenApi32(analysis, { apiVersion: "1.0.0" });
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
    expect((await validate(generated.document)).valid).toBe(true);
  });

  it("reports response shapes OpenAPI 3.2 cannot represent faithfully", () => {
    const bad = endpoint("/bad", {
      name: "bad",
      method: "GET",
      responses: {
        Json: {
          statusCode: 200,
          contentType: "application/json",
          headers: { "X-Only-Json": scalar("string") },
          body: scalar("string"),
        },
        Text: {
          statusCode: 200,
          contentType: "text/plain",
          body: scalar("string"),
        },
      },
    });
    const BadApi = api({ name: "BadApi", endpoints: [bad] });
    const BadBoundary = defineBoundary({ name: "sales", exportedApis: [BadApi] });
    const analysis = analyze(
      defineProgram([
        defineModule({
          boundary: "sales",
          name: "problem",
          declarations: [],
          endpoints: [bad],
          apis: [BadApi],
        }),
      ], [BadBoundary])
    );
    expect(() => generateOpenApi32(analysis)).toThrowError(OpenApi32GenerationError);
    expect(() => generateOpenApi32(analysis)).toThrow(/same-status responses with different headers/);
  });

  it("exposes OpenAPI generation through the Langium-free CLI", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "domain-openapi-"));
    try {
      const stdout: string[] = [];
      const stderr: string[] = [];
      const code = await runCli(
        [
          "openapi",
          "--schema",
          resolve("examples/order-api.ts"),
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
    const SearchRequest = model("SearchRequest", { text: scalar("string") });
    const SearchResult = model("SearchResult", { found: scalar("int") });
    const traceMe = endpoint("/trace", {
      name: "traceMe",
      method: "TRACE",
      responses: { Ok: { statusCode: 204 } },
    });
    const querySearch = endpoint("/search", {
      name: "querySearch",
      method: "QUERY",
      request: { contentType: "application/json", body: SearchRequest },
      responses: {
        Ok: {
          statusCode: 200,
          contentType: "application/json",
          body: SearchResult,
        },
      },
    });
    const MethodsApi = api({ name: "MethodsApi", endpoints: [traceMe, querySearch] });
    const MethodsBoundary = defineBoundary({
      name: "sales",
      exportedApis: [MethodsApi],
    });
    const analysis = analyze(
      defineProgram([
        defineModule({
          boundary: "sales",
          name: "methods",
          declarations: [SearchRequest, SearchResult],
          endpoints: [traceMe, querySearch],
          apis: [MethodsApi],
        }),
      ], [MethodsBoundary])
    );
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
