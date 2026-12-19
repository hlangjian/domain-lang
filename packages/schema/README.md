# domain-lang-schema

TypeScript code-first builder for
[domain-lang](https://github.com/hlangjian/domain-lang) models.

It produces the same Domain IR as the `.domain` parser, so semantic analysis,
boundary visibility and TypeScript generation are shared.

```ts
import {
  defineModule, defineProgram, model, optional, scalar, typeAlias, type Infer,
} from "domain-lang-schema";
import { analyzeProgram, generateTypeScript } from "domain-lang-core";

const OrderId = typeAlias("OrderId", scalar("uuid"));
const Order = model("Order", {
  id: OrderId,
  note: optional(scalar("string")),
});
type Order = Infer<typeof Order>;

const program = defineProgram([
  defineModule({ boundary: "sales", name: "ordering", declarations: [OrderId, Order] }),
]);
const files = generateTypeScript(analyzeProgram(program));
```

Builders include models, errors, events, enums, closed unions, type aliases,
services, operations, lists, maps, optional fields and lazy references.

## License

MIT
