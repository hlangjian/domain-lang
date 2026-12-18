import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { EmptyFileSystem } from "langium";
import { parseHelper } from "langium/test";
import { createDomainServices } from "../src/language/domain-module.js";
import type { DomainFile } from "../src/language/generated/ast.js";
import {
  IncrementalProjectAnalyzer,
  type IncrementalModuleSource,
} from "../src/language/incremental-project-analysis.js";
import { fromLangiumFile } from "../src/ir/from-langium.js";
import {
  analyzeProject,
  publicNamesByBoundary,
  type ProjectSource,
} from "../src/language/project-analysis.js";

const text = (path: string): string =>
  readFileSync(resolve("examples/order-flow/domain", path), "utf8");

async function parse(path: string, sourceText: string): Promise<DomainFile> {
  const services = createDomainServices(EmptyFileSystem).domain;
  const parseText = parseHelper<DomainFile>(services);
  const document = await parseText(sourceText, {
    documentUri: `file:///workspace/${path}`,
  });
  expect(document.parseResult.parserErrors).toEqual([]);
  return document.parseResult.value;
}

function source(path: string, sourceText: string, ast: DomainFile): ProjectSource {
  return {
    path,
    boundary: path.split("/")[0],
    ast,
    fingerprint: createHash("sha1").update(sourceText).digest("hex"),
  };
}

function incremental(sources: ProjectSource[]): IncrementalModuleSource[] {
  return sources.map(source => ({
    module: fromLangiumFile(source),
    fingerprint: source.fingerprint,
  }));
}

describe("module-level incremental analysis", () => {
  it("reuses all modules when nothing changes, invalidates only importers, and matches full analysis", async () => {
    const pricingText = text("sales/pricing.domain");
    const orderingText = text("sales/ordering.domain");
    const shippingText = text("fulfillment/shipping.domain");
    const pricingAst = await parse("sales/pricing.domain", pricingText);
    const orderingAst = await parse("sales/ordering.domain", orderingText);
    const shippingAst = await parse("fulfillment/shipping.domain", shippingText);

    const baseSources = [
      source("sales/pricing.domain", pricingText, pricingAst),
      source("sales/ordering.domain", orderingText, orderingAst),
      source("fulfillment/shipping.domain", shippingText, shippingAst),
    ];
    const analyzer = new IncrementalProjectAnalyzer();
    const first = analyzer.analyze(incremental(baseSources));
    expect(analyzer.lastRun).toEqual({
      recomputed: [
        "fulfillment/shipping.domain",
        "sales/ordering.domain",
        "sales/pricing.domain",
      ],
      reused: [],
    });
    expect(first.diagnostics).toEqual(analyzeProject(baseSources).diagnostics);
    expect(publicNamesByBoundary(first)).toEqual(publicNamesByBoundary(analyzeProject(baseSources)));

    const second = analyzer.analyze(incremental(baseSources));
    expect(second).toBe(first);
    expect(analyzer.lastRun?.recomputed).toEqual([]);

    const changedShippingText = `${shippingText}
@description 新增的辅助模型。
model ShipmentNote {
  text: string
}
`;
    const changedShippingAst = await parse(
      "fulfillment/shipping.domain",
      changedShippingText
    );
    const afterShippingChange = [
      baseSources[0],
      baseSources[1],
      source("fulfillment/shipping.domain", changedShippingText, changedShippingAst),
    ];
    const third = analyzer.analyze(incremental(afterShippingChange));
    expect(analyzer.lastRun).toEqual({
      recomputed: ["fulfillment/shipping.domain"],
      reused: ["sales/ordering.domain", "sales/pricing.domain"],
    });
    expect(third.modules.get("sales/pricing.domain")).toBe(first.modules.get("sales/pricing.domain"));
    expect(third.modules.get("sales/ordering.domain")).toBe(first.modules.get("sales/ordering.domain"));
    expect(third.modules.get("fulfillment/shipping.domain")).not.toBe(
      first.modules.get("fulfillment/shipping.domain")
    );
    expect(third.diagnostics).toEqual([]);

    const changedPricingText = `${pricingText}
model ExtraPrice {
  value: decimal
}
`;
    const changedPricingAst = await parse(
      "sales/pricing.domain",
      changedPricingText
    );
    const afterPricingChange = [
      source("sales/pricing.domain", changedPricingText, changedPricingAst),
      afterShippingChange[1],
      afterShippingChange[2],
    ];
    analyzer.analyze(incremental(afterPricingChange));
    expect(analyzer.lastRun).toEqual({
      recomputed: [
        "fulfillment/shipping.domain",
        "sales/ordering.domain",
        "sales/pricing.domain",
      ],
      reused: [],
    });
  });

  it("invalidates importers that previously referenced a missing module when it is added", async () => {
    const firstText = `module missing

import { Price } from './pricing'

model UsePrice {
  price: Price
}
`;
    const firstPath = "sales/missing.domain";
    const firstAst = await parse(firstPath, firstText);
    const analyzer = new IncrementalProjectAnalyzer();
    const initial = analyzer.analyze(incremental([source(firstPath, firstText, firstAst)]));
    expect(initial.diagnostics.some(d => d.code === "DSL2001")).toBe(true);

    const pricingPath = "sales/pricing.domain";
    const pricingText = `module pricing
model Price {
  amount: decimal
}
`;
    const pricingAst = await parse(pricingPath, pricingText);
    const afterAdd = analyzer.analyze(incremental([
      source(firstPath, firstText, firstAst),
      source(pricingPath, pricingText, pricingAst),
    ]));
    expect(analyzer.lastRun?.recomputed).toContain(firstPath);
    expect(afterAdd.diagnostics).toEqual([]);
  });
});
