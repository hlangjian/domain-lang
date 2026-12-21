import { describe, expect, it } from "vitest";
import {
  defineBoundary,
  defineModule,
  defineProgram,
  IncrementalProjectAnalyzer,
  list,
  model,
  scalar,
} from "../src/index.js";

describe("incremental analysis for code-first targetId references", () => {
  it("invalidates modules whose only dependency is a nested targetId", () => {
    const firstShared = model("Shared", { value: scalar("string") });
    const consumer = model("Consumer", { values: list(firstShared) });
    const firstProgram = defineProgram([
      defineBoundary({
        name: "demo",
        modules: [
          defineModule({ name: "shared", declarations: [firstShared] }),
          defineModule({ name: "consumer", declarations: [consumer] }),
        ],
      }),
    ]);
    const firstSharedModule = firstProgram.modules[0];
    const firstConsumerModule = firstProgram.modules[1];
    const analyzer = new IncrementalProjectAnalyzer();
    const first = analyzer.analyze([
      { module: firstSharedModule },
      { module: firstConsumerModule },
    ]);
    expect(first.diagnostics).toEqual([]);

    const replacementShared = model("Shared", { value: scalar("int") });
    const replacementModule = defineProgram([
      defineBoundary({
        name: "demo",
        modules: [defineModule({ name: "shared", declarations: [replacementShared] })],
      }),
    ]).modules[0];
    const after = analyzer.analyze([
      { module: replacementModule },
      { module: firstConsumerModule },
    ]);

    expect(analyzer.lastRun).toEqual({
      recomputed: ["demo/consumer.domain", "demo/shared.domain"],
      reused: [],
    });
    expect(after).not.toBe(first);
    expect(after.diagnostics).toEqual([]);

    const consumerDeclaration = after.modules
      .get("demo/consumer.domain")!
      .ir.declarations.find(declaration => declaration.name === "Consumer");
    expect(consumerDeclaration?.kind).toBe("model");
    if (consumerDeclaration?.kind !== "model") {
      throw new Error("expected Consumer model");
    }
    const nestedTarget = consumerDeclaration.fields[0].type.args[0];
    const resolution = after.resolvedTypes.get(nestedTarget);
    expect(resolution?.kind).toBe("symbol");
    if (resolution?.kind === "symbol") {
      expect(resolution.symbol.declaration).toBe(replacementModule.declarations[0]);
    }
  });
});
