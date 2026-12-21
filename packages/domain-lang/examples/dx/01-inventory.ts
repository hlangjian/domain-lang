import {
  defineModule,
  defineProgram,
  enumeration,
  list,
  map,
  model,
  optional,
  scalar,
  typeAlias,
  union,
  variant,
  withMetadata,
  type Infer,
} from "domain-lang";

const Sku = typeAlias("Sku", scalar("string"), {
  description: "Stock keeping unit.",
  examples: ["BOOK-0001"],
  constraints: { pattern: "^[A-Z]{3,5}-\\d{4}$" },
});

const Category = enumeration("Category", ["Book", "Device"], {
  description: "A top-level catalog category.",
});

const Quantity = withMetadata(scalar("int"), {
  description: "A non-negative item count.",
  constraints: { minimum: 0, maximum: 9999 },
});

const BookDetails = model("BookDetails", {
  isbn: withMetadata(scalar("string"), {
    examples: ["978-0-13-110362-7"],
  }),
  pages: withMetadata(scalar("int"), {
    constraints: { minimum: 1 },
  }),
});

const DeviceDetails = model("DeviceDetails", {
  warrantyMonths: withMetadata(scalar("int"), {
    constraints: { minimum: 0 },
  }),
});

const ItemDetails = union("ItemDetails", {
  Book: variant(BookDetails, { description: "Printed book details." }),
  Device: variant(DeviceDetails, { description: "Electronic device details." }),
});

const StockItem = model(
  "StockItem",
  {
    sku: withMetadata(Sku, { description: "Stable catalog identifier." }),
    name: withMetadata(scalar("string"), {
      constraints: { minLength: 1, maxLength: 120 },
    }),
    category: Category,
    onHand: Quantity,
    reserved: optional(Quantity),
    details: ItemDetails,
    tags: list(scalar("string")),
    attributes: map(scalar("string"), scalar("string")),
    restockAt: optional(scalar("instant")),
  },
  {
    description: "An item currently tracked by the warehouse.",
    annotations: { owner: "warehouse-team", pii: false },
  }
);

// `Infer` is compile-time only; there is no runtime parse() here.
type StockItem = Infer<typeof StockItem>;
const typeCheck: StockItem = {
  sku: "BOOK-0001",
  name: "Domain-Driven Design",
  category: "Book",
  onHand: 4,
  details: { kind: "Book", value: { isbn: "978-0-13-110362-7", pages: 560 } },
  tags: ["architecture"],
  attributes: new Map([["shelf", "A-3"]]),
};
void typeCheck;

export default defineProgram([
  defineModule({
    boundary: "warehouse",
    name: "catalog",
    description: "Warehouse inventory model.",
    declarations: [
      Sku,
      Category,
      BookDetails,
      DeviceDetails,
      ItemDetails,
      StockItem,
    ],
  }),
]);
