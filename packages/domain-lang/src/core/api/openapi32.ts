import type { GeneratedFile } from "../codegen-sdk.js";
import {
  declarationTargets,
  endpointTypeReferences,
  resolveEndpointReference,
  type EndpointInfo,
  type ModuleInfo,
  type ProjectAnalysis,
  type SymbolInfo,
} from "../ir/analyze.js";
import type {
  ApiIR,
  EndpointIR,
  EndpointRequestIR,
  EndpointResponseIR,
  HeaderFieldIR,
  ModelDeclarationIR,
  MetadataIR,
  SchemaConstraintsIR,
  SecurityFilterIR,
  SecuritySchemeIR,
  TypeDeclarationIR,
  TypeExpressionIR,
} from "../ir/types.js";

export interface OpenApi32Options {
  /** `info.version`; the language does not yet model API versions. */
  readonly apiVersion?: string;
  /** Deployment-time OpenID discovery URLs, keyed by security scheme name. */
  readonly openIdConnectUrls?: Readonly<Record<string, string>>;
}

export interface OpenApi32Document {
  readonly [key: string]: unknown;
  readonly openapi: "3.2.0";
  readonly info: {
    readonly title: string;
    readonly version: string;
    readonly description?: string;
  };
  readonly paths: Record<string, Record<string, unknown>>;
  readonly security?: readonly Record<string, readonly string[]>[];
  readonly components: {
    readonly schemas: Record<string, unknown>;
    readonly securitySchemes?: Record<string, unknown>;
  };
}

export interface GeneratedOpenApi32File extends GeneratedFile {
  readonly apiName: string;
  readonly document: OpenApi32Document;
}

export class OpenApi32GenerationError extends Error {
  override readonly name = "OpenApi32GenerationError";
}

const SCALAR_SCHEMAS: Record<string, Record<string, unknown>> = {
  bool: { type: "boolean" },
  string: { type: "string" },
  bytes: { type: "string", format: "byte" },
  int: { type: "integer", format: "int32" },
  long: { type: "string", format: "int64" },
  decimal: { type: "string", format: "decimal" },
  uuid: { type: "string", format: "uuid" },
  date: { type: "string", format: "date" },
  time: { type: "string", format: "time" },
  datetime: { type: "string", format: "date-time" },
  instant: { type: "string", format: "date-time" },
  duration: { type: "string", format: "duration" },
  object: { type: "object", additionalProperties: {} },
};

function schemaKeyFor(symbol: SymbolInfo, allSymbols: readonly SymbolInfo[]): string {
  const sameName = allSymbols.filter(candidate => candidate.name === symbol.name);
  if (sameName.length === 1) {
    return symbol.name;
  }
  const moduleName = symbol.module.path
    .replace(/\.(?:domain|api)$/, "")
    .replace(/[^A-Za-z0-9._-]+/g, ".");
  return `${moduleName}.${symbol.name}`;
}

function buildSchemaKeys(
  symbols: readonly SymbolInfo[]
): Map<string, string> {
  const keys = new Map<string, string>();
  const used = new Set<string>();
  for (const symbol of symbols) {
    let key = schemaKeyFor(symbol, symbols);
    let suffix = 2;
    while (used.has(key)) {
      key = `${schemaKeyFor(symbol, symbols)}_${suffix++}`;
    }
    used.add(key);
    keys.set(symbol.id, key);
  }
  return keys;
}

function collectReachableSymbols(
  analysis: ProjectAnalysis,
  endpoints: readonly EndpointInfo[]
): SymbolInfo[] {
  const symbols = new Map<string, SymbolInfo>();
  const queue: SymbolInfo[] = [];
  const visit = (expression: TypeExpressionIR): void => {
    const resolution = analysis.resolvedTypes.get(expression);
    if (resolution?.kind === "symbol" && !symbols.has(resolution.symbol.id)) {
      symbols.set(resolution.symbol.id, resolution.symbol);
      queue.push(resolution.symbol);
    }
    for (const argument of expression.args) {
      visit(argument);
    }
  };
  for (const endpoint of endpoints) {
    for (const reference of endpointTypeReferences(endpoint.declaration)) {
      visit(reference);
    }
  }
  while (queue.length > 0) {
    const symbol = queue.pop()!;
    for (const reference of declarationTargets(symbol.declaration)) {
      visit(reference);
    }
  }
  return [...symbols.values()].sort((a, b) => a.id.localeCompare(b.id));
}

function optionalInner(
  reference: TypeExpressionIR,
  analysis: ProjectAnalysis
): TypeExpressionIR | undefined {
  const resolution = analysis.resolvedTypes.get(reference);
  return resolution?.kind === "builtin" &&
    resolution.name === "optional" &&
    reference.args.length === 1
    ? reference.args[0]
    : undefined;
}

function schemaTypeForReference(
  reference: TypeExpressionIR,
  analysis: ProjectAnalysis,
  seenSymbols = new Set<string>()
): string | undefined {
  const resolution = analysis.resolvedTypes.get(reference);
  if (!resolution) return undefined;
  if (resolution.kind === "builtin") {
    if (resolution.name === "list") return "array";
    if (resolution.name === "map") return "object";
    if (resolution.name === "nullable") {
      return reference.args[0]
        ? schemaTypeForReference(reference.args[0], analysis, seenSymbols)
        : undefined;
    }
    if (resolution.name === "optional") {
      return reference.args[0]
        ? schemaTypeForReference(reference.args[0], analysis, seenSymbols)
        : undefined;
    }
    const scalar = SCALAR_SCHEMAS[resolution.name];
    return typeof scalar?.type === "string" ? scalar.type : undefined;
  }
  const symbol = resolution.symbol;
  if (seenSymbols.has(symbol.id)) return undefined;
  seenSymbols.add(symbol.id);
  switch (symbol.declaration.kind) {
    case "model":
    case "error":
    case "event":
      return "object";
    case "enum":
      return "string";
    case "typeAlias":
      return schemaTypeForReference(symbol.declaration.target, analysis, seenSymbols);
    case "union":
      // The generated union representation is an object discriminated by `kind`.
      return "object";
    default:
      return undefined;
  }
}

function nullableSchema(schema: Record<string, unknown>): Record<string, unknown> {
  if (typeof schema.type === "string") {
    return { ...schema, type: [schema.type, "null"] };
  }
  if (
    Array.isArray(schema.type) &&
    schema.type.every(value => typeof value === "string")
  ) {
    if (schema.type.includes("null")) return schema;
    return { ...schema, type: [...schema.type, "null"] };
  }
  return { anyOf: [schema, { type: "null" }] };
}

function schemaForTypeBase(
  reference: TypeExpressionIR,
  analysis: ProjectAnalysis,
  schemaKeys: Map<string, string>
): Record<string, unknown> {
  const resolution = analysis.resolvedTypes.get(reference);
  if (!resolution) {
    throw new OpenApi32GenerationError(
      `Cannot generate OpenAPI: unresolved type '${reference.name}'`
    );
  }
  if (resolution.kind === "symbol") {
    const key = schemaKeys.get(resolution.symbol.id);
    if (!key) {
      throw new OpenApi32GenerationError(
        `Cannot generate OpenAPI: missing schema for '${resolution.symbol.name}'`
      );
    }
    return { $ref: `#/components/schemas/${key}` };
  }
  const scalar = SCALAR_SCHEMAS[resolution.name];
  if (scalar) {
    return { ...scalar };
  }
  if (resolution.name === "list" && reference.args.length === 1) {
    return {
      type: "array",
      items: schemaForType(reference.args[0], analysis, schemaKeys),
    };
  }
  if (resolution.name === "map" && reference.args.length === 2) {
    return {
      type: "object",
      additionalProperties: schemaForType(reference.args[1], analysis, schemaKeys),
    };
  }
  if (resolution.name === "optional" && reference.args.length === 1) {
    return schemaForType(reference.args[0], analysis, schemaKeys);
  }
  if (resolution.name === "nullable" && reference.args.length === 1) {
    return nullableSchema(schemaForType(reference.args[0], analysis, schemaKeys));
  }
  throw new OpenApi32GenerationError(
    `Cannot generate OpenAPI schema for built-in type '${resolution.name}'`
  );
}

function schemaForType(
  reference: TypeExpressionIR,
  analysis: ProjectAnalysis,
  schemaKeys: Map<string, string>
): Record<string, unknown> {
  const schema = schemaForTypeBase(reference, analysis, schemaKeys);
  return reference.metadata
    ? applyMetadata(schema, reference.metadata, schemaTypeForReference(reference, analysis))
    : schema;
}

function constraintsForSchema(
  schema: Record<string, unknown>,
  constraints: SchemaConstraintsIR,
  typeHint: string | undefined = undefined
): SchemaConstraintsIR {
  const type = typeHint ?? schema.type;
  if (type === "string") {
    const { minLength, maxLength, pattern } = constraints;
    return {
      ...(minLength !== undefined ? { minLength } : {}),
      ...(maxLength !== undefined ? { maxLength } : {}),
      ...(pattern !== undefined ? { pattern } : {}),
    };
  }
  if (type === "integer" || type === "number") {
    const { minimum, maximum, exclusiveMinimum, exclusiveMaximum, multipleOf } = constraints;
    return {
      ...(minimum !== undefined ? { minimum } : {}),
      ...(maximum !== undefined ? { maximum } : {}),
      ...(exclusiveMinimum !== undefined ? { exclusiveMinimum } : {}),
      ...(exclusiveMaximum !== undefined ? { exclusiveMaximum } : {}),
      ...(multipleOf !== undefined ? { multipleOf } : {}),
    };
  }
  if (type === "array") {
    const { minItems, maxItems, uniqueItems } = constraints;
    return {
      ...(minItems !== undefined ? { minItems } : {}),
      ...(maxItems !== undefined ? { maxItems } : {}),
      ...(uniqueItems !== undefined ? { uniqueItems } : {}),
    };
  }
  if (type === "object") {
    const { minProperties, maxProperties } = constraints;
    return {
      ...(minProperties !== undefined ? { minProperties } : {}),
      ...(maxProperties !== undefined ? { maxProperties } : {}),
    };
  }
  if (type !== undefined) {
    return {};
  }
  if (typeof schema.$ref === "string") {
    return {};
  }
  return constraints;
}

function applyMetadata(
  schema: Record<string, unknown>,
  metadata: MetadataIR,
  typeHint?: string
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...schema };
  if (metadata.description !== undefined) {
    result.description = metadata.description;
  }
  if (metadata.deprecated !== undefined) {
    result.deprecated = metadata.deprecated;
  }
  if (metadata.examples !== undefined) {
    result.examples = [...metadata.examples];
  }
  if (metadata.default !== undefined) {
    result.default = metadata.default;
  }
  if (metadata.constraints) {
    Object.assign(result, constraintsForSchema(result, metadata.constraints, typeHint));
  }
  return result;
}

function buildSecuritySchemes(
  schemes: readonly SecuritySchemeIR[] | undefined,
  options: OpenApi32Options
): Record<string, unknown> | undefined {
  if (!schemes || schemes.length === 0) {
    return undefined;
  }
  const result: Record<string, unknown> = {};
  for (const scheme of schemes) {
    if (scheme.kind === "apiKey") {
      result[scheme.name] = {
        type: "apiKey",
        in: scheme.in,
        name: scheme.parameterName,
        ...(scheme.description !== undefined ? { description: scheme.description } : {}),
      };
    } else {
      const openIdConnectUrl =
        options.openIdConnectUrls?.[scheme.name] ?? scheme.openIdConnectUrl;
      if (!openIdConnectUrl) {
        throw new OpenApi32GenerationError(
          `Cannot generate OpenAPI: OpenID Connect security scheme '${scheme.name}' has no openIdConnectUrl; provide it on the scheme or via openIdConnectUrls`
        );
      }
      result[scheme.name] = {
        type: "openIdConnect",
        openIdConnectUrl,
        ...(scheme.description !== undefined ? { description: scheme.description } : {}),
      };
    }
  }
  return result;
}

function applySecurityFilters(
  operation: Record<string, unknown>,
  api: ApiIR,
  endpointId: string
): void {
  const matching = (api.securityFilters ?? []).filter(filter =>
    filter.endpointIds.includes(endpointId)
  );
  if (matching.length === 0) {
    return;
  }
  const declared = new Set((api.securitySchemes ?? []).map(scheme => scheme.name));
  const requirement: Record<string, string[]> = {};
  for (const filter of matching as readonly SecurityFilterIR[]) {
    if (!declared.has(filter.schemeName)) {
      throw new OpenApi32GenerationError(
        `Cannot generate OpenAPI: security filter references undeclared scheme '${filter.schemeName}'`
      );
    }
    const scopes = (requirement[filter.schemeName] ??= []);
    for (const scope of filter.scopes) {
      if (!scopes.includes(scope)) {
        scopes.push(scope);
      }
    }
  }
  // Multiple filters are AND requirements: merge them into one Security
  // Requirement Object. The outer array remains available for alternatives.
  operation.security = [requirement];
}

function objectSchema(
  declaration: ModelDeclarationIR | Extract<TypeDeclarationIR, { kind: "error" }> | Extract<TypeDeclarationIR, { kind: "event" }>,
  analysis: ProjectAnalysis,
  schemaKeys: Map<string, string>
): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const field of declaration.fields) {
    const inner = optionalInner(field.type, analysis);
    const fieldType = inner ?? field.type;
    properties[field.name] = applyMetadata(
      schemaForType(fieldType, analysis, schemaKeys),
      field,
      schemaTypeForReference(fieldType, analysis)
    );
    if (!inner) {
      required.push(field.name);
    }
  }
  const schema: Record<string, unknown> = { type: "object", properties };
  if (required.length > 0) {
    schema.required = required;
  }
  return applyMetadata(schema, declaration);
}

function symbolSchema(
  symbol: SymbolInfo,
  analysis: ProjectAnalysis,
  schemaKeys: Map<string, string>
): Record<string, unknown> {
  const declaration = symbol.declaration;
  switch (declaration.kind) {
    case "model":
    case "error":
    case "event":
      return objectSchema(declaration, analysis, schemaKeys);
    case "enum": {
      const schema: Record<string, unknown> = {
        type: "string",
        enum: declaration.members.map(member => member.name),
      };
      return applyMetadata(schema, declaration);
    }
    case "union": {
      const branches = declaration.variants.map(variant => {
        const properties: Record<string, unknown> = {
          kind: { const: variant.name, type: "string" },
        };
        const required = ["kind"];
        if (variant.payload) {
          properties.value = schemaForType(variant.payload, analysis, schemaKeys);
          required.push("value");
        }
        const branch: Record<string, unknown> = {
          type: "object",
          properties,
          required,
          additionalProperties: false,
        };
        return applyMetadata(branch, variant);
      });
      return applyMetadata({ oneOf: branches }, declaration, "object");
    }
    case "typeAlias":
      return applyMetadata(
        schemaForType(declaration.target, analysis, schemaKeys),
        declaration,
        schemaTypeForReference(declaration.target, analysis)
      );
  }
}

function buildParameterSchema(
  reference: TypeExpressionIR,
  analysis: ProjectAnalysis,
  schemaKeys: Map<string, string>
): Record<string, unknown> {
  return schemaForType(reference, analysis, schemaKeys);
}

function buildHeaders(
  headers: readonly HeaderFieldIR[],
  analysis: ProjectAnalysis,
  schemaKeys: Map<string, string>
): Record<string, unknown> | undefined {
  if (headers.length === 0) {
    return undefined;
  }
  const result: Record<string, unknown> = {};
  for (const header of headers) {
    const value: Record<string, unknown> = {
      required: header.required,
      schema: applyMetadata(
        schemaForType(header.type, analysis, schemaKeys),
        header,
        schemaTypeForReference(header.type, analysis)
      ),
    };
    if (header.description) {
      value.description = header.description;
    }
    result[header.name] = value;
  }
  return result;
}

const SEQUENTIAL_MEDIA_TYPES = new Set([
  "application/jsonl",
  "application/x-ndjson",
  "application/json-seq",
  "application/geo+json-seq",
  "text/event-stream",
  "multipart/mixed",
]);

function mediaTypeName(contentType: string): string {
  return contentType.split(";", 1)[0].trim().toLowerCase();
}

function sseItemSchema(dataSchema: Record<string, unknown>): Record<string, unknown> {
  return {
    type: "object",
    required: ["data"],
    properties: {
      data: {
        type: "string",
        contentMediaType: "application/json",
        contentSchema: dataSchema,
      },
      event: { type: "string" },
      id: { type: "string" },
      retry: { type: "integer", minimum: 0 },
    },
  };
}

function buildMediaTypeObject(
  contentType: string,
  body: TypeExpressionIR,
  analysis: ProjectAnalysis,
  schemaKeys: Map<string, string>
): Record<string, unknown> {
  const mediaType = mediaTypeName(contentType);
  const bodySchema = schemaForType(body, analysis, schemaKeys);
  if (!SEQUENTIAL_MEDIA_TYPES.has(mediaType)) {
    return { schema: bodySchema };
  }
  return {
    itemSchema:
      mediaType === "text/event-stream" ? sseItemSchema(bodySchema) : bodySchema,
  };
}

function buildRequestBody(
  request: EndpointRequestIR,
  analysis: ProjectAnalysis,
  schemaKeys: Map<string, string>
): Record<string, unknown> | undefined {
  if (!request.body) {
    return undefined;
  }
  if (!request.contentType) {
    throw new OpenApi32GenerationError(
      "Cannot generate OpenAPI: request body has no content-type"
    );
  }
  const body = request.body;
  const required = optionalInner(body, analysis) === undefined;
  return {
    required,
    content: {
      [request.contentType.trim()]: buildMediaTypeObject(
        request.contentType,
        body,
        analysis,
        schemaKeys
      ),
    },
  };
}

function responseDescription(responses: readonly EndpointResponseIR[]): string {
  const descriptions = responses
    .map(response => response.description)
    .filter((description): description is string => description !== undefined && description !== "");
  return descriptions.join("\n\n");
}

function buildResponses(
  responses: readonly EndpointResponseIR[],
  analysis: ProjectAnalysis,
  schemaKeys: Map<string, string>,
  endpointName: string
): Record<string, unknown> {
  if (responses.length === 0) {
    throw new OpenApi32GenerationError(
      `Cannot generate OpenAPI: endpoint '${endpointName}' has no responses`
    );
  }
  const grouped = new Map<EndpointResponseIR["statusCode"], EndpointResponseIR[]>();
  for (const response of responses) {
    const group = grouped.get(response.statusCode) ?? [];
    group.push(response);
    grouped.set(response.statusCode, group);
  }
  const result: Record<string, unknown> = {};
  for (const [statusCode, group] of grouped) {
    const first = group[0];
    const headers = buildHeaders(first.headers, analysis, schemaKeys);
    const headerJson = JSON.stringify(headers ?? {});
    const firstHasBody = first.body !== undefined;
    const content: Record<string, unknown> = {};
    for (const response of group) {
      if ((response.body !== undefined) !== firstHasBody) {
        throw new OpenApi32GenerationError(
          `Cannot generate OpenAPI: endpoint '${endpointName}' has same-status responses with mixed body presence (status ${statusCode})`
        );
      }
      if (JSON.stringify(buildHeaders(response.headers, analysis, schemaKeys) ?? {}) !== headerJson) {
        throw new OpenApi32GenerationError(
          `Cannot generate OpenAPI: endpoint '${endpointName}' has same-status responses with different headers (status ${statusCode}); OpenAPI has one header map per response`
        );
      }
      if (!response.contentType || !response.body) {
        continue;
      }
      content[response.contentType.trim()] = buildMediaTypeObject(
        response.contentType,
        response.body,
        analysis,
        schemaKeys
      );
    }
    const responseObject: Record<string, unknown> = {
      description: responseDescription(group),
    };
    if (headers) {
      responseObject.headers = headers;
    }
    if (Object.keys(content).length > 0) {
      responseObject.content = content;
    }
    result[String(statusCode)] = responseObject;
  }
  return result;
}

function buildOperation(
  endpoint: EndpointIR,
  operationId: string,
  analysis: ProjectAnalysis,
  schemaKeys: Map<string, string>
): Record<string, unknown> {
  const parameters: Record<string, unknown>[] = [];
  for (const parameter of endpoint.request.path) {
    const value: Record<string, unknown> = {
      name: parameter.name,
      in: "path",
      required: true,
      schema: applyMetadata(
        buildParameterSchema(parameter.type, analysis, schemaKeys),
        parameter,
        schemaTypeForReference(parameter.type, analysis)
      ),
    };
    if (parameter.description !== undefined) {
      value.description = parameter.description;
    }
    parameters.push(value);
  }
  for (const parameter of endpoint.request.query) {
    const value: Record<string, unknown> = {
      name: parameter.name,
      in: "query",
      required: parameter.required,
      schema: applyMetadata(
        buildParameterSchema(parameter.type, analysis, schemaKeys),
        parameter,
        schemaTypeForReference(parameter.type, analysis)
      ),
    };
    if (parameter.description !== undefined) {
      value.description = parameter.description;
    }
    parameters.push(value);
  }
  for (const header of endpoint.request.headers) {
    const lower = header.name.toLowerCase();
    if (lower === "accept" || lower === "authorization") {
      throw new OpenApi32GenerationError(
        `Cannot generate OpenAPI: header parameter '${header.name}' is ignored by OpenAPI; model content negotiation or security separately`
      );
    }
    const parameter: Record<string, unknown> = {
      name: header.name,
      in: "header",
      required: header.required,
      schema: applyMetadata(
        schemaForType(header.type, analysis, schemaKeys),
        header,
        schemaTypeForReference(header.type, analysis)
      ),
    };
    if (header.description) {
      parameter.description = header.description;
    }
    parameters.push(parameter);
  }
  for (const cookie of endpoint.request.cookies ?? []) {
    const parameter: Record<string, unknown> = {
      name: cookie.name,
      in: "cookie",
      required: cookie.required,
      schema: applyMetadata(
        schemaForType(cookie.type, analysis, schemaKeys),
        cookie,
        schemaTypeForReference(cookie.type, analysis)
      ),
    };
    if (cookie.description) {
      parameter.description = cookie.description;
    }
    parameters.push(parameter);
  }
  const operation: Record<string, unknown> = {
    operationId: endpoint.operationId ?? operationId,
  };
  if (endpoint.summary !== undefined) {
    operation.summary = endpoint.summary;
  }
  if (endpoint.description) {
    operation.description = endpoint.description;
  }
  if (endpoint.deprecated !== undefined) {
    operation.deprecated = endpoint.deprecated;
  }
  if (endpoint.tags !== undefined) {
    operation.tags = [...endpoint.tags];
  }
  if (parameters.length > 0) {
    operation.parameters = parameters;
  }
  const requestBody = buildRequestBody(endpoint.request, analysis, schemaKeys);
  if (requestBody) {
    operation.requestBody = requestBody;
  }
  operation.responses = buildResponses(endpoint.responses, analysis, schemaKeys, endpoint.name);
  return operation;
}

function generateDocumentForApi(
  analysis: ProjectAnalysis,
  moduleInfo: ModuleInfo,
  api: ApiIR,
  options: OpenApi32Options
): OpenApi32Document {
  const endpointsById = new Map<string, EndpointInfo>();
  for (const candidate of analysis.modules.values()) {
    for (const endpoint of candidate.endpoints.values()) {
      endpointsById.set(endpoint.id, endpoint);
    }
  }
  const endpoints: EndpointInfo[] = [];
  for (const reference of api.endpointRefs) {
    const endpoint = resolveEndpointReference(
      moduleInfo,
      reference.name,
      reference.targetId,
      endpointsById
    );
    if (!endpoint) {
      throw new OpenApi32GenerationError(
        `Cannot generate OpenAPI: unresolved endpoint '${reference.name}' in api '${api.name}'`
      );
    }
    endpoints.push(endpoint);
  }
  const symbols = collectReachableSymbols(analysis, endpoints);
  const schemaKeys = buildSchemaKeys(symbols);
  const schemas: Record<string, unknown> = {};
  for (const symbol of symbols) {
    schemas[schemaKeys.get(symbol.id)!] = symbolSchema(symbol, analysis, schemaKeys);
  }
  const nameCounts = new Map<string, number>();
  for (const endpoint of endpoints) {
    nameCounts.set(endpoint.name, (nameCounts.get(endpoint.name) ?? 0) + 1);
  }
  const paths: Record<string, Record<string, unknown>> = {};
  for (const endpoint of endpoints) {
    const declaration = endpoint.declaration;
    const pathItem = paths[declaration.path] ?? (paths[declaration.path] = {});
    const method = declaration.method.toLowerCase();
    const baseOperationId = (nameCounts.get(endpoint.name) ?? 0) > 1
      ? endpoint.module.path
          .replace(/\.(?:domain|api)$/, "")
          .replace(/[^A-Za-z0-9._-]+/g, ".")
          .concat(".", endpoint.name)
      : endpoint.name;
    if (method in pathItem) {
      throw new OpenApi32GenerationError(
        `Cannot generate OpenAPI: duplicate operation ${declaration.method} ${declaration.path}`
      );
    }
    const operation = buildOperation(declaration, baseOperationId, analysis, schemaKeys);
    applySecurityFilters(operation, api, endpoint.id);
    pathItem[method] = operation;
  }
  const info: OpenApi32Document["info"] = {
    title: api.name,
    version: options.apiVersion ?? "0.1.0",
    ...(api.description ? { description: api.description } : {}),
  };
  const securitySchemes = buildSecuritySchemes(api.securitySchemes, options);
  return {
    openapi: "3.2.0",
    info,
    paths,
    components: {
      schemas,
      ...(securitySchemes ? { securitySchemes } : {}),
    },
  };
}

/**
 * Generate one OpenAPI 3.2 document per top-level `api` declaration.
 *
 * The document is JSON encoded with two-space indentation. This experiment
 * intentionally covers a strict subset of the OAS and throws
 * OpenApi32GenerationError for shapes OpenAPI cannot represent faithfully.
 */
export function generateOpenApi32(
  analysis: ProjectAnalysis,
  options: OpenApi32Options = {}
): GeneratedOpenApi32File[] {
  const apis: { api: ApiIR; module: ModuleInfo }[] = [];
  const exportedApiIds = new Set(
    analysis.boundaries.flatMap(boundary => boundary.exportedApis ?? [])
  );
  for (const moduleInfo of analysis.modules.values()) {
    for (const api of moduleInfo.ir.apis ?? []) {
      if (exportedApiIds.has(api.id)) {
        apis.push({ api, module: moduleInfo });
      }
    }
  }
  const names = new Set<string>();
  const files: GeneratedOpenApi32File[] = [];
  for (const { api, module } of apis) {
    if (names.has(api.name)) {
      throw new OpenApi32GenerationError(
        `Cannot generate OpenAPI: api name '${api.name}' is declared in multiple modules`
      );
    }
    names.add(api.name);
    const document = generateDocumentForApi(analysis, module, api, options);
    files.push({
      apiName: api.name,
      path: `${api.name}.openapi.json`,
      content: `${JSON.stringify(document, null, 2)}\n`,
      document,
    });
  }
  return files;
}
