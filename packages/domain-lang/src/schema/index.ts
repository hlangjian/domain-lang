import {
  symbolId,
  type AccessTokenExpectationIR,
  type ApiIR,
  type ApiKeySecuritySchemeIR,
  type CookieParameterIR,
  type DeclarationIR,
  type DomainBoundaryIR,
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
  type SecurityFilterIR,
  type SecuritySchemeIR,
  type StatusCode,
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
export type StringConstraints = Pick<
  SchemaConstraintsIR,
  "minLength" | "maxLength" | "pattern"
>;
export type NumericConstraints = Pick<
  SchemaConstraintsIR,
  "minimum" | "maximum" | "exclusiveMinimum" | "exclusiveMaximum" | "multipleOf"
>;
export type ArrayConstraints = Pick<
  SchemaConstraintsIR,
  "minItems" | "maxItems" | "uniqueItems"
>;
export type ObjectConstraints = Pick<
  SchemaConstraintsIR,
  "minProperties" | "maxProperties"
>;

/**
 * Generator-neutral metadata accepted by schema constructors. The optional
 * second type argument narrows the allowed constraints for each schema kind.
 */
export interface SchemaMetadata<Output = unknown, Constraints = SchemaConstraints> {
  readonly description?: string;
  readonly deprecated?: boolean;
  readonly examples?: readonly Output[];
  readonly default?: Output;
  readonly constraints?: Constraints;
  readonly annotations?: Readonly<Record<string, unknown>>;
}

export type DeclarationOptions = SchemaMetadata<unknown>;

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
      throw new TypeError(`schema metadata: constraint '${key}' must be a finite number`);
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
      throw new TypeError(`schema metadata: constraint '${key}' must be a non-negative integer`);
    }
  }
  if (constraints.multipleOf !== undefined && constraints.multipleOf <= 0) {
    throw new TypeError("schema metadata: constraint 'multipleOf' must be greater than zero");
  }
  if (constraints.pattern !== undefined) {
    if (typeof constraints.pattern !== "string") {
      throw new TypeError("schema metadata: constraint 'pattern' must be a string");
    }
    try {
      new RegExp(constraints.pattern);
    } catch {
      throw new TypeError(`schema metadata: constraint 'pattern' is not a valid regular expression`);
    }
  }
  if (constraints.uniqueItems !== undefined && typeof constraints.uniqueItems !== "boolean") {
    throw new TypeError("schema metadata: constraint 'uniqueItems' must be a boolean");
  }
  const allowed = new Set<string>([
    ...numeric,
    "pattern",
    "uniqueItems",
  ]);
  for (const key of Object.keys(constraints)) {
    if (!allowed.has(key)) {
      throw new TypeError(`schema metadata: unsupported constraint '${key}'`);
    }
  }
}

function normalizeMetadata<Output, Constraints = SchemaConstraints>(
  metadata: SchemaMetadata<Output, Constraints>
): SchemaMetadata<Output, Constraints> {
  if (metadata.description !== undefined && typeof metadata.description !== "string") {
    throw new TypeError("schema metadata: 'description' must be a string");
  }
  if (metadata.deprecated !== undefined && typeof metadata.deprecated !== "boolean") {
    throw new TypeError("schema metadata: 'deprecated' must be a boolean");
  }
  if (metadata.examples !== undefined && !Array.isArray(metadata.examples)) {
    throw new TypeError("schema metadata: 'examples' must be an array");
  }
  if (metadata.constraints !== undefined) {
    validateConstraints(metadata.constraints as SchemaConstraints);
  }
  if (
    metadata.annotations !== undefined &&
    (metadata.annotations === null ||
      typeof metadata.annotations !== "object" ||
      Array.isArray(metadata.annotations))
  ) {
    throw new TypeError("schema metadata: 'annotations' must be an object");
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
  } as SchemaMetadata<Output, Constraints>;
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
  | "object"
  | "void";

export interface BuiltinScalarOutput {
  bool: boolean;
  string: string;
  bytes: Uint8Array;
  int: number;
  long: string;
  decimal: string;
  uuid: string;
  date: string;
  time: string;
  datetime: string;
  instant: string;
  duration: string;
  object: Record<string, unknown>;
  void: void;
}

export type ScalarConstraints<Name extends BuiltinScalarName> =
  Name extends "object"
    ? ObjectConstraints
    : Name extends "string" | "bytes" | "uuid" | "date" | "time" | "datetime" | "instant" | "duration"
      ? StringConstraints
      : Name extends "int" | "long" | "decimal"
        ? NumericConstraints
        : Record<string, never>;

export type ScalarMetadata<Name extends BuiltinScalarName> = SchemaMetadata<
  BuiltinScalarOutput[Name],
  ScalarConstraints<Name>
>;

export interface ScalarSchema<Name extends BuiltinScalarName = BuiltinScalarName>
  extends Schema<BuiltinScalarOutput[Name]>, SchemaMetadata<BuiltinScalarOutput[Name], ScalarConstraints<Name>> {
  readonly kind: "scalar";
  readonly name: Name;
  readonly scalar: Name;
  readonly metadata: ScalarMetadata<Name>;
}

export function scalar<const Name extends BuiltinScalarName>(
  name: Name,
  options: ScalarMetadata<Name> = {}
): ScalarSchema<Name> {
  return { kind: "scalar", name, scalar: name, metadata: normalizeMetadata(options) };
}

/**
 * An arbitrary JSON object: string keys with unconstrained JSON values.
 * The shape is intentionally open; use model() when fields are known.
 */
export function object(
  options: ScalarMetadata<"object"> = {}
): ScalarSchema<"object"> {
  return scalar("object", options);
}

export interface TypeAliasSchema<Name extends string, Target extends Schema<any>>
  extends Schema<Infer<Target>>, SchemaMetadata {
  readonly kind: "typeAlias";
  readonly name: Name;
  readonly target: Target;
}

export function alias<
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
  extends Schema<Infer<T> | undefined>, SchemaMetadata<Infer<T>> {
  readonly kind: "optional";
  readonly name: string;
  readonly item: T;
  readonly metadata: SchemaMetadata<Infer<T>>;
}

export function optional<T extends Schema<any>>(
  item: T,
  options: SchemaMetadata<Infer<T>> = {}
): OptionalSchema<T> {
  return { kind: "optional", name: "optional", item, metadata: normalizeMetadata(options) };
}

export interface NullableSchema<T extends Schema<any>>
  extends Schema<Infer<T> | null>, SchemaMetadata<Infer<T> | null> {
  readonly kind: "nullable";
  readonly name: string;
  readonly item: T;
  readonly metadata: SchemaMetadata<Infer<T> | null>;
}

export function nullable<T extends Schema<any>>(
  item: T,
  options: SchemaMetadata<Infer<T> | null> = {}
): NullableSchema<T> {
  return { kind: "nullable", name: "nullable", item, metadata: normalizeMetadata(options) };
}

export interface ListSchema<T extends Schema<any>>
  extends Schema<Array<Infer<T>>>, SchemaMetadata<Array<Infer<T>>, ArrayConstraints> {
  readonly kind: "list";
  readonly name: string;
  readonly item: T;
  readonly metadata: SchemaMetadata<Array<Infer<T>>, ArrayConstraints>;
}

export function list<T extends Schema<any>>(
  item: T,
  options: SchemaMetadata<Array<Infer<T>>, ArrayConstraints> = {}
): ListSchema<T> {
  return { kind: "list", name: "list", item, metadata: normalizeMetadata(options) };
}

export interface MapSchema<K extends Schema<any>, V extends Schema<any>>
  extends Schema<Map<Infer<K>, Infer<V>>>, SchemaMetadata<Map<Infer<K>, Infer<V>>, ObjectConstraints> {
  readonly kind: "map";
  readonly name: string;
  readonly key: K;
  readonly value: V;
  readonly metadata: SchemaMetadata<Map<Infer<K>, Infer<V>>, ObjectConstraints>;
}

export function map<K extends Schema<any>, V extends Schema<any>>(
  key: K,
  value: V,
  options: SchemaMetadata<Map<Infer<K>, Infer<V>>, ObjectConstraints> = {}
): MapSchema<K, V> {
  return { kind: "map", name: "map", key, value, metadata: normalizeMetadata(options) };
}

export interface LazySchema<T extends Schema<any>>
  extends Schema<Infer<T>>, SchemaMetadata<Infer<T>> {
  readonly kind: "lazy";
  readonly name: string;
  readonly get: () => T;
  readonly metadata: SchemaMetadata<Infer<T>>;
}

export function lazy<T extends Schema<any>>(
  get: () => T,
  options: SchemaMetadata<Infer<T>> = {}
): LazySchema<T> {
  return { kind: "lazy", name: "lazy", get, metadata: normalizeMetadata(options) };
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

export type EventOptions = DeclarationOptions;

export interface EventSchema<Name extends string, F extends FieldMap>
  extends Schema<ModelInfer<F>>, SchemaMetadata {
  readonly kind: "event";
  readonly name: Name;
  readonly fields: F;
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
  /** Use `optional(schema)` to mark an optional request cookie. */
  readonly cookies?: Record<string, Schema<any>>;
  readonly body?: Schema<any>;
  readonly contentType?: string;
}

export interface EndpointResponseOptions extends SchemaMetadata {
  readonly statusCode: StatusCode;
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
  readonly securityFilters?: readonly SecurityFilterBuilder<any>[];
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

export interface OpenIdConnectSecurityOptions<
  Scopes extends readonly string[] = readonly string[]
> {
  readonly name: string;
  readonly openIdConnectUrl?: string;
  /** Locally declared scope names; used only for filter type checking/docs. */
  readonly scopes?: Scopes;
  readonly description?: string;
}

export function openIdConnectSecurity<
  const Scopes extends readonly string[] = readonly string[]
>(
  options: OpenIdConnectSecurityOptions<Scopes>
): OpenIdConnectSecuritySchemeIR<Scopes> {
  if (!options.name) {
    throw new TypeError("openIdConnectSecurity: 'name' must be non-empty");
  }
  if (options.openIdConnectUrl !== undefined && !options.openIdConnectUrl.trim()) {
    throw new TypeError("openIdConnectSecurity: 'openIdConnectUrl' cannot be blank");
  }
  return { kind: "openIdConnect", ...options } as OpenIdConnectSecuritySchemeIR<Scopes>;
}

export type AccessTokenExpectation = AccessTokenExpectationIR;

export interface SecurityFilterBuilder<Scheme extends SecuritySchemeIR = SecuritySchemeIR> {
  readonly kind: "securityFilter";
  readonly scheme: Scheme;
  readonly endpoints: readonly EndpointBuilder[];
  readonly scopes: readonly string[];
  readonly accessToken?: AccessTokenExpectation;
}

export interface ApiKeySecurityFilterOptions {
  readonly endpoints: readonly EndpointBuilder[];
  readonly scopes?: never;
  readonly accessToken?: never;
}

export interface OpenIdConnectSecurityFilterOptions<Scopes extends readonly string[]> {
  readonly endpoints: readonly EndpointBuilder[];
  readonly scopes?: readonly Scopes[number][];
  readonly accessToken?: AccessTokenExpectation;
}

export function securityFilter(
  scheme: ApiKeySecuritySchemeIR,
  options: ApiKeySecurityFilterOptions
): SecurityFilterBuilder<ApiKeySecuritySchemeIR>;
export function securityFilter<const Scopes extends readonly string[]>(
  scheme: OpenIdConnectSecuritySchemeIR<Scopes>,
  options: OpenIdConnectSecurityFilterOptions<Scopes>
): SecurityFilterBuilder<OpenIdConnectSecuritySchemeIR<Scopes>>;
export function securityFilter(
  scheme: SecuritySchemeIR,
  options: {
    readonly endpoints: readonly EndpointBuilder[];
    readonly scopes?: readonly string[];
    readonly accessToken?: AccessTokenExpectation;
  }
): SecurityFilterBuilder {
  if (scheme.kind === "apiKey") {
    if ((options.scopes?.length ?? 0) > 0) {
      throw new TypeError("securityFilter: API key filters cannot declare scopes");
    }
    if (options.accessToken !== undefined) {
      throw new TypeError("securityFilter: API key filters cannot declare accessToken");
    }
  }
  if (options.scopes !== undefined && scheme.kind === "openIdConnect" && scheme.scopes) {
    const allowed = new Set(scheme.scopes);
    for (const scope of options.scopes) {
      if (!allowed.has(scope)) {
        throw new TypeError(
          `securityFilter: scope '${scope}' is not declared by security scheme '${scheme.name}'`
        );
      }
    }
  }
  return {
    kind: "securityFilter",
    scheme,
    endpoints: [...options.endpoints],
    scopes: [...(options.scopes ?? [])],
    ...(options.accessToken !== undefined ? { accessToken: options.accessToken } : {}),
  };
}

export function api(options: ApiOptions): ApiBuilder {
  const endpoints = new Set(options.endpoints);
  for (const filter of options.securityFilters ?? []) {
    for (const endpointBuilder of filter.endpoints) {
      if (!endpoints.has(endpointBuilder)) {
        throw new TypeError(
          `api '${options.name}': security filter references endpoint '${endpointBuilder.name}' which is not in api.endpoints`
        );
      }
    }
  }
  return { kind: "api", ...options };
}

export interface BoundaryOptions {
  readonly name: string;
  readonly modules: readonly ModuleBuilder[];
  readonly exportedEvents?: readonly EventSchema<any, any>[];
  readonly exportedApis?: readonly ApiBuilder[];
}

export interface BoundaryBuilder extends BoundaryOptions {
  readonly kind: "boundary";
}

function assertUniqueBoundaryExports(
  boundary: Pick<BoundaryOptions, "name" | "exportedEvents" | "exportedApis">
): void {
  const exportedEvents = new Set<EventSchema<any, any>>();
  for (const eventBuilder of boundary.exportedEvents ?? []) {
    if (exportedEvents.has(eventBuilder)) {
      throw new TypeError(
        `defineBoundary '${boundary.name}': exported event '${eventBuilder.name}' is listed more than once`
      );
    }
    exportedEvents.add(eventBuilder);
  }
  const exportedApis = new Set<ApiBuilder>();
  for (const apiBuilder of boundary.exportedApis ?? []) {
    if (exportedApis.has(apiBuilder)) {
      throw new TypeError(
        `defineBoundary '${boundary.name}': exported api '${apiBuilder.name}' is listed more than once`
      );
    }
    exportedApis.add(apiBuilder);
  }
}

export function defineBoundary(options: BoundaryOptions): BoundaryBuilder {
  if (!options.name.trim()) {
    throw new TypeError("defineBoundary: name must be non-empty");
  }
  assertUniqueBoundaryExports(options);
  return { kind: "boundary", ...options };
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
  readonly name: string;
  readonly description?: string;
  /** Root declarations. Declarations referenced from fields/variants/etc. are auto-discovered. */
  readonly declarations?: readonly DeclarationBuilder[];
  readonly endpoints?: readonly EndpointBuilder[];
  readonly apis?: readonly ApiBuilder[];
}

export interface ModuleBuilder extends ModuleDefinition {
  readonly kind: "module";
}

export function defineModule(definition: ModuleDefinition): ModuleBuilder {
  if (!definition.name.trim()) {
    throw new TypeError("defineModule: name must be non-empty");
  }
  const modulePath = definition.name;
  const declarations = definition.declarations ?? [];
  const names = new Set<string>();
  for (const declaration of declarations) {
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
  return { kind: "module", ...definition, declarations };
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
  const metadata = metadataFromSchema(schema);
  const metadataField = Object.keys(metadata).length > 0 ? { metadata } : {};
  switch (schema.kind) {
    case "optional":
      return {
        name: "optional",
        args: [build((schema as OptionalSchema<any>).item, "typeArgument")],
        context,
        ...metadataField,
      };
    case "nullable":
      return {
        name: "nullable",
        args: [build((schema as NullableSchema<any>).item, "typeArgument")],
        context,
        ...metadataField,
      };
    case "list":
      return {
        name: "list",
        args: [build((schema as ListSchema<any>).item, "typeArgument")],
        context,
        ...metadataField,
      };
    case "map": {
      const mapSchema = schema as MapSchema<any, any>;
      return {
        name: "map",
        args: [build(mapSchema.key, "typeArgument"), build(mapSchema.value, "typeArgument")],
        context,
        ...metadataField,
      };
    }
    case "lazy":
      return { ...build((schema as LazySchema<any>).get(), context), ...metadataField };
    case "scalar":
      return { name: (schema as ScalarSchema).scalar, args: [], context, ...metadataField };
    default: {
      const id = ids.get(schema as DeclarationBuilder);
      if (!id) {
        throw new Error(`TypeScript schema '${schema.name}' is not declared in this program`);
      }
      return { name: schema.name, targetId: id, args: [], context, ...metadataField };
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
    cookies: Object.entries(request.cookies ?? {}).map(([name, schema]): CookieParameterIR => {
      const parameter = splitOptionalSchema(schema);
      return {
        name,
        type: toTypeExpression(parameter.type, "apiCookie", ids),
        required: parameter.required,
        ...metadataFromSchema(schema),
      };
    }),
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
  const securitySchemesByName = new Map<string, SecuritySchemeIR>();
  const securityFilters: SecurityFilterIR[] = [];
  for (const filter of apiBuilder.securityFilters ?? []) {
    const scheme = filter.scheme;
    const existing = securitySchemesByName.get(scheme.name);
    if (existing !== undefined && JSON.stringify(existing) !== JSON.stringify(scheme)) {
      throw new TypeError(
        `api '${apiBuilder.name}': security scheme '${scheme.name}' has conflicting definitions`
      );
    }
    securitySchemesByName.set(scheme.name, scheme);
    securityFilters.push({
      schemeName: scheme.name,
      endpointIds: filter.endpoints.map(endpointBuilder => {
        const targetId = endpointIds.get(endpointBuilder);
        if (!targetId) {
          throw new Error(
            `Api '${apiBuilder.name}' security filter references endpoint '${endpointBuilder.name}' which is not declared in this program`
          );
        }
        return targetId;
      }),
      scopes: [...filter.scopes],
      ...(filter.accessToken !== undefined ? { accessToken: filter.accessToken } : {}),
    });
  }
  return {
    id: symbolId(modulePath, apiBuilder.name),
    name: apiBuilder.name,
    ...normalizeMetadata(apiBuilder),
    ...(securitySchemesByName.size > 0
      ? { securitySchemes: [...securitySchemesByName.values()] }
      : {}),
    ...(securityFilters.length > 0 ? { securityFilters } : {}),
    endpointRefs,
  };
}

/**
 * Convert code-first builder objects into Domain IR. Direct references use
 * targetId instead of import names.
 */
const DECLARATION_KINDS = new Set([
  "model",
  "error",
  "event",
  "enum",
  "union",
  "typeAlias",
  "service",
]);

function isDeclarationBuilder(schema: Schema<any>): schema is DeclarationBuilder {
  return DECLARATION_KINDS.has(schema.kind);
}

function schemaChildren(schema: Schema<any>): Schema<any>[] {
  switch (schema.kind) {
    case "optional":
      return [(schema as OptionalSchema<any>).item];
    case "nullable":
      return [(schema as NullableSchema<any>).item];
    case "list":
      return [(schema as ListSchema<any>).item];
    case "map": {
      const mapSchema = schema as MapSchema<any, any>;
      return [mapSchema.key, mapSchema.value];
    }
    case "lazy":
      return [(schema as LazySchema<any>).get()];
    case "model":
    case "error":
    case "event":
      return Object.values((schema as ModelSchema<any, any>).fields);
    case "typeAlias":
      return [(schema as TypeAliasSchema<any, any>).target];
    case "union": {
      const unionSchema = schema as UnionSchema<any, Record<string, VariantSchema<any>>>;
      return Object.values(unionSchema.variants).flatMap(variant =>
        variant.payload ? [variant.payload] : []
      );
    }
    case "service": {
      const operations = (schema as ServiceSchema<any, any>).operations as Record<
        string,
        OperationSchema<FieldMap, Schema<any>, readonly Schema<any>[]>
      >;
      return Object.values(operations).flatMap(operation => [
        ...Object.values(operation.params),
        operation.result,
        ...operation.errors,
      ]);
    }
    default:
      return [];
  }
}

function endpointSchemas(endpoint: EndpointBuilder): Schema<any>[] {
  const result: Schema<any>[] = [];
  const request = endpoint.request;
  if (request) {
    for (const group of [request.path, request.query, request.headers, request.cookies]) {
      if (group) result.push(...Object.values(group));
    }
    if (request.body) result.push(request.body);
  }
  for (const response of Object.values(endpoint.responses)) {
    if (response.headers) result.push(...Object.values(response.headers));
    if (response.body) result.push(response.body);
  }
  return result;
}

export function defineProgram(boundaries: readonly BoundaryBuilder[]): DomainProgramIR {
  const boundaryNames = new Set<string>();
  const moduleEntries: { module: ModuleBuilder; boundary: BoundaryBuilder }[] = [];
  const seenPaths = new Set<string>();
  for (const boundary of boundaries) {
    if (!boundary.name.trim()) {
      throw new TypeError("defineProgram: boundary name must be non-empty");
    }
    if (boundaryNames.has(boundary.name)) {
      throw new TypeError(`defineProgram: duplicate boundary '${boundary.name}'`);
    }
    boundaryNames.add(boundary.name);
    for (const module of boundary.modules) {
      const path = `${boundary.name}/${module.name}.domain`;
      if (seenPaths.has(path)) {
        throw new TypeError(`defineProgram: duplicate module '${path.replace(/\.domain$/, "")}'`);
      }
      seenPaths.add(path);
      moduleEntries.push({ module, boundary });
    }
  }
  const modulePaths = moduleEntries.map(
    ({ module, boundary }) => `${boundary.name}/${module.name}.domain`
  );
  const moduleDeclarations: DeclarationBuilder[][] = moduleEntries.map(({ module }) => [
    ...(module.declarations ?? []),
  ]);
  const endpointOwners = new Map<EndpointBuilder, number>();
  moduleEntries.forEach((entry, moduleIndex) => {
    for (const endpointBuilder of entry.module.endpoints ?? []) {
      const previousOwner = endpointOwners.get(endpointBuilder);
      if (previousOwner !== undefined && previousOwner !== moduleIndex) {
        const previousPath = modulePaths[previousOwner].replace(/\.domain$/, "");
        const currentPath = modulePaths[moduleIndex].replace(/\.domain$/, "");
        throw new TypeError(
          `defineProgram: endpoint '${endpointBuilder.name}' is listed in multiple modules ('${previousPath}' and '${currentPath}'); an endpoint must belong to one module`
        );
      }
      endpointOwners.set(endpointBuilder, moduleIndex);
    }
  });
  const apiOwners = new Map<ApiBuilder, number>();
  moduleEntries.forEach((entry, moduleIndex) => {
    for (const apiBuilder of entry.module.apis ?? []) {
      const previousOwner = apiOwners.get(apiBuilder);
      if (previousOwner !== undefined && previousOwner !== moduleIndex) {
        const previousPath = modulePaths[previousOwner].replace(/\.domain$/, "");
        const currentPath = modulePaths[moduleIndex].replace(/\.domain$/, "");
        throw new TypeError(
          `defineProgram: api '${apiBuilder.name}' is listed in multiple modules ('${previousPath}' and '${currentPath}'); an api must belong to one module`
        );
      }
      apiOwners.set(apiBuilder, moduleIndex);
    }
  });

  // Explicitly declared objects are owned by the module that listed them.
  const explicitOwners = new Map<DeclarationBuilder, number>();
  moduleDeclarations.forEach((declarations, moduleIndex) => {
    for (const declaration of declarations) {
      const previousOwner = explicitOwners.get(declaration);
      if (previousOwner !== undefined && previousOwner !== moduleIndex) {
        throw new TypeError(
          `defineProgram: declaration '${declaration.name}' is listed in multiple modules`
        );
      }
      explicitOwners.set(declaration, moduleIndex);
    }
  });

  // Walk reachable declaration objects. Object identity is the source of
  // truth; names are checked for collisions after discovery.
  const discoveredOwners = new Map<DeclarationBuilder, number>();
  const visitedByModule = moduleEntries.map(() => new Set<Schema<any>>());
  const visit = (schema: Schema<any>, moduleIndex: number): void => {
    const visited = visitedByModule[moduleIndex];
    if (visited.has(schema)) return;
    visited.add(schema);
    if (isDeclarationBuilder(schema)) {
      const explicitOwner = explicitOwners.get(schema);
      if (explicitOwner !== undefined) {
        if (explicitOwner !== moduleIndex) return;
        for (const child of schemaChildren(schema)) visit(child, moduleIndex);
        return;
      }
      const discoveredOwner = discoveredOwners.get(schema);
      if (discoveredOwner !== undefined) {
        if (discoveredOwner !== moduleIndex) {
          const ownerPath = modulePaths[discoveredOwner].replace(/\.domain$/, "");
          const currentPath = modulePaths[moduleIndex].replace(/\.domain$/, "");
          throw new TypeError(
            `defineProgram: declaration '${schema.name}' is reachable from multiple modules ('${ownerPath}' and '${currentPath}'); declare it explicitly in one module`
          );
        }
      } else {
        discoveredOwners.set(schema, moduleIndex);
        moduleDeclarations[moduleIndex].push(schema);
      }
      for (const child of schemaChildren(schema)) visit(child, moduleIndex);
      return;
    }
    for (const child of schemaChildren(schema)) visit(child, moduleIndex);
  };

  moduleEntries.forEach((entry, moduleIndex) => {
    for (const declaration of moduleDeclarations[moduleIndex]) {
      visit(declaration, moduleIndex);
    }
    for (const endpointBuilder of entry.module.endpoints ?? []) {
      for (const schema of endpointSchemas(endpointBuilder)) visit(schema, moduleIndex);
    }
  });

  // Explicit and auto-discovered declarations share one namespace with
  // endpoints/apis in the same module.
  moduleEntries.forEach((entry, moduleIndex) => {
    const names = new Set<string>();
    const modulePath = modulePaths[moduleIndex].replace(/\.domain$/, "");
    const addName = (name: string): void => {
      if (names.has(name)) {
        throw new TypeError(
          `defineModule '${modulePath}': duplicate declaration '${name}'`
        );
      }
      names.add(name);
    };
    for (const declaration of moduleDeclarations[moduleIndex]) addName(declaration.name);
    for (const endpointBuilder of entry.module.endpoints ?? []) addName(endpointBuilder.name);
    for (const apiBuilder of entry.module.apis ?? []) addName(apiBuilder.name);
  });

  moduleEntries.forEach((entry, moduleIndex) => {
    for (const apiBuilder of entry.module.apis ?? []) {
      for (const endpointBuilder of apiBuilder.endpoints) {
        const endpointOwner = endpointOwners.get(endpointBuilder);
        if (endpointOwner === undefined) continue;
        const endpointBoundary = moduleEntries[endpointOwner].boundary.name;
        if (endpointBoundary !== entry.boundary.name) {
          throw new TypeError(
            `defineProgram: api '${apiBuilder.name}' in boundary '${entry.boundary.name}' references endpoint '${endpointBuilder.name}' from boundary '${endpointBoundary}'; an api may only reference endpoints in its own boundary`
          );
        }
      }
    }
  });

  const ids = new Map<DeclarationBuilder, string>();
  const endpointIds = new Map<EndpointBuilder, string>();
  const apiIds = new Map<ApiBuilder, string>();
  moduleEntries.forEach(({ module }, index) => {
    const path = modulePaths[index];
    for (const declaration of moduleDeclarations[index]) {
      ids.set(declaration, symbolId(path, declaration.name));
    }
    for (const endpointBuilder of module.endpoints ?? []) {
      endpointIds.set(endpointBuilder, symbolId(path, endpointBuilder.name));
    }
    for (const apiBuilder of module.apis ?? []) {
      apiIds.set(apiBuilder, symbolId(path, apiBuilder.name));
    }
  });
  for (const boundary of boundaries) {
    assertUniqueBoundaryExports(boundary);
    for (const eventBuilder of boundary.exportedEvents ?? []) {
      if (!ids.has(eventBuilder)) {
        throw new TypeError(
          `defineBoundary '${boundary.name}': exported event '${eventBuilder.name}' is not declared in one of its modules`
        );
      }
      const owner = moduleEntries.find((entry, index) =>
        moduleDeclarations[index].includes(eventBuilder)
      );
      if (owner?.boundary !== boundary) {
        throw new TypeError(
          `defineBoundary '${boundary.name}': exported event '${eventBuilder.name}' belongs to another boundary`
        );
      }
    }
    for (const apiBuilder of boundary.exportedApis ?? []) {
      if (!apiIds.has(apiBuilder)) {
        throw new TypeError(
          `defineBoundary '${boundary.name}': exported api '${apiBuilder.name}' is not declared in one of its modules`
        );
      }
      const owner = moduleEntries.find(entry => (entry.module.apis ?? []).includes(apiBuilder));
      if (owner?.boundary !== boundary) {
        throw new TypeError(
          `defineBoundary '${boundary.name}': exported api '${apiBuilder.name}' belongs to another boundary`
        );
      }
    }
  }

  return {
    modules: moduleEntries.map(({ module, boundary }, index): DomainModuleIR => ({
      path: modulePaths[index],
      boundary: boundary.name,
      declaredName: module.name,
      description: module.description,
      imports: [],
      declarations: moduleDeclarations[index].map(declaration =>
        buildDeclaration(declaration, modulePaths[index], ids)
      ),
      endpoints: (module.endpoints ?? []).map(endpointBuilder =>
        buildEndpoint(endpointBuilder, ids, endpointIds)
      ),
      apis: (module.apis ?? []).map(apiBuilder =>
        buildApi(apiBuilder, modulePaths[index], endpointIds)
      ),
    })),
    boundaries: boundaries.map((boundary): DomainBoundaryIR => ({
      name: boundary.name,
      ...(boundary.exportedEvents !== undefined
        ? {
            exportedEvents: boundary.exportedEvents.map(eventBuilder => ids.get(eventBuilder)!),
          }
        : {}),
      ...(boundary.exportedApis !== undefined
        ? {
            exportedApis: boundary.exportedApis.map(apiBuilder => apiIds.get(apiBuilder)!),
          }
        : {}),
    })),
  };
}
