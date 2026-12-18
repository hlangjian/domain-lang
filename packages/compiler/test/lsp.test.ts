import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { EmptyFileSystem, URI } from "langium";
import { createDomainServices } from "../src/language/domain-module.js";

const example = (...parts: string[]): string =>
  readFileSync(resolve("examples/order-flow", ...parts), "utf8");

async function buildExample() {
  const services = createDomainServices(EmptyFileSystem);
  const documents = services.shared.workspace.LangiumDocuments;
  const files: Array<[string, string]> = [
    ["sales/pricing.domain", example("domain", "sales", "pricing.domain")],
    ["sales/ordering.domain", example("domain", "sales", "ordering.domain")],
    ["fulfillment/shipping.domain", example("domain", "fulfillment", "shipping.domain")],
  ];
  for (const [relative, text] of files) {
    documents.createDocument(URI.parse(`file:///workspace/${relative}`), text);
  }
  await services.shared.workspace.DocumentBuilder.build(documents.all.toArray(), {
    validation: true,
  });
  return services;
}

describe("Langium LSP providers with path-based type scopes", () => {
  it("resolves a qualified type reference to its declaration across modules", async () => {
    const { shared, domain } = await buildExample();
    const orderingDoc = shared.workspace.LangiumDocuments.getDocument(
      URI.parse("file:///workspace/sales/ordering.domain")
    )!;
    const orderingText = orderingDoc.textDocument.getText();
    const referencedAt = orderingText.indexOf("Pricing.Money") + "Pricing.".length;

    const links = await domain.lsp.DefinitionProvider!.getDefinition(orderingDoc, {
      textDocument: { uri: orderingDoc.uri.toString() },
      position: orderingDoc.textDocument.positionAt(referencedAt),
    });

    expect(links).toBeDefined();
    expect(links!.length).toBeGreaterThanOrEqual(1);
    expect(links![0].targetUri).toContain("/sales/pricing.domain");
    const pricingDoc = shared.workspace.LangiumDocuments.getDocument(
      URI.parse("file:///workspace/sales/pricing.domain")
    )!;
    expect(
      pricingDoc.textDocument.getText(
        links![0].targetSelectionRange
      )
    ).toBe("Money");
  });

  it("finds references to a declaration through Langium's reference index", async () => {
    const { shared, domain } = await buildExample();
    const pricingDoc = shared.workspace.LangiumDocuments.getDocument(
      URI.parse("file:///workspace/sales/pricing.domain")
    )!;
    const pricingText = pricingDoc.textDocument.getText();
    const moneyAt = pricingText.indexOf("model Money") + "model ".length;

    const references = await domain.lsp.ReferencesProvider!.findReferences(pricingDoc, {
      textDocument: { uri: pricingDoc.uri.toString() },
      position: pricingDoc.textDocument.positionAt(moneyAt),
      context: { includeDeclaration: true },
    });

    expect(references.length).toBeGreaterThanOrEqual(2);
    expect(references.some(ref => ref.uri.includes("/sales/ordering.domain"))).toBe(true);
  });

  it("offers accessible type names as completions at a type position", async () => {
    const { shared, domain } = await buildExample();
    const probe = shared.workspace.LangiumDocuments.createDocument(
      URI.parse("file:///workspace/sales/probe.domain"),
      `module probe

import { Money } from './pricing'

model Probe {
  value: 
}
`
    );
    await shared.workspace.DocumentBuilder.build([probe], { validation: false });
    const text = probe.textDocument.getText();
    const cursor = text.indexOf("  value: ") + "  value: ".length;
    const completions = await domain.lsp.CompletionProvider!.getCompletion(probe, {
      textDocument: { uri: probe.uri.toString() },
      position: probe.textDocument.positionAt(cursor),
    });
    const labels = completions?.items.map(item => item.label) ?? [];
    expect(labels).toContain("Money");
    expect(labels).not.toContain("OrderLineDraft");
  });

  it("returns @description text as Markdown hover documentation", async () => {
    const { shared, domain } = await buildExample();
    const orderingDoc = shared.workspace.LangiumDocuments.getDocument(
      URI.parse("file:///workspace/sales/ordering.domain")
    )!;
    const text = orderingDoc.textDocument.getText();
    const moneyAt = text.indexOf("Pricing.Money") + "Pricing.".length;
    const hover = await domain.lsp.HoverProvider!.getHoverContent(orderingDoc, {
      textDocument: { uri: orderingDoc.uri.toString() },
      position: orderingDoc.textDocument.positionAt(moneyAt),
    });
    const contents = hover?.contents;
    const markdown =
      typeof contents === "string"
        ? contents
        : Array.isArray(contents)
          ? contents.map(item => (typeof item === "string" ? item : item.value)).join("\n")
          : contents?.value ?? "";
    expect(markdown).toContain("精确的十进制金额。");
  });
});
