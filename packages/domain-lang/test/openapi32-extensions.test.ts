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
  model,
  optional,
  scalar,
  union,
  variant,
  type DomainProgramIR,
} from "../src/index.js";

function analyze(program: DomainProgramIR) {
  const analysis = analyzeProgram(program);
  expect(analysis.diagnostics).toEqual([]);
  return analysis;
}

function documentFor(endpointBuilder: ReturnType<typeof endpoint>) {
  const Api = api({ name: "ExtensionApi", endpoints: [endpointBuilder] });
  const module = defineModule({
    name: "extensions",
    endpoints: [endpointBuilder],
    apis: [Api],
  });
  const analysis = analyze(
    defineProgram([
      defineBoundary({
        name: "demo",
        modules: [module],
        exportedApis: [Api],
      }),
    ])
  );
  return generateOpenApi32(analysis)[0].document;
}

describe("OpenAPI 3.2 request, response and streaming extensions", () => {
  it("supports cookie parameters, optional request bodies and status-code ranges", async () => {
    const Thing = model("Thing", { name: scalar("string") });
    const Problem = model("Problem", { message: scalar("string") });
    const updateThing = endpoint("/things", {
      name: "updateThing",
      method: "POST",
      request: {
        cookies: {
          session: optional(scalar("string")),
          theme: scalar("string"),
        },
        contentType: "application/json",
        body: optional(Thing),
      },
      responses: {
        Success: {
          statusCode: "2XX",
          contentType: "application/json",
          body: Thing,
        },
        ClientError: {
          statusCode: "4XX",
          contentType: "application/json",
          body: Problem,
        },
      },
    });
    const document = documentFor(updateThing);
    const operation = (document.paths as Record<string, Record<string, any>>)[
      "/things"
    ].post;
    expect(operation.parameters).toEqual([
      {
        name: "session",
        in: "cookie",
        required: false,
        schema: { type: "string" },
      },
      {
        name: "theme",
        in: "cookie",
        required: true,
        schema: { type: "string" },
      },
    ]);
    expect(operation.requestBody.required).toBe(false);
    expect(operation.requestBody.content["application/json"].schema).toEqual({
      $ref: "#/components/schemas/Thing",
    });
    expect(Object.keys(operation.responses)).toEqual(["2XX", "4XX"]);
    expect(operation.responses["2XX"].content["application/json"].schema).toEqual({
      $ref: "#/components/schemas/Thing",
    });
    expect((await validate(document)).valid).toBe(true);
  });

  it("emits itemSchema for streaming media types and an SSE envelope for text/event-stream", async () => {
    const OrderEvent = model("OrderEvent", { orderId: scalar("string") });
    const streamOrderEvents = endpoint("/order-events", {
      name: "streamOrderEvents",
      method: "GET",
      responses: {
        Ok: {
          statusCode: 200,
          contentType: "text/event-stream",
          body: OrderEvent,
        },
      },
    });
    const stream = documentFor(streamOrderEvents);
    const media = (stream.paths as Record<string, Record<string, any>>)[
      "/order-events"
    ].get.responses["200"].content["text/event-stream"];
    expect(media.schema).toBeUndefined();
    expect(media.itemSchema).toMatchObject({
      type: "object",
      required: ["data"],
      properties: {
        data: {
          type: "string",
          contentMediaType: "application/json",
          contentSchema: { $ref: "#/components/schemas/OrderEvent" },
        },
        event: { type: "string" },
        id: { type: "string" },
        retry: { type: "integer", minimum: 0 },
      },
    });
    expect((await validate(stream)).valid).toBe(true);

    const orderEventsNdjson = endpoint("/order-events.ndjson", {
      name: "streamOrderEventsNdjson",
      method: "GET",
      responses: {
        Ok: {
          statusCode: 200,
          contentType: "application/x-ndjson; charset=utf-8",
          body: OrderEvent,
        },
      },
    });
    const ndjson = documentFor(orderEventsNdjson);
    const ndjsonMedia = (ndjson.paths as Record<string, Record<string, any>>)[
      "/order-events.ndjson"
    ].get.responses["200"].content["application/x-ndjson; charset=utf-8"];
    expect(ndjsonMedia.schema).toBeUndefined();
    expect(ndjsonMedia.itemSchema).toEqual({
      $ref: "#/components/schemas/OrderEvent",
    });
    expect((await validate(ndjson)).valid).toBe(true);
  });

  it("filters union declaration constraints by its generated object type", async () => {
    const Cat = model("Cat", { name: scalar("string") });
    const Pet = union(
      "Pet",
      { Cat: variant(Cat) },
      { constraints: { minimum: 0, minProperties: 1 } }
    );
    const getPet = endpoint("/pet", {
      name: "getPet",
      method: "GET",
      responses: {
        Ok: { statusCode: 200, contentType: "application/json", body: Pet },
      },
    });
    const document = documentFor(getPet);
    const petSchema = document.components.schemas.Pet as Record<string, unknown>;
    expect(petSchema).toHaveProperty("oneOf");
    expect(petSchema).toHaveProperty("minProperties", 1);
    expect(petSchema).not.toHaveProperty("minimum");
    expect((await validate(document)).valid).toBe(true);
  });
});
