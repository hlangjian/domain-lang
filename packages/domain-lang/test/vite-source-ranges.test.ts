import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createServer } from "vite";
import { describe, expect, it } from "vitest";
import { analyzeProgram } from "../src/index.js";
import { domainLangSourceRanges } from "../src/vite.js";

describe("domain-lang Vite source range plugin", () => {
  it("loads schema modules through Vite and fills diagnostic ranges", async () => {
    const root = resolve(".");
    const fixturePath = resolve("test/fixtures/vite-source-range-schema.ts");
    const source = readFileSync(fixturePath, "utf8");
    const needle = 'scalar("notARealType"';
    const position = source.indexOf(needle);
    const before = source.slice(0, position);
    const line = before.split("\n").length - 1;
    const character = position - before.lastIndexOf("\n") - 1;

    const server = await createServer({
      root,
      configFile: false,
      appType: "custom",
      logLevel: "silent",
      server: { middlewareMode: true },
      plugins: [domainLangSourceRanges()],
    });
    try {
      const loaded = await server.ssrLoadModule(
        "/test/fixtures/vite-source-range-schema.ts"
      );
      const diagnostics = analyzeProgram(loaded.program).diagnostics;
      const diagnostic = diagnostics.find(candidate => candidate.code === "DSL3001");
      expect(diagnostic).toBeDefined();
      expect(diagnostic!.range).toMatchObject({
        file: "test/fixtures/vite-source-range-schema.ts",
        start: { line, character },
      });
    } finally {
      await server.close();
    }
  });
});
