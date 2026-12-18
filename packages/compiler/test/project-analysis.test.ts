import { describe, expect, it } from "vitest";
import { EmptyFileSystem } from "langium";
import { parseHelper } from "langium/test";
import { createDomainServices } from "../src/language/domain-module.js";
import type { DomainFile } from "../src/language/generated/ast.js";
import {
  analyzeProject,
  publicNamesByBoundary,
  type ProjectSource,
} from "../src/language/project-analysis.js";

interface TestFile {
  path: string;
  boundary: string;
  text: string;
}

async function parseFiles(files: TestFile[]): Promise<ProjectSource[]> {
  const services = createDomainServices(EmptyFileSystem).domain;
  const parse = parseHelper<DomainFile>(services);
  const sources: ProjectSource[] = [];
  for (const file of files) {
    const document = await parse(file.text, {
      documentUri: `file:///workspace/${file.path}`,
    });
    expect(document.parseResult.lexerErrors).toEqual([]);
    expect(document.parseResult.parserErrors).toEqual([]);
    sources.push({
      path: file.path,
      boundary: file.boundary,
      ast: document.parseResult.value,
    });
  }
  return sources;
}

const pricing = `@description 定价模块。
module pricing

@description 货币。
enum Currency {
  CNY
  USD
}

@description 精确金额。
model Money {
  amount: decimal
  currency: Currency
}

@description 仅销售内部使用的价格草稿。
model InternalPriceDraft {
  amount: decimal
}
`;

const ordering = `@description 订单模块。
module ordering

import { Money } from './pricing'
import Pricing from './pricing'

@description 订单编号。
type OrderId = uuid

@description 订单商品行。
model OrderLine {
  sku: string
  quantity: int
  unitPrice: Pricing.Money
}

@description 待创建订单行的草稿。
model OrderLineDraft {
  sku: string
  quantity: int
}

@description 订单已提交。
public event OrderSubmitted {
  orderId: OrderId
  lines: list<OrderLine>
  total: Money
  submittedAt: instant
}

@description 仅本模块使用。
event OrderDraftChanged {
  orderId: OrderId
}

@description 提交订单的结果。
union SubmitResult {
  Accepted(OrderId)
  Rejected(OrderRejected)
}

@description 订单被拒绝。
error OrderRejected {
  reason: string
}

@description 提交订单。
service OrderPlacement {
  submit(orderId: OrderId): SubmitResult errors { OrderRejected }
}
`;

const shipping = `@description 履约模块。
module shipping

import { OrderSubmitted, OrderId } from '../sales/ordering'
import { Money } from '../sales/pricing'
import Pricing from '../sales/pricing'

@description 发货计划。
model ShipmentPlan {
  orderId: OrderId
  total: Money
  currency: Pricing.Currency
}

@description 仓库不可用。
error WarehouseUnavailable {
  warehouseId: string
}

service ShipmentPlanning {
  planFor(order: OrderSubmitted): ShipmentPlan
    errors { WarehouseUnavailable }
}
`;

const baseFiles: TestFile[] = [
  { path: "sales/pricing.domain", boundary: "sales", text: pricing },
  { path: "sales/ordering.domain", boundary: "sales", text: ordering },
  { path: "fulfillment/shipping.domain", boundary: "fulfillment", text: shipping },
];

describe("small custom semantic pass on top of Langium ASTs", () => {
  it("resolves relative path imports, aliases, qualified names, and the public closure", async () => {
    const sources = await parseFiles(baseFiles);
    const analysis = analyzeProject(sources);

    expect(analysis.diagnostics).toEqual([]);

    const orderingModule = analysis.modules.get("sales/ordering.domain")!;
    expect(orderingModule.bindings.get("Money")?.kind).toBe("symbol");
    expect(orderingModule.bindings.get("Pricing")?.kind).toBe("namespace");

    const orderLine = orderingModule.symbols.get("OrderLine")!;
    const money = analysis.modules.get("sales/pricing.domain")!.symbols.get("Money")!;
    expect(orderLine.outgoing.has(money)).toBe(true);

    const publicNames = publicNamesByBoundary(analysis).sales;
    expect(publicNames).toEqual([
      "sales/ordering.OrderId",
      "sales/ordering.OrderLine",
      "sales/ordering.OrderSubmitted",
      "sales/pricing.Currency",
      "sales/pricing.Money",
    ]);
    expect(publicNames).not.toContain("sales/ordering.OrderLineDraft");
    expect(publicNames).not.toContain("sales/ordering.OrderDraftChanged");
    expect(publicNames).not.toContain("sales/ordering.SubmitResult");
    expect(publicNamesByBoundary(analysis).fulfillment).toEqual([]);
  });

  it("reports a cross-boundary reference to a type outside the public closure", async () => {
    const badFile: TestFile = {
      path: "fulfillment/bad.domain",
      boundary: "fulfillment",
      text: `@description 非法的跨边界引用。
module bad

import { OrderLineDraft } from '../sales/ordering'

model BadModel {
  draft: OrderLineDraft
}
`,
    };
    const analysis = analyzeProject(await parseFiles([...baseFiles, badFile]));

    const relevant = analysis.diagnostics.filter(d => d.code === "DSL4002");
    expect(relevant).toHaveLength(1);
    expect(relevant[0].message).toContain("OrderLineDraft");
    expect(relevant[0].message).toContain("boundary 'sales'");
    expect(relevant[0].range).toBeDefined();
  });

  it("reports a missing import target and an unresolved type", async () => {
    const badFile: TestFile = {
      path: "fulfillment/broken.domain",
      boundary: "fulfillment",
      text: `module broken

import { Missing } from './does-not-exist'

model Broken {
  value: Missing
}
`,
    };
    const analysis = analyzeProject(await parseFiles([badFile]));
    expect(analysis.diagnostics.map(d => d.code)).toEqual(["DSL2001", "DSL3001"]);
  });

  it("reports a plain event that leaks through the public closure", async () => {
    const exposing: TestFile = {
      path: "sales/exposing.domain",
      boundary: "sales",
      text: `module exposing

import { OrderDraftChanged } from './ordering'

public event Exposed {
  inner: OrderDraftChanged
}
`,
    };
    const analysis = analyzeProject(await parseFiles([...baseFiles, exposing]));
    expect(analysis.diagnostics.map(d => d.code)).toEqual(["DSL4003"]);
    expect(analysis.diagnostics[0].message).toContain("OrderDraftChanged");
  });
});
