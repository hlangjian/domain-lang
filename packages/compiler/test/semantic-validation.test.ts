import { describe, expect, it } from "vitest";
import { EmptyFileSystem } from "langium";
import { parseHelper } from "langium/test";
import { createDomainServices } from "../src/language/domain-module.js";
import type { DomainFile } from "../src/language/generated/ast.js";
import {
  analyzeProject,
  type ProjectSource,
} from "../src/language/project-analysis.js";
import { IncrementalProjectAnalyzer } from "../src/language/incremental-project-analysis.js";
import { fromLangiumFile } from "../src/ir/from-langium.js";

async function analyzeSingle(text: string, path = "sales/pricing.domain", boundary = "sales") {
  const services = createDomainServices(EmptyFileSystem).domain;
  const parse = parseHelper<DomainFile>(services);
  const doc = await parse(text, { documentUri: `file:///workspace/${path}` });
  expect(doc.parseResult.lexerErrors).toEqual([]);
  expect(doc.parseResult.parserErrors).toEqual([]);
  const source: ProjectSource = { path, boundary, ast: doc.parseResult.value };
  const full = analyzeProject([source]);
  expect(
    new IncrementalProjectAnalyzer().analyze([
      { module: fromLangiumFile(source) },
    ]).diagnostics
  ).toEqual(
    full.diagnostics
  );
  return full;
}

describe("semantic validation rules", () => {
  it("rejects optional, void, arity and unresolved type misuse", async () => {
    const analysis = await analyzeSingle(`module pricing

model Bad {
  note: list<optional<string>>
  result: void
  listWithoutArgs: list
  scalarWithArgs: string<int>
  missing: Missing
}
`);
    const codes = analysis.diagnostics.map(d => d.code).sort();
    expect(codes).toEqual(["DSL3001", "DSL3101", "DSL3101", "DSL3102", "DSL3103"]);
  });

  it("rejects payload-free unions and type aliases over non-model/non-scalar types", async () => {
    const analysis = await analyzeSingle(`module pricing

enum Currency {
  CNY
  USD
}

model Order {
  currency: Currency
}

union EmptyUnion {
  A
  B
}

union PaidUnion {
  A(Order)
}

type GoodAlias = Order
type EnumAlias = Currency
type UnionAlias = PaidUnion
`);
    const codes = analysis.diagnostics.map(d => d.code).sort();
    expect(codes).toEqual(["DSL3201", "DSL3201", "DSL3202"]);
  });

  it("requires Service errors to reference Error declarations", async () => {
    const analysis = await analyzeSingle(`module pricing

model NotAnError {
  message: string
}

service Example {
  run(): void errors { NotAnError }
}
`);
    expect(analysis.diagnostics.map(d => d.code)).toEqual(["DSL5001"]);
  });

  it("rejects a module header that disagrees with the path-derived module name", async () => {
    const analysis = await analyzeSingle(
      `module wrong

model Example {
  value: string
}
`,
      "sales/pricing.domain"
    );
    expect(analysis.diagnostics.map(d => d.code)).toEqual(["DSL2006"]);
  });
});
