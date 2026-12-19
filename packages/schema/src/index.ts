import {
  symbolId,
  type ApiIR,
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
  type OperationIR,
  type ParameterIR,
  type PathParameterIR,
  type QueryParameterIR,
  type TypeExpressionIR,
  type TypeReferenceContext,
  type UnionVariantIR,
} from "domain-lang-core";

declare const schemaOutput: unique symbol;

export interface Schema<Output = unknown> {
  readonly [schemaOutput]?: Output;
  readonly kind: string;
  readonly name: string;
}

export type Infer<S> = S extends Schema<infer Output> ? Output : never;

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

export interface DeclarationOptions {
  readonly description?: string;
}

export interface TypeAliasSchema<Name extends string, Target extends Schema<any>>
  extends Schema<Infer<Target>> {
  readonly kind: "typeAlias";
  readonly name: Name;
  readonly target: Target;
  readonly description?: string;
}

export function typeAlias<
  const Name extends string,
  Target extends Schema<any>
>(
  name: Name,
  target: Target,
  options: DeclarationOptions = {}
): TypeAliasSchema<Name, Target> {
  return { kind: "typeAlias", name, target, description: options.description };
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
  extends Schema<ModelInfer<F>> {
  readonly kind: "model";
  readonly name: Name;
  readonly fields: F;
  readonly description?: string;
}

export function model<const Name extends string, const F extends FieldMap>(
  name: Name,
  fields: F,
  options: DeclarationOptions = {}
): ModelSchema<Name, F> {
  return { kind: "model", name, fields, description: options.description };
}

export interface ErrorSchema<Name extends string, F extends FieldMap>
  extends Schema<ModelInfer<F>> {
  readonly kind: "error";
  readonly name: Name;
  readonly fields: F;
  readonly description?: string;
}

export function error<const Name extends string, const F extends FieldMap>(
  name: Name,
  fields: F,
  options: DeclarationOptions = {}
): ErrorSchema<Name, F> {
  return { kind: "error", name, fields, description: options.description };
}

export interface EventOptions extends DeclarationOptions {
  readonly public?: boolean;
}

export interface EventSchema<Name extends string, F extends FieldMap>
  extends Schema<ModelInfer<F>> {
  readonly kind: "event";
  readonly name: Name;
  readonly fields: F;
  readonly isPublic: boolean;
  readonly description?: string;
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
    description: options.description,
  };
}

export type EnumMember = string | { readonly name: string; readonly description?: string };

type EnumMemberName<M extends EnumMember> = M extends string
  ? M
  : M extends { readonly name: infer Name extends string }
    ? Name
    : never;

export interface EnumSchema<Name extends string, Members extends readonly EnumMember[]>
  extends Schema<EnumMemberName<Members[number]>> {
  readonly kind: "enum";
  readonly name: Name;
  readonly members: Members;
  readonly description?: string;
}

export function enumeration<
  const Name extends string,
  const Members extends readonly EnumMember[]
>(
  name: Name,
  members: Members,
  options: DeclarationOptions = {}
): EnumSchema<Name, Members> {
  return { kind: "enum", name, members, description: options.description };
}

export interface VariantOptions {
  readonly description?: string;
}

export interface VariantSchema<Payload extends Schema<any> | undefined = undefined> {
  readonly kind: "variant";
  readonly payload: Payload;
  readonly description?: string;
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
  return { kind: "variant", payload, description: options.description };
}

type UnionInfer<V extends Record<string, VariantSchema<any>>> = {
  [K in keyof V]: V[K] extends VariantSchema<infer Payload>
    ? Payload extends undefined
      ? { kind: K }
      : { kind: K; value: Infer<Payload> }
    : never;
}[keyof V];

export interface UnionSchema<Name extends string, V extends Record<string, VariantSchema<any>>>
  extends Schema<UnionInfer<V>> {
  readonly kind: "union";
  readonly name: Name;
  readonly variants: V;
  readonly description?: string;
}

export function union<
  const Name extends string,
  const V extends Record<string, VariantSchema<any>>
>(name: Name, variants: V, options: DeclarationOptions = {}): UnionSchema<Name, V> {
  return { kind: "union", name, variants, description: options.description };
}

export interface OperationOptions<
  P extends FieldMap,
  R extends Schema<any>,
  E extends readonly Schema<any>[]
> {
  readonly description?: string;
  readonly params: P;
  readonly result: R;
  readonly errors?: E;
}

export interface OperationSchema<
  P extends FieldMap,
  R extends Schema<any>,
  E extends readonly Schema<any>[]
> {
  readonly kind: "operation";
  readonly description?: string;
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
    description: options.description,
    params: options.params,
    result: options.result,
    errors: options.errors ?? ([] as unknown as E),
  };
}

export interface ServiceSchema<
  Name extends string,
  Operations extends Record<string, OperationSchema<FieldMap, Schema<any>, readonly Schema<any>[]>>
> extends Schema<unknown> {
  readonly kind: "service";
  readonly name: Name;
  readonly operations: Operations;
  readonly description?: string;
}

export function service<
  const Name extends string,
  const Operations extends Record<
    string,
    OperationSchema<FieldMap, Schema<any>, readonly Schema<any>[]>
  >
>(name: Name, operations: Operations, options: DeclarationOptions = {}): ServiceSchema<Name, Operations> {
  return { kind: "service", name, operations, description: options.description };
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

export interface EndpointResponseOptions {
  readonly statusCode: number;
  readonly contentType?: string;
  readonly headers?: Record<string, Schema<any>>;
  readonly body?: Schema<any>;
  readonly description?: string;
}

export interface EndpointOptions {
  readonly name: string;
  readonly description?: string;
  readonly method: HttpMethod;
  readonly path: string;
  readonly request?: EndpointRequestOptions;
  readonly responses: Record<string, EndpointResponseOptions>;
}

export interface EndpointBuilder extends EndpointOptions {
  readonly kind: "endpoint";
}

export function endpoint(options: EndpointOptions): EndpointBuilder {
  return { kind: "endpoint", ...options };
}

export interface ApiOptions {
  readonly name: string;
  readonly description?: string;
  /** Direct endpoint builder references; endpoints may live in different modules. */
  readonly endpoints: readonly EndpointBuilder[];
}

export interface ApiBuilder extends ApiOptions {
  readonly kind: "api";
}

export function api(options: ApiOptions): ApiBuilder {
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
  return { kind: "module", ...definition };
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
      const id = ids.get(schema as DeclarationBuilder);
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
    description: declaration.description,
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
        typeof member === "string" ? { name: member } : member
      );
      return { ...base, kind: "enum", members };
    }
    case "union": {
      const variants: UnionVariantIR[] = Object.entries(
        declaration.variants as Record<string, VariantSchema<any>>
      ).map(
        ([name, variantSchema]) => ({
          name,
          description: variantSchema.description,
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
          description: operationSchema.description,
          params: Object.entries(operationSchema.params).map(([paramName, schema]) => ({
            name: paramName,
            type: toTypeExpression(schema, "parameter", ids),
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
    })),
    query: Object.entries(request.query ?? {}).map(([name, schema]): QueryParameterIR => {
      const parameter = splitOptionalSchema(schema);
      return {
        name,
        type: toTypeExpression(parameter.type, "apiQuery", ids),
        required: parameter.required,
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
      ...(response.contentType !== undefined ? { contentType: response.contentType } : {}),
      headers: buildHeaderFields(response.headers, ids),
      ...(response.body !== undefined
        ? { body: toTypeExpression(response.body, "apiResponseBody", ids) }
        : {}),
      ...(response.description !== undefined ? { description: response.description } : {}),
    })
  );
  return {
    id,
    name: endpointBuilder.name,
    ...(endpointBuilder.description !== undefined
      ? { description: endpointBuilder.description }
      : {}),
    method: endpointBuilder.method,
    path: endpointBuilder.path,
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
    ...(apiBuilder.description !== undefined ? { description: apiBuilder.description } : {}),
    endpointRefs,
  };
}

/**
 * Convert code-first builder objects into the same Domain IR the Langium
 * frontend produces. Direct references use targetId instead of import names.
 */
export function defineProgram(modules: readonly ModuleBuilder[]): DomainProgramIR {
  const modulePaths = modules.map(module => `${module.boundary}/${module.name}.domain`);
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
