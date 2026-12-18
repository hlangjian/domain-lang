import { describe, expect, it } from "vitest";
import { EmptyFileSystem, URI } from "langium";
import { createDomainServices } from "../src/language/domain-module.js";
import { decodeDescription } from "../src/language/description.js";
import type { DomainFile } from "../src/language/generated/ast.js";

interface TextEdit {
  range: {
    start: { line: number; character: number };
    end: { line: number; character: number };
  };
  newText: string;
}

function offsetAt(text: string, position: { line: number; character: number }): number {
  let offset = 0;
  for (let line = 0; line < position.line; line++) {
    const next = text.indexOf("\n", offset);
    if (next === -1) {
      return text.length;
    }
    offset = next + 1;
  }
  return offset + position.character;
}

function applyEdits(text: string, edits: TextEdit[]): string {
  const sorted = [...edits].sort(
    (a, b) => offsetAt(text, b.range.start) - offsetAt(text, a.range.start)
  );
  let result = text;
  for (const edit of sorted) {
    const start = offsetAt(text, edit.range.start);
    const end = offsetAt(text, edit.range.end);
    result = result.slice(0, start) + edit.newText + result.slice(end);
  }
  return result;
}

describe("Langium formatter with custom @description tokens", () => {
  it("can indent declarations without changing description contents and is idempotent", async () => {
    const { shared, domain } = createDomainServices(EmptyFileSystem);
    const source = [
      "@description {",
      "  第一行。",
      "    相对缩进保持。",
      "",
      "  ```json",
      '  {"amount": 1}',
      "  ```",
      "}",
      "model Money {",
      "amount: decimal",
      "currency: Currency",
      "}",
    ].join("\n");
    const doc = shared.workspace.LangiumDocuments.createDocument(
      URI.parse("file:///workspace/sales/money.domain"),
      source
    );
    await shared.workspace.DocumentBuilder.build([doc], { validation: false });
    expect(doc.parseResult.parserErrors).toEqual([]);
    expect(doc.parseResult.lexerErrors).toEqual([]);

    const params = {
      textDocument: { uri: doc.uri.toString() },
      options: { tabSize: 2, insertSpaces: true },
    };
    const edits = await domain.lsp.Formatter!.formatDocument(doc, params);
    const formatted = applyEdits(source, edits);
    expect(formatted).toContain("  amount: decimal");
    expect(formatted).toContain("  currency: Currency");

    const parsed = doc.parseResult.value as DomainFile;
    const model = parsed.declarations[0] as any;
    expect(decodeDescription(model.description!).text).toBe(
      ["第一行。", "  相对缩进保持。", "", "```json", '{"amount": 1}', "```"].join("\n")
    );

    // Re-parse the formatted text and run the formatter again.
    const doc2 = shared.workspace.LangiumDocumentFactory.fromString(
      formatted,
      URI.parse("file:///workspace/sales/money2.domain")
    );
    await shared.workspace.DocumentBuilder.build([doc2], { validation: false });
    expect(doc2.parseResult.parserErrors).toEqual([]);
    const reparsedModel = (doc2.parseResult.value as DomainFile).declarations[0] as any;
    expect(decodeDescription(reparsedModel.description!).text).toBe(
      ["第一行。", "  相对缩进保持。", "", "```json", '{"amount": 1}', "```"].join("\n")
    );
    const edits2 = await domain.lsp.Formatter!.formatDocument(doc2, {
      ...params,
      textDocument: { uri: doc2.uri.toString() },
    });
    const formatted2 = applyEdits(formatted, edits2);
    expect(formatted2).toBe(formatted);
  });

  it("formats top-level spacing, imports, fields, parameters and return types canonically", async () => {
    const { shared, domain } = createDomainServices(EmptyFileSystem);
    const source = [
      "@description 模块说明。",
      "module thing",
      "import { Money } from './pricing'",
      "import Pricing from './pricing'",
      "@description 一个模型。",
      "model Thing{",
      "name:string",
      "@description 价格。",
      "price:Pricing.Money",
      "}",
      "@description 服务。",
      "service Demo{",
      "run(value:int):void",
      "}",
      "",
    ].join("\n");
    const doc = shared.workspace.LangiumDocuments.createDocument(
      URI.parse("file:///workspace/demo/thing.domain"),
      source
    );
    await shared.workspace.DocumentBuilder.build([doc], { validation: false });
    const edits = await domain.lsp.Formatter!.formatDocument(doc, {
      textDocument: { uri: doc.uri.toString() },
      options: { tabSize: 2, insertSpaces: true },
    });
    const formatted = applyEdits(source, edits);

    expect(formatted).toBe(
      [
        "@description 模块说明。",
        "module thing",
        "",
        "import { Money } from './pricing'",
        "import Pricing from './pricing'",
        "",
        "@description 一个模型。",
        "model Thing {",
        "  name: string",
        "  @description 价格。",
        "  price: Pricing.Money",
        "}",
        "",
        "@description 服务。",
        "service Demo {",
        "  run(value: int): void",
        "}",
        "",
      ].join("\n")
    );
  });
});
