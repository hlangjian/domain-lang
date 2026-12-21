import {
  symbolId,
  type ApiIR,
  type ApiKeySecuritySchemeIR,
  type DeclarationIR,
  type DomainModuleIR,
  type DomainProgramIR,
  type EndpointIR,
  type EndpointRequestIR,
  type EndpointResponseIR,
  type EnumMemberIR,
  type FieldIR,
  type HeaderFieldIR,
  type HttpMethod,
  type MetadataIR,
  type OpenIdConnectSecuritySchemeIR,
  type OperationIR,
  type ParameterIR,
  type PathParameterIR,
  type QueryParameterIR,
  type SchemaConstraintsIR,
  type SecurityRequirementIR,
  type SecuritySchemeIR,
  type TypeExpressionIR,
  type TypeReferenceContext,
  type UnionVariantIR,
} from "../core/index.js";

declare const schemaOutput: unique symbol;

export interface Schema<Output = unknown> {
  readonly [schemaOutput]?: Output;
  readonly kind: string;
  readonly name: string;
}

export type Infer<S> = S extends Schema<infer Output> ? Output : never;

export type SchemaConstraints = SchemaConstraintsIR;

/**
 * Generator-neutral metadata accepted by builders. `examples` and `default`
 * are typed against the wrapped schema by `withMetadata`.
 */
export interface SchemaMetadata<Output = unknown> {
  readonly description?: string;
  readonly deprecated?: boolean;
  readonly examples?: readonly Output[];
  readonly default?: Output;
  readonly constraints?: SchemaConstraints;
  readonly annotations?: Readonly<Record<string, unknown>>;
}

export type DeclarationOptions = SchemaMetadata<unknown>;

export type MetadataSchema<S extends Schema<any>> = S & {
  readonly metadata: SchemaMetadata<Infer<S>>;
};

const metadataSource = Symbol("domain-lang.metadataSource");

/**
 * Attach field/parameter metadata without changing the schema's TypeScript
 * output type. `Infer` of the returned schema is identical to the original.
 */
export function withMetadata<S extends Schema<any>>(
  schema: S,
  metadata: SchemaMetadata<Infer<S>>
): MetadataSchema<S> {
  const normalized = normalizeMetadata(metadata);
  return {
    ...schema,
    metadata: normalized as SchemaMetadata<Infer<S>>,
    [metadataSource]: schema,
  } as MetadataSchema<S>;
}

function originalSchema(schema: Schema<any>): Schema<any> {
  let current = schema;
  while (Object.prototype.hasOwnProperty.call(current, metadataSource)) {
    current = (current as unknown as Record<symbol, Schema<any>>)[metadataSource];
  }
  return current;
}

function validateConstraints(constraints: SchemaConstraints): void {
  const numeric = [
    "minLength",
    "maxLength",
    "minimum",
    "maximum",
    "exclusiveMinimum",
    "exclusiveMaximum",
    "multipleOf",
    "minItems",
    "maxItems",
    "minProperties",
    "maxProperties",
  ] as const;
  for (const key of numeric) {
    const value = constraints[key];
    if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value))) {
      throw new TypeError(`withMetadata: constraint '${key}' must be a finite number`);
    }
  }
  const integerKeys = [
    "minLength",
    "maxLength",
    "minItems",
    "maxItems",
    "minProperties",
    "maxProperties",
  ] as const;
  for (const key of integerKeys) {
    const value = constraints[key];
    if (value !== undefined && (!Number.isInteger(value) || value < 0)) {
      throw new TypeError(`withMetadata: constraint '${key}' must be a non-negative integer`);
    }
  }
  if (constraints.multipleOf !== undefined && constraints.multipleOf <= 0) {
    throw new TypeError("withMetadata: constraint 'multipleOf' must be greater than zero");
  }
  if (constraints.pattern !== undefined) {
    if (typeof constraints.pattern !== "string") {
      throw new TypeError("withMetadata: constraint 'pattern' must be a string");
    }
    try {
      new RegExp(constraints.pattern);
    } catch {
      throw new TypeError(`withMetadata: constraint 'pattern' is not a valid regular expression`);
    }
  }
  if (constraints.uniqueItems !== undefined && typeof constraints.uniqueItems !== "boolean") {
    throw new TypeError("withMetadata: constraint 'uniqueItems' must be a boolean");
  }
  const allowed = new Set<string>([
    ...numeric,
    "pattern",
    "uniqueItems",
  ]);
  for (const key of Object.keys(constraints)) {
    if (!allowed.has(key)) {
      throw new TypeError(`withMetadata: unsupported constraint '${key}'`);
    }
  }
}

function normalizeMetadata<Output>(metadata: SchemaMetadata<Output>): MetadataIR {
  if (metadata.description !== undefined && typeof metadata.description !== "string") {
    throw new TypeError("withMetadata: 'description' must be a string");
  }
  if (metadata.deprecated !== undefined && typeof metadata.deprecated !== "boolean") {
    throw new TypeError("withMetadata: 'deprecated' must be a boolean");
  }
  if (metadata.examples !== undefined && !Array.isArray(metadata.examples)) {
    throw new TypeError("withMetadata: 'examples' must be an array");
  }
  if (metadata.constraints !== undefined) {
    validateConstraints(metadata.constraints);
  }
  if (
    metadata.annotations !== undefined &&
    (metadata.annotations === null ||
      typeof metadata.annotations !== "object" ||
      Array.isArray(metadata.annotations))
  ) {
    throw new TypeError("withMetadata: 'annotations' must be an object");
  }
  return {
    ...(metadata.description !== undefined ? { description: metadata.description } : {}),
    ...(metadata.deprecated !== undefined ? { deprecated: metadata.deprecated } : {}),
    ...(metadata.examples !== undefined ? { examples: [...metadata.examples] } : {}),
    ...(metadata.default !== undefined ? { default: metadata.default } : {}),
    ...(metadata.constraints !== undefined
      ? { constraints: { ...metadata.constraints } }
      : {}),
    ...(metadata.annotations !== undefined
      ? { annotations: { ...metadata.annotations } }
      : {}),
  };
}

type Simplify<T> = { [K in keyof T]: T[K] };

export type BuiltinScalarName =
  | "bool"
  | "string"
  | "bytes"
  | "int"
  | "long"
  | "decimal"
  | "uuid"
  | "date"
  | "time"
  | "datetime"
  | "instant"
  | "duration"
  | "void";

export interface BuiltinScalarOutput {
  bool: boolean;
  string: string;
  bytes: Uint8Array;
  int: number;
  long: bigint;
  decimal: string;
  uuid: string;
  date: string;
  time: string;
  datetime: string;
  instant: string;
  duration: string;
  void: void;
}

export interface ScalarSchema<Name extends BuiltinScalarName = BuiltinScalarName>
  extends Schema<BuiltinScalarOutput[Name]> {
  readonly kind: "scalar";
  readonly name: Name;
  readonly scalar: Name;
}

export function scalar<const Name extends BuiltinScalarName>(name: Name): ScalarSchema<Name> {
  return { kind: "scalar", name, scalar: name };
}

export interface TypeAliasSchema<Name extends string, Target extends Schema<any>>
  extends Schema<Infer<Target>>, SchemaMetadata {
  readonly kind: "typeAlias";
  readonly name: Name;
  readonly target: Target;
}

export function typeAlias<
  const Name extends string,
  Target extends Schema<any>
>(
  name: Name,
  target: Target,
  options: DeclarationOptions = {}
): TypeAliasSchema<Name, Target> {
  return { kind: "typeAlias", name, target, ...normalizeMetadata(options) };
}

export interface OptionalSchema<T extends Schema<any>>
  extends Schema<Infer<T> | undefined> {
  readonly kind: "optional";
  readonly name: string;
  readonly item: T;
}

export function optional<T extends Schema<any>>(item: T): OptionalSchema<T> {
  return { kind: "optional", name: "optional", item };
}

export interface ListSchema<T extends Schema<any>> extends Schema<Array<Infer<T>>> {
  readonly kind: "list";
  readonly name: string;
  readonly item: T;
}

export function list<T extends Schema<any>>(item: T): ListSchema<T> {
  return { kind: "list", name: "list", item };
}

export interface MapSchema<K extends Schema<any>, V extends Schema<any>>
  extends Schema<Map<Infer<K>, Infer<V>>> {
  readonly kind: "map";
  readonly name: string;
  readonly key: K;
  readonly value: V;
}

export function map<K extends Schema<any>, V extends Schema<any>>(
  key: K,
  value: V
): MapSchema<K, V> {
  return { kind: "map", name: "map", key, value };
}

export interface LazySchema<T extends Schema<any>> extends Schema<Infer<T>> {
  readonly kind: "lazy";
  readonly name: string;
  readonly get: () => T;
}

export function lazy<T extends Schema<any>>(get: () => T): LazySchema<T> {
  return { kind: "lazy", name: "lazy", get };
}

export type FieldMap = Record<string, Schema<any>>;

type OptionalFieldKeys<F extends FieldMap> = {
  [K in keyof F]: F[K] extends OptionalSchema<any> ? K : never;
}[keyof F];

type RequiredFieldKeys<F extends FieldMap> = Exclude<keyof F, OptionalFieldKeys<F>>;

export type ModelInfer<F extends FieldMap> = Simplify<
  { [K in RequiredFieldKeys<F>]: Infer<F[K]> } & {
    [K in OptionalFieldKeys<F>]?: Exclude<Infer<F[K]>, undefined>;
  }
>;

export interface ModelSchema<Name extends string, F extends FieldMap>
  extends Schema<ModelInfer<F>>, SchemaMetadata {
  readonly kind: "model";
  readonly name: Name;
  readonly fields: F;
}

export function model<const Name extends string, const F extends FieldMap>(
  name: Name,
  fields: F,
  options: DeclarationOptions = {}
): ModelSchema<Name, F> {
  return { kind: "model", name, fields, ...normalizeMetadata(options) };
}

export interface ErrorSchema<Name extends string, F extends FieldMap>
  extends Schema<ModelInfer<F>>, SchemaMetadata {
  readonly kind: "error";
  readonly name: Name;
  readonly fields: F;
}

export function error<const Name extends string, const F extends FieldMap>(
  name: Name,
  fields: F,
  options: DeclarationOptions = {}
): ErrorSchema<Name, F> {
  return { kind: "error", name, fields, ...normalizeMetadata(options) };
}

export interface EventOptions extends DeclarationOptions {
  readonly public?: boolean;
}

export interface EventSchema<Name extends string, F extends FieldMap>
  extends Schema<ModelInfer<F>>, SchemaMetadata {
  readonly kind: "event";
  readonly name: Name;
  readonly fields: F;
  readonly isPublic: boolean;
}

export function event<const Name extends string, const F extends FieldMap>(
  name: Name,
  fields: F,
  options: EventOptions = {}
): EventSchema<Name, F> {
  return {
    kind: "event",
    name,
    fields,
    isPublic: options.public === true,
    ...normalizeMetadata(options),
  };
}

export type EnumMember = string | ({ readonly name: string } & SchemaMetadata);

type EnumMemberName<M extends EnumMember> = M extends string
  ? M
  : M extends { readonly name: infer Name extends string }
    ? Name
    : never;

export interface EnumSchema<Name extends string, Members extends readonly EnumMember[]>
  extends Schema<EnumMemberName<Members[number]>>, SchemaMetadata {
  readonly kind: "enum";
  readonly name: Name;
  readonly members: Members;
}

export function enumeration<
  const Name extends string,
  const Members extends readonly EnumMember[]
>(
  name: Name,
  members: Members,
  options: DeclarationOptions = {}
): EnumSchema<Name, Members> {
  return { kind: "enum", name, members, ...normalizeMetadata(options) };
}

export interface VariantOptions extends SchemaMetadata {}

export interface VariantSchema<Payload extends Schema<any> | undefined = undefined>
  extends SchemaMetadata {
  readonly kind: "variant";
  readonly payload: Payload;
}

export function variant(): VariantSchema<undefined>;
export function variant<Payload extends Schema<any>>(
  payload: Payload,
  options?: VariantOptions
): VariantSchema<Payload>;
export function variant(
  payload?: Schema<any>,
  options: VariantOptions = {}
): VariantSchema<Schema<any> | undefined> {
  return { kind: "variant", payload, ...normalizeMetadata(options) };
}

type UnionInfer<V extends Record<string, VariantSchema<any>>> = {
  [K in keyof V]: V[K] extends VariantSchema<infer Payload>
    ? Payload extends undefined
      ? { kind: K }
      : { kind: K; value: Infer<Payload> }
    : never;
}[keyof V];

export interface UnionSchema<Name extends string, V extends Record<string, VariantSchema<any>>>
  extends Schema<UnionInfer<V>>, SchemaMetadata {
  readonly kind: "union";
  readonly name: Name;
  readonly variants: V;
}

export function union<
  const Name extends string,
  const V extends Record<string, VariantSchema<any>>
>(name: Name, variants: V, options: DeclarationOptions = {}): UnionSchema<Name, V> {
  return { kind: "union", name, variants, ...normalizeMetadata(options) };
}

export interface OperationOptions<
  P extends FieldMap,
  R extends Schema<any>,
  E extends readonly Schema<any>[]
> extends SchemaMetadata {
  readonly params: P;
  readonly result: R;
  readonly errors?: E;
}

export interface OperationSchema<
  P extends FieldMap,
  R extends Schema<any>,
  E extends readonly Schema<any>[]
> extends SchemaMetadata {
  readonly kind: "operation";
  readonly params: P;
  readonly result: R;
  readonly errors: E;
}

export function operation<
  const P extends FieldMap,
  R extends Schema<any>,
  const E extends readonly Schema<any>[] = []
>(
  options: OperationOptions<P, R, E>
): OperationSchema<P, R, E> {
  return {
    kind: "operation",
    params: options.params,
    result: options.result,
    errors: options.errors ?? ([] as unknown as E),
    ...normalizeMetadata(options),
  };
}

export interface ServiceSchema<
  Name extends string,
  Operations extends Record<string, OperationSchema<FieldMap, Schema<any>, readonly Schema<any>[]>>
> extends Schema<unknown>, SchemaMetadata {
  readonly kind: "service";
  readonly name: Name;
  readonly operations: Operations;
}

export function service<
  const Name extends string,
  const Operations extends Record<
    string,
    OperationSchema<FieldMap, Schema<any>, readonly Schema<any>[]>
  >
>(name: Name, operations: Operations, options: DeclarationOptions = {}): ServiceSchema<Name, Operations> {
  return { kind: "service", name, operations, ...normalizeMetadata(options) };
}

export interface EndpointRequestOptions {
  /** Key is the path parameter name; use the same names as `{name}` in path. */
  readonly path?: Record<string, Schema<any>>;
  /** Use `optional(schema)` to mark an optional query parameter. */
  readonly query?: Record<string, Schema<any>>;
  /** Use `optional(schema)` to mark an optional request header. */
  readonly headers?: Record<string, Schema<any>>;
  readonly body?: Schema<any>;
  readonly contentType?: string;
}

export interface EndpointResponseOptions extends SchemaMetadata {
  readonly statusCode: number;
  readonly contentType?: string;
  readonly headers?: Record<string, Schema<any>>;
  readonly body?: Schema<any>;
}

export interface EndpointOptions extends SchemaMetadata {
  readonly name: string;
  readonly method: HttpMethod;
  readonly path: string;
  readonly summary?: string;
  readonly operationId?: string;
  readonly tags?: readonly string[];
  readonly security?: readonly SecurityRequirementIR[];
  readonly request?: EndpointRequestOptions;
  readonly responses: Record<string, EndpointResponseOptions>;
}

export interface EndpointBuilder extends EndpointOptions {
  readonly kind: "endpoint";
}

export type PathParameterNames<Path extends string> =
  Path extends `${string}{${infer Name}}${infer Rest}`
    ? Name | PathParameterNames<Rest>
    : never;

export type PathParameterSchemas<Path extends string> = {
  readonly [Name in PathParameterNames<Path>]: Schema<any>;
};

export type EndpointRequestFor<Path extends string> =
  [PathParameterNames<Path>] extends [never]
    ? Omit<EndpointRequestOptions, "path">
    : Omit<EndpointRequestOptions, "path"> & {
        readonly path: PathParameterSchemas<Path>;
      };

export type EndpointDefinition<Path extends string> = Omit<
  EndpointOptions,
  "path" | "request"
> &
  ([PathParameterNames<Path>] extends [never]
    ? { readonly request?: EndpointRequestFor<Path> }
    : { readonly request: EndpointRequestFor<Path> });

export function endpoint<const Path extends string>(
  path: Path,
  options: EndpointDefinition<Path>
): EndpointBuilder {
  return { kind: "endpoint", ...options, path };
}

export interface ApiOptions extends SchemaMetadata {
  readonly name: string;
  readonly securitySchemes?: readonly SecuritySchemeIR[];
  readonly security?: readonly SecurityRequirementIR[];
  /** Direct endpoint builder references; endpoints may live in different modules. */
  readonly endpoints: readonly EndpointBuilder[];
}

export interface ApiBuilder extends ApiOptions {
  readonly kind: "api";
}

export interface ApiKeySecurityOptions {
  readonly name: string;
  readonly in: "header" | "query" | "cookie";
  readonly parameterName: string;
  readonly description?: string;
}

export function apiKeySecurity(options: ApiKeySecurityOptions): ApiKeySecuritySchemeIR {
  if (!options.name || !options.parameterName) {
    throw new TypeError("apiKeySecurity: 'name' and 'parameterName' must be non-empty");
  }
  return { kind: "apiKey", ...options };
}

export interface OpenIdConnectSecurityOptions {
  readonly name: string;
  readonly openIdConnectUrl: string;
  readonly description?: string;
}

export function openIdConnectSecurity(
  options: OpenIdConnectSecurityOptions
): OpenIdConnectSecuritySchemeIR {
  if (!options.name || !options.openIdConnectUrl) {
    throw new TypeError(
      "openIdConnectSecurity: 'name' and 'openIdConnectUrl' must be non-empty"
    );
  }
  return { kind: "openIdConnect", ...options };
}

export function securityRequirement(
  schemes: Readonly<Record<string, readonly string[]>>
): SecurityRequirementIR {
  return { schemes: { ...schemes } };
}

function validateSecurityRequirements(
  requirements: readonly SecurityRequirementIR[],
  schemeNames: ReadonlySet<string>,
  owner: string
): void {
  for (const requirement of requirements) {
    for (const [name, scopes] of Object.entries(requirement.schemes)) {
      if (!schemeNames.has(name)) {
        throw new TypeError(
          `${owner}: security requirement references undeclared scheme '${name}'`
        );
      }
      if (!Array.isArray(scopes) || scopes.some(scope => typeof scope !== "string")) {
        throw new TypeError(`${owner}: security requirement '${name}' scopes must be strings`);
      }
    }
  }
}

export function api(options: ApiOptions): ApiBuilder {
  const schemes = options.securitySchemes ?? [];
  const schemeNames = new Set<string>();
  for (const scheme of schemes) {
    if (!scheme.name) {
      throw new TypeError("api: security scheme names must be non-empty");
    }
    if (schemeNames.has(scheme.name)) {
      throw new TypeError(`api '${options.name}': duplicate security scheme '${scheme.name}'`);
    }
    schemeNames.add(scheme.name);
  }
  validateSecurityRequirements(options.security ?? [], schemeNames, `api '${options.name}'`);
  for (const endpointBuilder of options.endpoints) {
    validateSecurityRequirements(
      endpointBuilder.security ?? [],
      schemeNames,
      `api '${options.name}' endpoint '${endpointBuilder.name}'`
    );
  }
  return { kind: "api", ...options };
}

export type DeclarationBuilder =
  | TypeAliasSchema<any, any>
  | ModelSchema<any, any>
  | ErrorSchema<any, any>
  | EventSchema<any, any>
  | EnumSchema<any, any>
  | UnionSchema<any, any>
  | ServiceSchema<any, any>;

export interface ModuleDefinition {
  readonly boundary: string;
  readonly name: string;
  readonly description?: string;
  readonly declarations: readonly DeclarationBuilder[];
  readonly endpoints?: readonly EndpointBuilder[];
  readonly apis?: readonly ApiBuilder[];
}

export interface ModuleBuilder extends ModuleDefinition {
  readonly kind: "module";
}

export function defineModule(definition: ModuleDefinition): ModuleBuilder {
  if (!definition.boundary.trim() || !definition.name.trim()) {
    throw new TypeError("defineModule: boundary and name must be non-empty");
  }
  const modulePath = `${definition.boundary}/${definition.name}`;
  const names = new Set<string>();
  for (const declaration of definition.declarations) {
    if (names.has(declaration.name)) {
      throw new TypeError(
        `defineModule '${modulePath}': duplicate declaration '${declaration.name}'`
      );
    }
    names.add(declaration.name);
  }
  for (const endpointBuilder of definition.endpoints ?? []) {
    if (names.has(endpointBuilder.name)) {
      throw new TypeError(
        `defineModule '${modulePath}': duplicate declaration '${endpointBuilder.name}'`
      );
    }
    names.add(endpointBuilder.name);
  }
  for (const apiBuilder of definition.apis ?? []) {
    if (names.has(apiBuilder.name)) {
      throw new TypeError(
        `defineModule '${modulePath}': duplicate declaration '${apiBuilder.name}'`
      );
    }
    names.add(apiBuilder.name);
  }
  return { kind: "module", ...definition };
}

function metadataFromSchema(schema: Schema<any>): MetadataIR {
  return (schema as { readonly metadata?: MetadataIR }).metadata ?? {};
}

function toTypeExpression(
  schema: Schema<any>,
  context: TypeReferenceContext,
  ids: Map<DeclarationBuilder, string>
): TypeExpressionIR {
  const build = (item: Schema<any>, itemContext: TypeReferenceContext) =>
    toTypeExpression(item, itemContext, ids);
  switch (schema.kind) {
    case "optional":
      return {
        name: "optional",
        args: [build((schema as OptionalSchema<any>).item, "typeArgument")],
        context,
      };
    case "list":
      return {
        name: "list",
        args: [build((schema as ListSchema<any>).item, "typeArgument")],
        context,
      };
    case "map": {
      const mapSchema = schema as MapSchema<any, any>;
      return {
        name: "map",
        args: [build(mapSchema.key, "typeArgument"), build(mapSchema.value, "typeArgument")],
        context,
      };
    }
    case "lazy":
      return build((schema as LazySchema<any>).get(), context);
    case "scalar":
      return { name: (schema as ScalarSchema).scalar, args: [], context };
    default: {
      const id =
        ids.get(schema as DeclarationBuilder) ??
        ids.get(originalSchema(schema) as DeclarationBuilder);
      if (!id) {
        throw new Error(`TypeScript schema '${schema.name}' is not declared in this program`);
      }
      return { name: schema.name, targetId: id, args: [], context };
    }
  }
}

function buildFields(
  fields: FieldMap,
  ids: Map<DeclarationBuilder, string>
): FieldIR[] {
  return Object.entries(fields).map(([name, schema]) => ({
    name,
    type: toTypeExpression(schema, "field", ids),
    ...metadataFromSchema(schema),
  }));
}

function buildDeclaration(
  declaration: DeclarationBuilder,
  modulePath: string,
  ids: Map<DeclarationBuilder, string>
): DeclarationIR {
  const base = {
    id: ids.get(declaration)!,
    name: declaration.name,
    ...normalizeMetadata(declaration),
  };
  switch (declaration.kind) {
    case "model":
      return { ...base, kind: "model", fields: buildFields(declaration.fields, ids) };
    case "error":
      return { ...base, kind: "error", fields: buildFields(declaration.fields, ids) };
    case "event":
      return {
        ...base,
        kind: "event",
        isPublic: declaration.isPublic,
        fields: buildFields(declaration.fields, ids),
      };
    case "typeAlias":
      return {
        ...base,
        kind: "typeAlias",
        target: toTypeExpression(declaration.target, "aliasTarget", ids),
      };
    case "enum": {
      const members: EnumMemberIR[] = (declaration.members as readonly EnumMember[]).map(member =>
        typeof member === "string"
          ? { name: member }
          : { name: member.name, ...normalizeMetadata(member) }
      );
      return { ...base, kind: "enum", members };
    }
    case "union": {
      const variants: UnionVariantIR[] = Object.entries(
        declaration.variants as Record<string, VariantSchema<any>>
      ).map(
        ([name, variantSchema]) => ({
          name,
          ...normalizeMetadata(variantSchema),
          payload: variantSchema.payload
            ? toTypeExpression(variantSchema.payload, "unionPayload", ids)
            : undefined,
        })
      );
      return { ...base, kind: "union", variants };
    }
    case "service": {
      const operations: OperationIR[] = Object.entries(
        declaration.operations as Record<
          string,
          OperationSchema<FieldMap, Schema<any>, readonly Schema<any>[]>
        >
      ).map(
        ([name, operationSchema]) => ({
          name,
          ...normalizeMetadata(operationSchema),
          params: Object.entries(operationSchema.params).map(([paramName, schema]) => ({
            name: paramName,
            type: toTypeExpression(schema, "parameter", ids),
            ...metadataFromSchema(schema),
          })),
          result: toTypeExpression(operationSchema.result, "operationResult", ids),
          errors: operationSchema.errors.map(errorSchema =>
            toTypeExpression(errorSchema, "errorReference", ids)
          ),
        })
      );
      return { ...base, kind: "service", operations };
    }
  }
}

function splitOptionalSchema(schema: Schema<any>): {
  type: Schema<any>;
  required: boolean;
} {
  if (schema.kind === "optional") {
    return { type: (schema as OptionalSchema<any>).item, required: false };
  }
  return { type: schema, required: true };
}

function buildHeaderFields(
  headers: Record<string, Schema<any>> | undefined,
  ids: Map<DeclarationBuilder, string>
): HeaderFieldIR[] {
  return Object.entries(headers ?? {}).map(([name, schema]) => {
    const parameter = splitOptionalSchema(schema);
    return {
      name,
      type: toTypeExpression(parameter.type, "apiHeader", ids),
      required: parameter.required,
      ...metadataFromSchema(schema),
    };
  });
}

function buildEndpoint(
  endpointBuilder: EndpointBuilder,
  ids: Map<DeclarationBuilder, string>,
  endpointIds: Map<EndpointBuilder, string>
): EndpointIR {
  const id = endpointIds.get(endpointBuilder);
  if (!id) {
    throw new Error(`Endpoint '${endpointBuilder.name}' is not declared in this program`);
  }
  const request = endpointBuilder.request ?? {};
  const requestIR: EndpointRequestIR = {
    path: Object.entries(request.path ?? {}).map(([name, schema]): PathParameterIR => ({
      name,
      type: toTypeExpression(schema, "apiPath", ids),
      ...metadataFromSchema(schema),
    })),
    query: Object.entries(request.query ?? {}).map(([name, schema]): QueryParameterIR => {
      const parameter = splitOptionalSchema(schema);
      return {
        name,
        type: toTypeExpression(parameter.type, "apiQuery", ids),
        required: parameter.required,
        ...metadataFromSchema(schema),
      };
    }),
    headers: buildHeaderFields(request.headers, ids),
    ...(request.contentType !== undefined ? { contentType: request.contentType } : {}),
    ...(request.body !== undefined
      ? { body: toTypeExpression(request.body, "apiRequestBody", ids) }
      : {}),
  };
  const responses: EndpointResponseIR[] = Object.entries(endpointBuilder.responses).map(
    ([name, response]) => ({
      name,
      statusCode: response.statusCode,
      ...normalizeMetadata(response),
      ...(response.contentType !== undefined ? { contentType: response.contentType } : {}),
      headers: buildHeaderFields(response.headers, ids),
      ...(response.body !== undefined
        ? { body: toTypeExpression(response.body, "apiResponseBody", ids) }
        : {}),
    })
  );
  return {
    id,
    name: endpointBuilder.name,
    ...normalizeMetadata(endpointBuilder),
    method: endpointBuilder.method,
    path: endpointBuilder.path,
    ...(endpointBuilder.summary !== undefined ? { summary: endpointBuilder.summary } : {}),
    ...(endpointBuilder.operationId !== undefined
      ? { operationId: endpointBuilder.operationId }
      : {}),
    ...(endpointBuilder.tags !== undefined ? { tags: [...endpointBuilder.tags] } : {}),
    ...(endpointBuilder.security !== undefined
      ? { security: [...endpointBuilder.security] }
      : {}),
    request: requestIR,
    responses,
  };
}

function buildApi(
  apiBuilder: ApiBuilder,
  modulePath: string,
  endpointIds: Map<EndpointBuilder, string>
): ApiIR {
  const endpointRefs = apiBuilder.endpoints.map(endpointBuilder => {
    const targetId = endpointIds.get(endpointBuilder);
    if (!targetId) {
      throw new Error(
        `Api '${apiBuilder.name}' references endpoint '${endpointBuilder.name}' which is not declared in this program`
      );
    }
    return { name: endpointBuilder.name, targetId };
  });
  return {
    id: symbolId(modulePath, apiBuilder.name),
    name: apiBuilder.name,
    ...normalizeMetadata(apiBuilder),
    ...(apiBuilder.securitySchemes !== undefined
      ? { securitySchemes: [...apiBuilder.securitySchemes] }
      : {}),
    ...(apiBuilder.security !== undefined ? { security: [...apiBuilder.security] } : {}),
    endpointRefs,
  };
}

/**
 * Convert code-first builder objects into Domain IR. Direct references use
 * targetId instead of import names.
 */
export function defineProgram(modules: readonly ModuleBuilder[]): DomainProgramIR {
  const modulePaths = modules.map(module => `${module.boundary}/${module.name}.domain`);
  const seenPaths = new Set<string>();
  for (const path of modulePaths) {
    if (seenPaths.has(path)) {
      throw new TypeError(
        `defineProgram: duplicate module '${path.replace(/\.domain$/, "")}'`
      );
    }
    seenPaths.add(path);
  }
  const ids = new Map<DeclarationBuilder, string>();
  const endpointIds = new Map<EndpointBuilder, string>();
  modules.forEach((module, index) => {
    const path = modulePaths[index];
    for (const declaration of module.declarations) {
      ids.set(declaration, symbolId(path, declaration.name));
    }
    for (const endpointBuilder of module.endpoints ?? []) {
      endpointIds.set(endpointBuilder, symbolId(path, endpointBuilder.name));
    }
  });

  return {
    modules: modules.map((module, index): DomainModuleIR => ({
      path: modulePaths[index],
      boundary: module.boundary,
      declaredName: module.name,
      description: module.description,
      imports: [],
      declarations: module.declarations.map(declaration =>
        buildDeclaration(declaration, modulePaths[index], ids)
      ),
      endpoints: (module.endpoints ?? []).map(endpointBuilder =>
        buildEndpoint(endpointBuilder, ids, endpointIds)
      ),
      apis: (module.apis ?? []).map(apiBuilder =>
        buildApi(apiBuilder, modulePaths[index], endpointIds)
      ),
    })),
  };
}
