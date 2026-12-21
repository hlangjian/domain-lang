# OpenAPI 3.2 generation

`generateOpenApi32(analysis, { apiVersion? })` in
`packages/domain-lang/src/core/api/openapi32.ts` turns API declarations exported by
`defineBoundary(...).exportedApis` into OpenAPI 3.2 documents. The CLI exposes it as:

```powershell
node packages/domain-lang/dist/cli.js openapi `
  --schema packages/domain-lang/examples/order-api.ts `
  --out generated-openapi --api-version 0.1.0
```

The checked-in [OrderApi.openapi.json](../packages/domain-lang/examples/openapi/OrderApi.openapi.json)
is generated from [order-api.ts](../packages/domain-lang/examples/order-api.ts) with
`pnpm generate:api-openapi`. Tests validate generated documents with
`@scalar/openapi-parser@0.29.38` (`valid: true`, version `3.2`).

Specification: [OpenAPI Specification v3.2.0](https://spec.openapis.org/oas/v3.2.0.html).

## Current mapping

| TypeScript builder | OpenAPI 3.2 |
|---|---|
| `endpoint(path, { method })` | Path Item operations, including `QUERY` and `TRACE` |
| endpoint `summary` / `description` / `tags` / `deprecated` | Operation Object fields |
| endpoint `operationId` | Operation Object `operationId` (otherwise derived from endpoint name) |
| API-scoped `securityFilter`s | Operation `security` requirements and `components.securitySchemes` |
| `request.path` | path parameters, always `required: true` |
| `request.query` | query parameters; optional comes from `optional(...)` |
| `request.headers` | header parameters |
| `request.cookies` | `in: cookie` parameters; optional comes from `optional(...)` |
| `request.contentType` + `request.body` | `requestBody.content.<media type>.schema` for complete bodies, `itemSchema` for sequential media types; `required` is true unless the body is `optional(...)` |
| response key + `statusCode` | Responses Object key; `number` or `1XX` … `5XX` range |
| response `headers` | Response Object headers (Header Objects) |
| response `contentType` + `body` | Response Object content map, using `schema` or streaming `itemSchema` |
| same status + multiple content types | merged into one response's content map |
| model / error / event fields | object schema with `required` from non-optional fields |
| enum | string schema with enum values |
| union | `oneOf` of object branches using `kind` const and optional `value` |
| type alias | schema alias / `$ref` |
| `list<T>` | array schema |
| `map<string, V>` | object with `additionalProperties: V` |
| `nullable<T>` | inline schema adds `"null"` to its `type` array (for example `["string", "null"]`); `$ref`/composed schemas use `anyOf: [T schema, { type: "null" }]`; does not change `required` |
| `string` / `uuid` / `date` / `time` / `datetime` / `instant` / `duration` | string + format |
| `int` | integer `int32` |
| `long` | string `int64` (decimal digits; JSON has no lossless integer representation) |
| `bool` | boolean |
| `bytes` | string + format `byte` |
| `decimal` | string + format `decimal` |
| `object` | object with no fixed properties; `additionalProperties: {}` |
| constructor metadata `description` / `examples` / `default` / `deprecated` / `constraints` | JSON Schema keywords applicable to the schema type on the schema occurrence (including nested list/map/optional types) |

`long` and `decimal` are strings on the wire (and in generated TS); `long` carries
the semantic `format: "int64"` hint because JSON numbers cannot represent the
full int64 range losslessly. `int` remains a JSON number with format `int32`.
The IR still retains numeric `constraints` for `long` and `decimal`, but the
built-in OpenAPI generator does not emit numeric keywords such as `minimum`
onto those string schemas. Consumers that need to validate numeric ranges must
do so in their own generator/validator.

Serialization shapes chosen by a generated TS target (for example `Map<K, V>`
versus a wire `Record<string, V>`) are generator-level decisions, not core IR
semantics. A consumer can write its own generator when it needs different wire
D types; the built-in TS/OpenAPI generators are reference implementations.

## Request/response details

- `request.cookies` maps each entry to an OpenAPI Parameter Object with
  `in: cookie`; `optional(...)` sets `required: false`. This is separate from
  an API-key security scheme that happens to use a cookie. Cookie names must be
  non-empty HTTP tokens (RFC 6265 `cookie-name`); invalid names such as
  `"session id"` are reported as `DSL6022`.
- `body: optional(T)` makes `requestBody.required` false. A body without
  `optional(...)` remains required.
- HTTP errors are ordinary Response Objects: declare them in the same
  `endpoint.responses` map with a 4xx/5xx status code and an error body. There
  is no separate API error list and no automatic mapping from `error(...)` or
  `service.operation.errors` to status codes. A consumer router/Zod generator
  can derive `.errors(...)` and a code→status table from these responses.
- `default` is an OpenAPI/JSON Schema annotation emitted from metadata. It does
  not remove a property from `required` and the built-in generator does not
  fill defaults; only `optional(...)` changes requiredness. A consumer Zod
  generator may choose `.default(...)` semantics for input schemas, but that
  is a generator policy and must be kept separate from output requiredness.
- Recursive models using `lazy(...)` are emitted as named TypeScript
  references and recursive `$ref`s; the OpenAPI generator does not expand
  cycles.
- `statusCode` accepts a numeric code or one of `"1XX"`, `"2XX"`, `"3XX"`,
  `"4XX"`, `"5XX"`. Ranges map directly to OpenAPI Responses Object pattern
  fields.
- Only constraints applicable to the generated schema type are emitted:
  numeric constraints on string-wire `long`/`decimal` stay in IR instead of
  becoming meaningless JSON Schema keywords on strings. For `$ref` fields the
  generator resolves the target through alias chains before filtering, so
  string-wire aliases drop numeric constraints while numeric `int` aliases keep
  them. Union declarations are generated as `oneOf` object branches, so their
  metadata is filtered as `object` constraints (`minProperties` is meaningful,
  `minimum` is not emitted).
- OpenAPI requires a Response Object `description`. Builder response branch
  names (`Ok`, `NotFound`, …) are internal and are never copied into it: with
  no explicit description metadata the generator emits an empty string. When
  several same-status content branches have explicit descriptions, those
  descriptions are joined with `\n\n` without branch-name prefixes.

### Streaming media types

Sequential media types (`application/jsonl`, `application/x-ndjson`,
`application/json-seq`, `application/geo+json-seq`, `text/event-stream`, and
`multipart/mixed`, case-insensitive and ignoring parameters) emit `itemSchema`
instead of `schema`, for both request and response bodies.

For `text/event-stream`, the builder body is the JSON payload carried in the
SSE `data` field. The generator wraps it in an SSE envelope item schema:

```json
{
  "type": "object",
  "required": ["data"],
  "properties": {
    "data": {
      "type": "string",
      "contentMediaType": "application/json",
      "contentSchema": { "$ref": "#/components/schemas/MyEvent" }
    },
    "event": { "type": "string" },
    "id": { "type": "string" },
    "retry": { "type": "integer", "minimum": 0 }
  }
}
```

The envelope follows OAS 3.2's SSE guidance: `data` is a string carrying
JSON-described content through `contentMediaType` + `contentSchema`; unknown
SSE fields and comments are ignored by the protocol. The builder currently has
no separate SSE event-name mapping: `event`, `id`, and `retry` are documented
as optional envelope fields, and the domain event type describes `data`.

For the other sequential media types, `itemSchema` is the schema of one item
(one JSON value per line, etc.), not an array schema.

Each boundary-exported `api` produces one `<apiName>.openapi.json`. An explicit endpoint
`operationId` wins; otherwise the generator uses the endpoint name, qualified
with the endpoint id when endpoint names collide inside an API. `info.version`
is a generator option because API versions are not part of the language model.

`apiKeySecurity(...)` maps to an OpenAPI `apiKey` scheme (`in` = `header`,
`query` or `cookie`; `parameterName` is the wire parameter name).
`openIdConnectSecurity(...)` maps to `openIdConnect`. Security filters belong to
an API and reference the actual scheme objects. All filters matching an endpoint
are ANDed into one Security Requirement Object; an endpoint with no matching
filter is public. OIDC scopes are optional and may be empty.

`openIdConnectUrl` is optional on the scheme so models can be analyzed before
deployment. Generating OpenAPI requires it, or a deployment-time mapping:

```ts
generateOpenApi32(analysis, {
  openIdConnectUrls: { Oidc: "https://accounts.example.com/.well-known/openid-configuration" },
});
```

The OIDC scheme's `scopes` array is a local typed allow-list used to validate
filter scope names; it is not emitted as non-standard OpenAPI fields. The
optional filter `accessToken: { format: "jwt" | "opaque" }` is carried in IR for
consumers but is also not a standard OpenAPI Security Scheme field.

## Shapes the generator currently rejects

It throws `OpenApi32GenerationError` instead of silently producing a lossy
document for:

- same-status response branches with different response headers — OpenAPI has
  one header map per status
- same-status branches mixing body and no-body responses
- request header parameters named `Accept` or `Authorization` — OpenAPI ignores
  such header parameters; use API security for authorization and model content
  negotiation separately
- duplicate `api` names across modules
- unresolved endpoint refs or missing content-type on a body
- an OpenID Connect scheme without `openIdConnectUrl` and no generator-time URL override

## Known model gaps and next steps

- **Metadata**: field/declaration metadata is carried in IR and the built-in
  OpenAPI generator consumes descriptions, examples, defaults, deprecation,
  constraints, operation metadata and security. Other generator-specific
  metadata can use `annotations`; typed validation code generation remains the
  consumer generator's responsibility.

## Validation

```powershell
pnpm build
pnpm --filter domain-lang exec vitest run test/openapi32.test.ts test/openapi32-extensions.test.ts
pnpm generate:api-openapi
```

The tests cover valid 3.2 output, path/header/content mapping, union schemas,
same-status content alternatives, unrepresentable responses, CLI output,
`QUERY`/`TRACE`, typed request bodies, cookies, optional request bodies, status
ranges, streaming `itemSchema`/SSE envelopes, field/operation metadata, security
schemes and checked-in example parity.
