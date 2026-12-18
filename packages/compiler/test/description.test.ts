import { describe, expect, it } from "vitest";
import { EmptyFileSystem } from "langium";
import { parseHelper } from "langium/test";
import { createDomainServices } from "../src/language/domain-module.js";
import { decodeDescription } from "../src/language/description.js";
import type {
  DomainFile,
  EnumDecl,
  EventDecl,
  ModelDecl,
  ServiceDecl,
  UnionDecl,
} from "../src/language/generated/ast.js";

const services = createDomainServices(EmptyFileSystem).domain;
const parse = parseHelper<DomainFile>(services);

const source = `@description 订单模块，负责下单流程。
module ordering

@description 订单中一行。
model OrderLine {
  @description 数量。
  quantity: int

  @description {
    单价。

    允许 Markdown 片段 \`{ "currency": "CNY" }\` 和更深的代码块：

    {
      "currency": "CNY"
    }
  }
  unitPrice: Money
}

@description {
  订单状态。
}
enum Status {
  @description 草稿。
  Draft
  @description {
    已支付。
    可进入履约流程。
  }
  Paid
}

@description {
  支付结果。
}
union PaymentResult {
  @description 成功。
  Paid(Receipt)
  @description 等待支付。
  Waiting
}

@description 草稿订单。
type DraftOrder = Order

@description 订单不符合要求。
error InvalidOrder {
  @description 出错的字段名。
  field: string
}

@description 订单已提交。
public event OrderSubmitted {
  orderId: OrderId
  @description 总金额。
  total: Money
}

@description 仅内部使用的事件。
event DomainOnly {
  payload: string
}

@description 下单服务。
service OrderPlacement {
  @description 创建订单。
  place(
    @description 客户编号。
    customerId: CustomerId,
    @description 商品列表。
    lines: list<OrderLine>
  ): PaymentResult errors { InvalidOrder }
}
`;

describe("@description custom lexer", () => {
  it("parses single-line and indentation-delimited blocks attached to declarations", async () => {
    const document = await parse(source, {
      documentUri: "file:///spike/sales/ordering.domain",
    });

    expect(document.parseResult.lexerErrors).toEqual([]);
    expect(document.parseResult.parserErrors).toEqual([]);

    const file = document.parseResult.value;
    expect(file.module?.name).toBe("ordering");
    expect(decodeDescription(file.module!.description!).text).toBe(
      "订单模块，负责下单流程。"
    );

    const orderLine = file.declarations[0] as ModelDecl;
    expect(orderLine.name).toBe("OrderLine");
    expect(decodeDescription(orderLine.description!).text).toBe("订单中一行。");
    expect(orderLine.fields[0].name).toBe("quantity");
    expect(decodeDescription(orderLine.fields[1].description!).text).toBe(
      [
        "单价。",
        "",
        "允许 Markdown 片段 `{ \"currency\": \"CNY\" }` 和更深的代码块：",
        "",
        "{",
        "  \"currency\": \"CNY\"",
        "}",
      ].join("\n")
    );

    const status = file.declarations[1] as EnumDecl;
    expect(decodeDescription(status.description!).text).toBe("订单状态。");
    expect(status.members.map(m => m.name)).toEqual(["Draft", "Paid"]);
    expect(decodeDescription(status.members[1].description!).text).toBe(
      "已支付。\n可进入履约流程。"
    );

    const paymentResult = file.declarations[2] as UnionDecl;
    expect(paymentResult.variants.map(v => v.name)).toEqual(["Paid", "Waiting"]);
    expect(paymentResult.variants[0].payload?.target?.$refText).toBe("Receipt");
    expect(decodeDescription(paymentResult.description!).text).toBe("支付结果。");

    const publicEvent = file.declarations.find(
      d => d.$type === "EventDecl" && d.name === "OrderSubmitted"
    ) as EventDecl;
    const domainEvent = file.declarations.find(
      d => d.$type === "EventDecl" && d.name === "DomainOnly"
    ) as EventDecl;
    expect(publicEvent.isPublic).toBe(true);
    expect(domainEvent.isPublic).toBe(false);
    expect(decodeDescription(publicEvent.fields[1].description!).text).toBe("总金额。");

    const service = file.declarations.find(
      d => d.$type === "ServiceDecl"
    ) as ServiceDecl;
    expect(service.operations[0].description).toContain("创建订单");
    expect(service.operations[0].params).toHaveLength(2);
    expect(decodeDescription(service.operations[0].params[0].description!).text).toBe(
      "客户编号。"
    );
  });

  it("reports a lexer error for an unterminated description block", async () => {
    const document = await parse(
      ["@description {", "  never closed", "model Broken {", "}"].join("\n"),
      { documentUri: "file:///spike/broken.domain" }
    );

    expect(document.parseResult.lexerErrors.length).toBeGreaterThan(0);
    expect(document.parseResult.lexerErrors[0].message).toContain("@");
  });
});
