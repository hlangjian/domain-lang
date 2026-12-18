import { describe, expect, it } from "vitest";
import { EmptyFileSystem, URI } from "langium";
import { createDomainServices } from "../src/language/domain-module.js";

describe("Langium workspace lifecycle", () => {
  it("creates in-memory documents and builds/validates the workspace", async () => {
    const { shared, domain } = createDomainServices(EmptyFileSystem);
    const documents = shared.workspace.LangiumDocuments;

    const doc = documents.createDocument(
      URI.parse("file:///workspace/sales/pricing.domain"),
      `@description 定价模块。
module pricing

@description 精确金额。
model Money {
  amount: decimal
}
`
    );
    await shared.workspace.DocumentBuilder.build([doc], { validation: true });

    expect(doc.parseResult.lexerErrors).toEqual([]);
    expect(doc.parseResult.parserErrors).toEqual([]);
    expect(doc.diagnostics).toEqual([]);
    expect(domain.LanguageMetaData.languageId).toBe("domain");
    expect(doc.parseResult.value.$type).toBe("DomainFile");
  });

  it("surfaces the custom cross-file visibility diagnostic through Langium validation", async () => {
    const { shared } = createDomainServices(EmptyFileSystem);
    const docs = shared.workspace.LangiumDocuments;
    const orderDoc = docs.createDocument(
      URI.parse("file:///workspace/sales/ordering.domain"),
      `module ordering

import { Price } from './pricing'

model Draft {
  value: decimal
}

model Order {
  price: Price
}

public event OrderSubmitted {
  order: Order
}
`
    );
    docs.createDocument(
      URI.parse("file:///workspace/sales/pricing.domain"),
      `module pricing
model Price { amount: decimal }
`
    );
    docs.createDocument(
      URI.parse("file:///workspace/fulfillment/shipping.domain"),
      `module shipping

import { OrderSubmitted } from '../sales/ordering'

model ShipmentPlan {
  order: OrderSubmitted
}
`
    );
    const badDoc = docs.createDocument(
      URI.parse("file:///workspace/fulfillment/bad.domain"),
      `module bad

import { Draft } from '../sales/ordering'

model Bad {
  draft: Draft
}
`
    );

    await shared.workspace.DocumentBuilder.build(
      docs.all.toArray(),
      { validation: true }
    );

    expect(orderDoc.diagnostics ?? []).toEqual([]);
    const visibilityDiagnostics = (badDoc.diagnostics ?? []).filter(
      d => d.code === "DSL4002"
    );
    expect(visibilityDiagnostics).toHaveLength(1);
    expect(visibilityDiagnostics[0].message).toContain("Draft");
    expect(visibilityDiagnostics[0].message).toContain("not accessible");
    expect(visibilityDiagnostics[0].range).toBeDefined();
  });
});
