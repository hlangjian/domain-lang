# Endpoint / API 描述实验

2026-12-19 的实验：在 `.domain` 语言里加入独立的 `endpoint` 和
`api` 顶层声明，复用已有类型系统和 Boundary 语义。`Service` 保持协议中立。
endpoint/api 可以写在 `.api` 文件里，也可以和模型写在同一个 `.domain` 文件。

## 语法

### Endpoint

```text
import { Order, OrderId, OrderNotFound } from "./models"

endpoint getOrder {
  GET "/orders/{orderId}"

  request {
    path {
      orderId: OrderId
    }

    query {
      includeLines?: bool
    }

    headers {
      "Accept-Language"?: string
      "X-Request-Id": string
    }

    content-type "application/json"
    body SomeRequestType
  }

  responses {
    Ok {
      content-type "application/json"
      status-code 200
      headers {
        ETag: string
      }
      body Order
    }

    NotFound {
      content-type "application/problem+json"
      status-code 404
      body OrderNotFound
    }

    NoContent {
      status-code 204
    }
  }
}
```

`endpoint` 的结构：

```text
name, description?
method: GET | POST | PUT | PATCH | DELETE | HEAD | OPTIONS
path: STRING (支持 {param} 占位符)
request:
  path         name: Type
  query        name?: Type
  headers      HeaderName?: Type
  content-type?   STRING
  body?        Type
responses:
  name
  content-type?   STRING (MIME 格式校验)
  status-code     INT
  headers?        HeaderName?: Type
  body?           Type
```

Header 名称可以用裸 ID，也可以用带引号的字符串（含 `-` 等字符时）。
`optional` 用 `?` 标记，而不是 `optional<T>`。request/response 都必须
同时声明 content-type 和 body，或两者都不声明。没有 body 的 response
也不应声明 content-type。

### Api 组合

endpoint 可以写在不同的 `.api` 文件里，再由 `api` 通过普通 import 组合：

```text
// file order_api.api
import { getOrder } from "./get_order.api"
import { listOrders } from "./list_orders.api"

api OrderApi {
  endpoints { getOrder, listOrders }
}
```

`api` 只持有 endpoint 引用，不重新声明 method/path。一个 endpoint 可以被
多个 api 引用；同一个 api 内重复引用会被拒绝。扩展名省略的 import 仍默认查找
`.domain`（兼容已有模型）；引用 `.api` 文件时显式写 `.api`。

## Path 与 request.path 的对应关系

path 模板里的 `{orderId}` 是参数名，`request.path` 里的
`orderId: OrderId` 是类型。分析器要求两个集合严格一致：

- 模板中有占位符但 request.path 没声明：`DSL6002`
- request.path 声明了模板中不存在的参数：`DSL6003`
- 同一路径参数/占位符重复：`DSL6001` / `DSL6004`
- path 参数类型不是 URL 可序列化的 scalar、enum 或 alias：`DSL6005`

允许的 path 参数类型是 `string`、数字、`bool`、`uuid`、日期时间类型以及
enum / scalar alias。model、union、error、list、map、optional、stream、void
都不允许作为 path 参数。

路由冲突按 `method + 归一化路径形状` 判断：`/orders/{id}` 和
`/orders/{orderId}` 都视为 `/orders/{}`，同一个 api 中同时出现会报
`DSL6017`。

## 语义校验代码

| code | 含义 |
|---|---|
| `DSL6001` | 非法 path 模板、重复/未闭合占位符 |
| `DSL6002` | path 占位符缺少 request.path 声明 |
| `DSL6003` | request.path 声明不在 path 模板中 |
| `DSL6004` | path/query 参数重复声明 |
| `DSL6005` | path 参数类型不可 URL 序列化 |
| `DSL6006` | query 参数类型不可 URL 序列化 |
| `DSL6007` | 请求/响应 header 名大小写不敏感地重复 |
| `DSL6008` | 非法/保留 header 名，或 header 类型不允许 |
| `DSL6009` | 非法 HTTP status code |
| `DSL6010` | 非法 MIME content-type（request 或 response） |
| `DSL6011` | content-type 与 body 是否有值不匹配（request 或 response） |
| `DSL6012` | 同一 status + content-type 组合重复 |
| `DSL6013` | response 名重复 |
| `DSL6014` | api 引用了未知 endpoint |
| `DSL6015` | api 重复列出 endpoint |
| `DSL6016` | api 没有 endpoint |
| `DSL6017` | 同一 api 中归一化 method+path 冲突 |

已有的类型错误 DSL3001、builtin 使用限制等同样适用于 endpoint 中的类型引用。
加入 endpoint 后，模块顶层声明名（类型、service、endpoint、api）共用同一
命名空间，冲突会报 DSL2002。

## IR

`DomainModuleIR` 增加可选字段：

```ts
interface DomainModuleIR {
  // domain declarations 不变
  endpoints?: EndpointIR[];
  apis?: ApiIR[];
}
```

`EndpointIR` 包含 method/path/request/responses；每个 `EndpointResponseIR`
分别保存 name、statusCode、contentType、headers 和 body 的 TypeExpressionIR。
类型引用通过既有 `TypeExpressionIR` 参与解析、Public closure 可见性检查和
错误 diagnostics，因此没有另建一套类型系统。

这是为实验最小化改动而设计的：API 数据暂时挂在 DomainModuleIR 的可选字段上。
后续如果需要独立 API 版本/生命周期，可以再抽出 `ApiProgramIR`。

## 示例和测试

- `packages/compiler/examples/api-flow/`：models + endpoint 多文件 + api 组合
- `packages/compiler/test/api-description.test.ts`：9 个测试
  - endpoint 解析/IR 转换
  - path 占位符与 request.path 双向校验
  - path 参数类型与保留 header
  - status/content-type/重复 response 校验
  - 跨文件 import + api 组合 endpoint
  - unresolved / duplicate / route conflict
  - Langium workspace cross-reference 解析（api -> endpoint）
  - request content-type 与 body 配对
  - 通过项目加载器加载 `.api` 文件

运行：

```powershell
pnpm --dir packages/compiler exec tsx src/cli.ts check --config examples/api-flow/domain.config.json
```

或 `pnpm check:api-example`。

## OpenAPI 3.2 生成实验

`packages/core/src/api/openapi32.ts` 可以从 ProjectAnalysis 中的 api 生成
OpenAPI 3.2 文档，CLI 用法：

```powershell
domain-lang openapi --config domain.config.json --out openapi --api-version 0.1.0
```

仓库内示例可用 `pnpm generate:api-openapi` 重新生成，输出在
`packages/compiler/examples/api-flow/openapi/OrderApi.openapi.json`。
详细结果和发现的模型缺口见 [OPENAPI-3.2-EXPERIMENT.md](OPENAPI-3.2-EXPERIMENT.md)。

## 本次实验的边界

- 已有实验性的 OpenAPI 3.2 文档生成器（见上）；还没有服务端/客户端代码生成器。
- `.api` 和 `.domain` 共享同一语言/parser/LSP language id（`domain`），
  不是独立语言服务；Tree-sitter/Zed 目前只注册 `.domain` 扩展名。
- 没有 `stream<T>`、认证、base path、tag 等。
- response 只支持精确状态码，不支持 range/default；同一 status+content-type
  只能有一个分支。
- 请求 body 暂按 JSON 语义处理；`Content-Type` 等传输控制 header 不允许在
  header 块中重声明。
- 没有为新的 API 节点补充完整 formatter；现有 formatter 不会破坏它们。
- code-first TypeScript builder 已有 `endpoint(...)`、`api(...)`、
  `defineModule({ endpoints, apis })`，与 `.domain` 共用 IR/分析与 OpenAPI
  生成；详见 [CODE-FIRST.md](CODE-FIRST.md)。
- 新增的 API 关键字（`endpoint`、`api`、`request`、`path`、`query`、
  `headers`、`responses`、`body` 等）会成为全局关键字，需要避免在旧模型里
  将其作为字段名使用。
- endpoint 的跨 Boundary import 访问规则未定义；endpoint 内部引用的类型
  仍按已有 public closure 检查。
