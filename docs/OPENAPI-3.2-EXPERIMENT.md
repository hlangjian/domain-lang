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
| `request.contentType` + `request.body` | `requestBody.content.<media type>.schema`, `required: true` |
| response key + `statusCode` | Responses Object key |
| response `headers` | Response Object headers (Header Objects) |
| response `contentType` + `body` | Response Object content map |
| same status + multiple content types | merged into one response's content map |
| model / error / event fields | object schema with `required` from non-optional fields |
| enum | string schema with enum values |
| union | `oneOf` of object branches using `kind` const and optional `value` |
| type alias | schema alias / `$ref` |
| `list<T>` | array schema |
| `map<string, V>` | object with `additionalProperties: V` |
| `string` / `uuid` / `date` / `time` / `datetime` / `instant` / `duration` | string + format |
| `int` | integer `int32` |
| `long` | string `int64` (decimal digits; JSON has no lossless integer representation) |
| `bool` | boolean |
| `bytes` | string + format `byte` |
| `decimal` | string + format `decimal` |
| constructor metadata `description` / `examples` / `default` / `deprecated` / `constraints` | JSON Schema keywords on the schema occurrence (including nested list/map/optional types) |

`long` and `decimal` are strings on the wire (and in generated TS); `long` carries
the semantic `format: "int64"` hint because JSON numbers cannot represent the
full int64 range losslessly. `int` remains a JSON number with format `int32`.

Serialization shapes chosen by a generated TS target (for example `Map<K, V>`
versus a wire `Record<string, V>`) are generator-level decisions, not core IR
semantics. A consumer can write its own generator when it needs different wire
D types; the built-in TS/OpenAPI generators are reference implementations.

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

- **Streaming**: OpenAPI 3.2 `itemSchema` is not emitted yet. The current
  direction is to infer sequential media types (`text/event-stream`,
  `application/x-ndjson`, etc.) from `contentType` rather than add a separate
  `stream<T>` builder type; this needs a generator implementation and SSE
  event-envelope convention.
- **Cookies**: add `request.cookies`, mapped to `in: cookie` parameters.
- **Response description**: builder `description` is optional at the moment;
  the desired model is to drop response descriptions and not require response
  branch names in OpenAPI.
- **Metadata**: field/declaration metadata is carried in IR and the built-in
  OpenAPI generator consumes descriptions, examples, defaults, deprecation,
  constraints, operation metadata and security. Other generator-specific
  metadata can use `annotations`; typed validation code generation remains the
  consumer generator's responsibility.
- **Optional request bodies / status ranges**: not modeled.

## Validation

```powershell
pnpm build
pnpm --filter domain-lang exec vitest run test/openapi32.test.ts
pnpm generate:api-openapi
```

The tests cover valid 3.2 output, path/header/content mapping, union schemas,
same-status content alternatives, unrepresentable responses, CLI output,
`QUERY`/`TRACE`, typed request bodies, field/operation metadata, security
schemes and checked-in example parity.
