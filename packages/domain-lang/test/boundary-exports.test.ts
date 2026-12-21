import { describe, expect, it } from "vitest";
import {
  api,
  defineBoundary,
  defineModule,
  defineProgram,
  endpoint,
  event,
  model,
  scalar,
} from "../src/index.js";

describe("boundary export uniqueness", () => {
  it("rejects a duplicate exported API object", () => {
    const getModel = endpoint("/model", {
      name: "getModel",
      method: "GET",
      responses: { Ok: { statusCode: 204 } },
    });
    const ModelApi = api({ name: "ModelApi", endpoints: [getModel] });
    const models = defineModule({
      name: "models",
      endpoints: [getModel],
      apis: [ModelApi],
    });
    expect(() =>
      defineBoundary({
        name: "demo",
        modules: [models],
        exportedApis: [ModelApi, ModelApi],
      })
    ).toThrow(/exported api 'ModelApi' is listed more than once/);
  });

  it("rejects a duplicate exported event object", () => {
    const ModelChanged = event("ModelChanged", { id: scalar("string") });
    const models = defineModule({ name: "models", declarations: [ModelChanged] });
    expect(() =>
      defineBoundary({
        name: "demo",
        modules: [models],
        exportedEvents: [ModelChanged, ModelChanged],
      })
    ).toThrow(/exported event 'ModelChanged' is listed more than once/);
  });

  it("also validates duplicate exports on hand-built boundary objects in defineProgram", () => {
    const M = model("M", { value: scalar("string") });
    const getM = endpoint("/m", {
      name: "getM",
      method: "GET",
      responses: { Ok: { statusCode: 204 } },
    });
    const MApi = api({ name: "MApi", endpoints: [getM] });
    const models = defineModule({
      name: "models",
      declarations: [M],
      endpoints: [getM],
      apis: [MApi],
    });
    const validBoundary = defineBoundary({
      name: "demo",
      modules: [models],
      exportedApis: [MApi],
    });
    const handBuilt = { ...validBoundary, exportedApis: [MApi, MApi] };
    expect(() => defineProgram([handBuilt])).toThrow(
      /exported api 'MApi' is listed more than once/
    );
  });
});
