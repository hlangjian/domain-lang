import { describe, expect, it } from "vitest";
import {
  analyzeProgram,
  api,
  defineBoundary,
  defineModule,
  defineProgram,
  endpoint,
  event,
  generateTypeScript,
  lazy,
  list,
  map,
  model,
  optional,
  scalar,
  union,
  variant,
} from "../src/index.js";

describe("root-driven declaration discovery", () => {
  it("auto-discovers an inline union payload model", () => {
    const Decision = union("Decision", {
      Accepted: variant(
        model("AcceptedDetails", {
          note: scalar("string"),
        })
      ),
    });
    const module = defineModule({ name: "decisions", declarations: [Decision] });
    const program = defineProgram([
      defineBoundary({ name: "demo", modules: [module] }),
    ]);
    expect(program.modules[0].declarations.map(declaration => declaration.name)).toEqual([
      "Decision",
      "AcceptedDetails",
    ]);
    const analysis = analyzeProgram(program);
    expect(analysis.diagnostics).toEqual([]);
    expect(
      generateTypeScript(analysis)
        .find(file => file.path === "demo/decisions.ts")!
        .content
    ).toContain("export interface AcceptedDetails {");
  });

  it("discovers declarations from endpoint signatures without a declarations list", () => {
    const Decision = union("Decision", {
      Accepted: variant(model("AcceptedDetails", { note: scalar("string") })),
    });
    const getDecision = endpoint("/decisions/{id}", {
      name: "getDecision",
      method: "GET",
      request: { path: { id: scalar("uuid") } },
      responses: {
        Ok: {
          statusCode: 200,
          contentType: "application/json",
          body: Decision,
        },
      },
    });
    const DecisionsApi = api({ name: "DecisionsApi", endpoints: [getDecision] });
    const decisions = defineModule({
      name: "decisions",
      endpoints: [getDecision],
      apis: [DecisionsApi],
    });
    const program = defineProgram([
      defineBoundary({
        name: "demo",
        modules: [decisions],
        exportedApis: [DecisionsApi],
      }),
    ]);
    expect(program.modules[0].declarations.map(declaration => declaration.name)).toEqual([
      "Decision",
      "AcceptedDetails",
    ]);
    expect(analyzeProgram(program).diagnostics).toEqual([]);
  });

  it("dedupes the same object but rejects different objects with the same name", () => {
    const AcceptedDetails = model("AcceptedDetails", { note: scalar("string") });
    const deduped = model("Deduped", {
      first: AcceptedDetails,
      second: optional(AcceptedDetails),
    });
    const dedupedModule = defineModule({ name: "deduped", declarations: [deduped] });
    const dedupedProgram = defineProgram([
      defineBoundary({ name: "demo", modules: [dedupedModule] }),
    ]);
    expect(dedupedProgram.modules[0].declarations.map(declaration => declaration.name)).toEqual([
      "Deduped",
      "AcceptedDetails",
    ]);
    expect(analyzeProgram(dedupedProgram).diagnostics).toEqual([]);

    const first = model("AcceptedDetails", { note: scalar("string") });
    const second = model("AcceptedDetails", { note: scalar("string") });
    const Decision = union("Decision", {
      First: variant(first),
      Second: variant(second),
    });
    const duplicated = defineModule({ name: "duplicated", declarations: [Decision] });
    expect(() =>
      defineProgram([defineBoundary({ name: "demo", modules: [duplicated] })])
    ).toThrow(/duplicate declaration 'AcceptedDetails'/);
  });

  it("rejects an undeclared declaration reachable from multiple modules regardless of boundary order", () => {
    const SharedPayload = model("SharedPayload", { value: scalar("string") });
    const AlphaUse = model("AlphaUse", { payload: SharedPayload });
    const BetaUse = model("BetaUse", { payload: SharedPayload });
    const alpha = defineModule({ name: "alpha", declarations: [AlphaUse] });
    const beta = defineModule({ name: "beta", declarations: [BetaUse] });
    const Alpha = defineBoundary({ name: "alpha", modules: [alpha] });
    const Beta = defineBoundary({ name: "beta", modules: [beta] });
    for (const boundaries of [
      [Alpha, Beta],
      [Beta, Alpha],
    ]) {
      expect(() => defineProgram(boundaries)).toThrow(
        /declaration 'SharedPayload' is reachable from multiple modules/
      );
    }
  });

  it("allows a shared declaration when one module explicitly owns it", () => {
    const SharedPayload = model("SharedPayload", { value: scalar("string") });
    const AlphaUse = model("AlphaUse", { payload: SharedPayload });
    const BetaUse = model("BetaUse", { payload: SharedPayload });
    const AlphaPublished = event("AlphaPublished", { payload: SharedPayload });
    const alpha = defineModule({
      name: "alpha",
      declarations: [AlphaUse, SharedPayload, AlphaPublished],
    });
    const beta = defineModule({ name: "beta", declarations: [BetaUse] });
    const Alpha = defineBoundary({
      name: "alpha",
      modules: [alpha],
      exportedEvents: [AlphaPublished],
    });
    const Beta = defineBoundary({ name: "beta", modules: [beta] });
    for (const boundaries of [
      [Alpha, Beta],
      [Beta, Alpha],
    ]) {
      const program = defineProgram(boundaries);
      expect(
        program.modules.find(module => module.path === "beta/beta.domain")!
          .declarations.map(declaration => declaration.name)
      ).toEqual(["BetaUse"]);
      expect(analyzeProgram(program).diagnostics).toEqual([]);
    }
  });

  it("rejects an undeclared shared declaration reached through shared structural wrappers", () => {
    const wrapperCases: [string, (schema: any) => any][] = [
      ["optional", schema => optional(schema)],
      ["list", schema => list(schema)],
      ["map", schema => map(scalar("string"), schema)],
      ["lazy", schema => lazy(() => schema)],
    ];
    for (const [label, wrap] of wrapperCases) {
      const SharedPayload = model(`SharedPayload${label}`, { note: scalar("string") });
      const SharedRef = wrap(SharedPayload);
      const AEnvelope = model(`AEnvelope${label}`, { shared: SharedRef });
      const BEnvelope = model(`BEnvelope${label}`, { shared: SharedRef });
      const a = defineModule({ name: `alpha_${label}`, declarations: [AEnvelope] });
      const b = defineModule({ name: `beta_${label}`, declarations: [BEnvelope] });
      const A = defineBoundary({ name: `alpha_${label}`, modules: [a] });
      const B = defineBoundary({ name: `beta_${label}`, modules: [b] });
      for (const boundaries of [
        [A, B],
        [B, A],
      ]) {
        expect(() => defineProgram(boundaries)).toThrow(
          new RegExp(`declaration 'SharedPayload${label}' is reachable from multiple modules`)
        );
      }
    }
  });
});
