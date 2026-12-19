# OpenAPI 3.2 生成实验

实现位于 `packages/core/src/api/openapi32.ts`，CLI 入口是：

```powershell
domain-lang openapi --config domain.config.json --out openapi [--api-version 0.1.0] [--json]
```

示例 `examples/api-flow` 会生成一个 `OrderApi.openapi.json`，已通过
`@scalar/openapi-parser@0.29.38` 的 `validate()` 检查（`valid: true`，
识别版本为 `3.2`）。

规范依据：[OpenAPI Specification v3.2.0](https://spec.openapis.org/oas/v3.2.0.html)
以及 [3.2.0 发布说明](https://www.openapis.org/blog/2025/09/23/announcing-openapi-v3-2)。

## 已映射的内容

| domain-lang | OpenAPI 3.2 |
|---|---|
| `endpoint method path` | Paths Object 下的 `get` / `post` / ... / `query` / `trace` |
| `request { path ... }` | 可选参数 `in: path`、`required: true` |
| `request { query ... }` | `in: query`，`required` 来自 `?` |
| `request { headers ... }` | `in: header` |
| `request { content-type, body }` | `requestBody.content.<media type>.schema`，`required: true` |
| `responses { Name { ... } }` | Responses Object 的 status code 键 |
| response 的 `headers` | Response Object 的 `headers`（Header Object） |
| response 的 `content-type + body` | Response Object 的 `content` map |
| 同一 status 多 content-type | 合并到同一个 Response Object 的 `content` map |
| model / error / event fields | object schema，`required` 不包含 `optional<T>` 字段 |
| enum | string schema + enum |
| union | `oneOf`，分支使用 `kind` const 和可选 `value`，与 TS 生成器一致 |
| type alias | 指向目标 schema 的 alias component |
| `list<T>` | `type: array, items` |
| `map<K,V>` | `type: object, additionalProperties`（只表达 value schema） |
| `string` / `uuid` / `date` / `time` / `datetime` / `instant` / `duration` | string + format |
| `int` / `long` | integer + `int32` / `int64` |
| `bool` | boolean |
| `bytes` | string + `format: byte` |
| `decimal` | string + 自定义 `format: decimal` |

OpenAPI 3.2 新增的 `QUERY` 方法和既有 `TRACE` 方法已加入 `HttpMethod` 与
grammar。3.2 的 `itemSchema` 目前**无法使用**，因为语言没有 `stream<T>` 或
sequential media type 的模型——这是这次研究发现的头号缺口。

## 生成器现在拒绝的情况

生成器不会悄悄生成有损文档，遇到以下情况抛 `OpenApi32GenerationError`：

- 同一 endpoint 的同一 status、多个 content-type 分支拥有不同的响应 header。
  OpenAPI 的 Response Object 每个 status 只有一个 `headers` map。
- 同一 status 下有的分支有 body、有的没有 body。
- request header 是 `Accept` 或 `Authorization`。规范规定 `in: header` 的
  `Accept`、`Content-Type`、`Authorization` 参数会被忽略；语言里还没有
  内容协商或 security scheme 来正确表达它们。
- 多个模块声明同名 `api`（生成文件会冲突）。
- unresolved endpoint、缺少 content-type 等不一致 IR。

## 研究过程中发现的缺口

### 1. 流式类型缺失（最重要）

OpenAPI 3.2 用 Media Type Object 的 `itemSchema` 描述 sequential media type
（SSE、NDJSON 等）。我们的 endpoint `body` 目前只能引用现有 TypeRef，没有
`stream<T>`。补语言类型后，生成器需要为 sequential media type 输出
`itemSchema`，而不是 `schema: {type: array}`。

### 2. 同一个 status 的多个 response 分支与 OpenAPI Response Object 不完全同构

domain-lang 的 response 原子是：

```text
name + status + contentType + headers + body
```

OpenAPI 的原子是：

```text
status key -> { description, headers(一个 map), content(多个 media type) }
```

所以相同 status 的两个分支可以共享 content map，但**不能有不同的 headers**。
当前生成器检测到 headers 不同会直接拒绝。语言层有两种解决方向：

- 约束：同 status 的所有分支 header 必须相同
- 扩展语言：引入 response group / headers 放在 status 层，content 放在里面

当前生成器也丢失了 response 分支名：description 会用分支名/描述聚合；OpenAPI
没有标准字段表达 “这个 content-type 对应哪个 branch name”。

### 3. response 分支 description 与 status summary 的冲突

同一 status 有多个 content-type 时只能写一个 Response Object description。
生成器只能拼接分支描述；要保留每个表示自己的文档，需要在语言里支持
response group，或使用 vendor extension。

### 4. Security / 特殊 header

没有 security scheme 概念，不能在语言里表达 OAuth/Bearer/API key；
`Authorization` 若声明为普通 header，在 OpenAPI 中会被忽略。`Accept` 同理。
当前语言只拒绝了 `Content-Type` 等若干保留 header，生成器对 `Accept` 和
`Authorization` 选择抛错。后续需要把 security 和 content negotiation 建模为
一等概念。

### 5. 参数序列化方式缺失

语言里有 `list<scalar>` 类型的 query/header 参数，但没有 OpenAPI 的
`style` / `explode` / `allowReserved`。生成器只能采用 OpenAPI 默认序列化：
query 的 `form` 默认 explode，path/header 的 `simple`。如果框架实际使用 CSV、
重复参数或其他规则，无法在语言中表达。需要增加参数级序列化语义，至少
`explode`/`delimiter`。

### 6. operationId 和 API 元数据

- 语言没有显式 `operationId`。生成器默认用 endpoint name；同一 api 中 endpoint
  name 冲突时使用模块路径做前缀，但这不稳定也不一定符合 SDK 命名习惯。
- OpenAPI `info.version` 必填；语言没有 API version。生成器先接受
  `--api-version` 选项（默认 `0.1.0`），这不是最终方案。
- 没有 servers/base path、tags、externalDocs、contact/license 等元数据。

### 7. 错误响应 body 的 wire shape 未定义

TS 生成器把 `error` 生成成 `Error` 子类，并带有 `data` 字段；但 JSON 线上
格式没有定义。OpenAPI 生成器目前把 error 当普通对象 schema（其 fields 直接作为
properties）。实际是 `{ code, message, data }` 还是 fields 本身，需要语言层面
明确，否则 OpenAPI 描述的是猜测的序列化形状。

### 8. map 与标量的 JSON 表示

- `map<K,V>` 生成 `additionalProperties: V`，完全丢失 K 的类型；JSON object
  的 key 只能是 string。语言应限制 map key 为 string/uuid/enum 等，或定义
  key 的编码。
- `long` (`integer/int64`) 在 JS 侧是 bigint；`bytes`、decimal、duration 的
  wire format 也没有统一约定。OpenAPI 格式能提供提示，但生成器/客户端需要
  一致的序列化规则。

### 9. 可选 request body、cookie 与 response 范围

- 只要写了 request body 就视为 required；OpenAPI requestBody 支持 optional，
  语言不能表达 “body 可省略”。
- 没有 cookie parameter。
- OpenAPI 支持 `default` 和 `2XX`/`4XX` 状态码范围；语言目前只有精确整数。
- 没有 deprecated、example、default、schema 约束（minimum/maxLength 等）。

### 10. 重复 API 名称只在生成器被发现

多个 `.api` 文件声明同名 `api` 目前允许各自存在，生成器生成多个文件时发现
冲突才报错。如果后面要做 api 片段合并，应在语义分析阶段统一处理。

## 运行与验证

```powershell
pnpm --filter domain-lang-cli exec vitest run test/openapi32.test.ts
pnpm run generate:api-openapi
```

测试覆盖：

- 验证生成文档被 Scalar 识别为 OpenAPI 3.2 且 `valid: true`
- `.api` 示例 → 文档结构、路径参数、header、content-type、components schema
- union → `oneOf`、同 status 多 content-type → content map
- 生成器拒绝同 status 不同 header
- CLI `openapi` 输出
- `QUERY` / `TRACE` 和 typed request body
- checked-in 的 `OrderApi.openapi.json` 与生成结果一致

依赖新增 `@scalar/openapi-parser@0.29.38`（仅 devDependency，用于测试验证）。
