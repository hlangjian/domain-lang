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

The experimental API layer is also available from the builder:

```ts
import { api, endpoint, optional, scalar } from "domain-lang-schema";

const getOrder = endpoint({
  name: "getOrder",
  method: "GET",
  path: "/orders/{orderId}",
  request: {
    path: { orderId: scalar("uuid") },
    headers: { "Accept-Language": optional(scalar("string")) },
  },
  responses: {
    Ok: { statusCode: 200, contentType: "application/json", body: Order },
  },
});

const OrderApi = api({ name: "OrderApi", endpoints: [getOrder] });
```

Pass `endpoints` and `apis` to `defineModule(...)`; `defineProgram(...)`
produces the same EndpointIR/ApiIR as the `.domain` frontend. Endpoint refs use
direct target ids, so an api can reference endpoints declared in other modules.

## License

MIT
