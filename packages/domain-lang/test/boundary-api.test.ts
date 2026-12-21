import { describe, expect, it } from "vitest";
import {
  analyzeProgram,
  api,
  defineBoundary,
  defineModule,
  defineProgram,
  endpoint,
  model,
  scalar,
  type DomainProgramIR,
} from "../src/index.js";

describe("API endpoint boundary ownership", () => {
  it("rejects an API that references an endpoint from another boundary at defineProgram", () => {
    const M = model("M", { value: scalar("string") });
    const getModel = endpoint("/model", {
      name: "getModel",
      method: "GET",
      responses: {
        Ok: { statusCode: 200, contentType: "application/json", body: M },
      },
    });
    const LeakApi = api({ name: "LeakApi", endpoints: [getModel] });
    const a = defineModule({ name: "api", apis: [LeakApi] });
    const b = defineModule({
      name: "model",
      declarations: [M],
      endpoints: [getModel],
    });
    const A = defineBoundary({ name: "a", modules: [a], exportedApis: [LeakApi] });
    const B = defineBoundary({ name: "b", modules: [b] });
    expect(() => defineProgram([A, B])).toThrow(
      /api 'LeakApi' in boundary 'a' references endpoint 'getModel' from boundary 'b'/
    );
  });

  it("emits DSL6018 for hand-built IR that bypasses builder validation", () => {
    const getA = endpoint("/a", {
      name: "getA",
      method: "GET",
      responses: { Ok: { statusCode: 204 } },
    });
    const RuleApi = api({ name: "RuleApi", endpoints: [getA] });
    const a = defineModule({ name: "api", endpoints: [getA], apis: [RuleApi] });
    const getB = endpoint("/b", {
      name: "getB",
      method: "GET",
      responses: { Ok: { statusCode: 204 } },
    });
    const b = defineModule({ name: "external", endpoints: [getB] });
    const valid = defineProgram([
      defineBoundary({ name: "a", modules: [a], exportedApis: [RuleApi] }),
      defineBoundary({ name: "b", modules: [b] }),
    ]);
    const raw = JSON.parse(JSON.stringify(valid)) as DomainProgramIR;
    const bEndpoint = raw.modules.find(module => module.path === "b/external.domain")!
      .endpoints![0];
    const apiDeclaration = raw.modules.find(module => module.path === "a/api.domain")!
      .apis![0];
    (apiDeclaration as { endpointRefs: { name: string; targetId: string }[] }).endpointRefs = [
      { name: bEndpoint.name, targetId: bEndpoint.id },
    ];
    const diagnostics = analyzeProgram(raw).diagnostics;
    expect(diagnostics).toContainEqual(
      expect.objectContaining({
        code: "DSL6018",
        module: "a/api",
      })
    );
  });

  it("rejects the same endpoint object listed in multiple modules independent of boundary order", () => {
    const getM = endpoint("/m", {
      name: "getM",
      method: "GET",
      responses: { Ok: { statusCode: 204 } },
    });
    const MApi = api({ name: "MApi", endpoints: [getM] });
    const a = defineModule({ name: "api", endpoints: [getM], apis: [MApi] });
    const b = defineModule({ name: "duplicate", endpoints: [getM] });
    const A = defineBoundary({ name: "a", modules: [a], exportedApis: [MApi] });
    const B = defineBoundary({ name: "b", modules: [b] });
    for (const boundaries of [
      [A, B],
      [B, A],
    ]) {
      expect(() => defineProgram(boundaries)).toThrow(
        /endpoint 'getM' is listed in multiple modules/
      );
    }
  });

  it("rejects the same API object listed in multiple modules independent of module order", () => {
    const getM = endpoint("/m", {
      name: "getM",
      method: "GET",
      responses: { Ok: { statusCode: 204 } },
    });
    const MApi = api({ name: "MApi", endpoints: [getM] });
    const a = defineModule({ name: "a", endpoints: [getM], apis: [MApi] });
    const b = defineModule({ name: "b", apis: [MApi] });
    for (const modules of [
      [a, b],
      [b, a],
    ]) {
      expect(() =>
        defineProgram([
          defineBoundary({ name: "demo", modules, exportedApis: [MApi] }),
        ])
      ).toThrow(/api 'MApi' is listed in multiple modules/);
    }
  });
});
