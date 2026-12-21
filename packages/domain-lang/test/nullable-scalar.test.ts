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
  list,
  map,
  model,
  nullable,
  object,
  optional,
  scalar,
  type Infer,
} from "../src/index.js";

describe("nullable(T) wrapper", () => {
  it("models required T | null fields with containers, aliases and metadata", async () => {
    const MaybeComment = alias("MaybeComment", nullable(scalar("string")));
    const Approval = model("Approval", {
      comment: nullable(scalar("string")),
      decidedAt: nullable(scalar("datetime")),
      maybeComment: optional(nullable(scalar("string"))),
      labels: list(nullable(scalar("string"))),
      scores: map(scalar("string"), nullable(scalar("int"))),
      snapshot: nullable(object()),
      maybeSnapshot: optional(nullable(object())),
      aliasComment: MaybeComment,
      described: nullable(scalar("string"), {
        description: "Comment or null.",
        constraints: { minLength: 1 },
        examples: ["ok", null],
        default: null,
      }),
    });
    const getApproval = endpoint("/approvals", {
      name: "getApproval",
      method: "GET",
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
      declarations: [MaybeComment, Approval],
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
      comment: null,
      decidedAt: null,
      labels: ["a", null],
      scores: new Map([["x", 1], ["y", null]]),
      snapshot: null,
      aliasComment: null,
      described: null,
    };
    void value;
    const withValues: Infer<typeof Approval> = {
      comment: "not null",
      decidedAt: "2026-12-21T00:00:00Z",
      maybeComment: null,
      labels: ["a"],
      scores: new Map(),
      snapshot: { arbitrary: true },
      maybeSnapshot: null,
      aliasComment: "text",
      described: "ok",
    };
    void withValues;
    // @ts-expect-error -- nullable does not make a field optional
    const missingComment: Infer<typeof Approval> = {
      decidedAt: null,
      labels: [],
      scores: new Map(),
      snapshot: null,
      aliasComment: null,
      described: null,
    };
    void missingComment;
    const invalid: Infer<typeof Approval> = {
      ...withValues,
      // @ts-expect-error -- null is allowed, but numbers are not
      comment: 42,
    };
    void invalid;

    const typescript = generateTypeScript(analysis).find(
      file => file.path === "demo/approvals.ts"
    )!.content;
    expect(typescript).toContain("export type MaybeComment = string | null;");
    expect(typescript).toContain("comment: string | null;");
    expect(typescript).toContain("decidedAt: string | null;");
    expect(typescript).toContain("maybeComment?: string | null;");
    expect(typescript).toContain("labels: Array<string | null>;");
    expect(typescript).toContain("scores: Map<string, number | null>;");
    expect(typescript).toContain("snapshot: Record<string, unknown> | null;");
    expect(typescript).toContain("maybeSnapshot?: Record<string, unknown> | null;");
    expect(typescript).toContain("aliasComment: MaybeComment;");
    expect(typescript).toContain("described: string | null;");

    const [generated] = generateOpenApi32(analysis);
    const schemas = generated.document.components.schemas as Record<string, any>;
    const approval = schemas.Approval;
    expect(schemas.MaybeComment).toEqual({
      anyOf: [{ type: "string" }, { type: "null" }],
    });
    expect(approval.required).toEqual([
      "comment",
      "decidedAt",
      "labels",
      "scores",
      "snapshot",
      "aliasComment",
      "described",
    ]);
    expect(approval.properties.comment).toEqual({
      anyOf: [{ type: "string" }, { type: "null" }],
    });
    expect(approval.properties.decidedAt).toEqual({
      anyOf: [
        { type: "string", format: "date-time" },
        { type: "null" },
      ],
    });
    expect(approval.properties.maybeComment).toEqual({
      anyOf: [{ type: "string" }, { type: "null" }],
    });
    expect(approval.properties.labels).toEqual({
      type: "array",
      items: { anyOf: [{ type: "string" }, { type: "null" }] },
    });
    expect(approval.properties.scores).toEqual({
      type: "object",
      additionalProperties: {
        anyOf: [
          { type: "integer", format: "int32" },
          { type: "null" },
        ],
      },
    });
    expect(approval.properties.snapshot).toEqual({
      anyOf: [
        { type: "object", additionalProperties: {} },
        { type: "null" },
      ],
    });
    expect(approval.properties.aliasComment).toEqual({
      $ref: "#/components/schemas/MaybeComment",
    });
    expect(approval.properties.described).toMatchObject({
      anyOf: [{ type: "string" }, { type: "null" }],
      description: "Comment or null.",
      minLength: 1,
      examples: ["ok", null],
      default: null,
    });
    expect((await validate(generated.document)).valid).toBe(true);
  });
});
