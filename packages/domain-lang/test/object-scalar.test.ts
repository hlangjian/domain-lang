import { describe, expect, it } from "vitest";
import { validate } from "@scalar/openapi-parser";
import {
  alias,
  analyzeProgram,
  api,
  defineBoundary,
  defineModule,
  defineProgram,
  endpoint,
  generateOpenApi32,
  generateTypeScript,
  model,
  object,
  optional,
  scalar,
  type Infer,
} from "../src/index.js";

describe("object() primitive", () => {
  it("models arbitrary JSON objects in Infer, TypeScript and OpenAPI", async () => {
    const Snapshot = alias("Snapshot", object());
    const Approval = model("Approval", {
      snapshot: object(),
      optionalSnapshot: optional(object()),
      metadata: Snapshot,
      restricted: object({
        description: "Open JSON payload.",
        constraints: { minProperties: 1, maxProperties: 8 },
        examples: [{ state: "Draft" }],
      }),
    });
    const getApproval = endpoint("/approvals/{id}", {
      name: "getApproval",
      method: "GET",
      request: { path: { id: scalar("string") } },
      responses: {
        Ok: {
          statusCode: 200,
          contentType: "application/json",
          body: Approval,
        },
      },
    });
    const ApprovalApi = api({ name: "ApprovalApi", endpoints: [getApproval] });
    const approvals = defineModule({
      name: "approvals",
      declarations: [Snapshot, Approval],
      endpoints: [getApproval],
      apis: [ApprovalApi],
    });
    const analysis = analyzeProgram(
      defineProgram([
        defineBoundary({
          name: "demo",
          modules: [approvals],
          exportedApis: [ApprovalApi],
        }),
      ])
    );
    expect(analysis.diagnostics).toEqual([]);

    const value: Infer<typeof Approval> = {
      snapshot: { nested: { ok: true }, items: [1, "x", null] },
      metadata: {},
      restricted: { state: "Draft" },
    };
    void value;
    const invalid: Infer<typeof Approval> = {
      // @ts-expect-error -- object() is a JSON object, not an array
      snapshot: [],
      metadata: {},
      restricted: {},
    };
    void invalid;

    const typescript = generateTypeScript(analysis).find(
      file => file.path === "demo/approvals.ts"
    )!.content;
    expect(typescript).toContain("export type Snapshot = Record<string, unknown>;");
    expect(typescript).toContain("snapshot: Record<string, unknown>;");
    expect(typescript).toContain("optionalSnapshot?: Record<string, unknown>;");
    expect(typescript).toContain("metadata: Snapshot;");
    expect(typescript).toContain("restricted: Record<string, unknown>;");

    const [generated] = generateOpenApi32(analysis);
    const schemas = generated.document.components.schemas as Record<string, any>;
    expect(schemas.Snapshot).toEqual({ type: "object", additionalProperties: {} });
    expect(schemas.Approval.required).toEqual(["snapshot", "metadata", "restricted"]);
    expect(schemas.Approval.properties.snapshot).toEqual({
      type: "object",
      additionalProperties: {},
    });
    expect(schemas.Approval.properties.optionalSnapshot).toEqual({
      type: "object",
      additionalProperties: {},
    });
    expect(schemas.Approval.properties.metadata).toEqual({
      $ref: "#/components/schemas/Snapshot",
    });
    expect(schemas.Approval.properties.restricted).toMatchObject({
      type: "object",
      additionalProperties: {},
      description: "Open JSON payload.",
      minProperties: 1,
      maxProperties: 8,
      examples: [{ state: "Draft" }],
    });
    expect((await validate(generated.document)).valid).toBe(true);
  });
});
