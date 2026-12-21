/**
 * Semantic IR for domain-lang.
 *
 * The TypeScript builder produces this shape. Analysis and code generation
 * depend only on these types. Source ranges are optional metadata for tools
 * that have source positions.
 */
export interface TextPosition {
  readonly line: number;
  readonly character: number;
}

export interface SourceRange {
  /** Original source file (set by compiler instrumentation; logical module otherwise). */
  readonly file?: string;
  readonly start: TextPosition;
  readonly end: TextPosition;
}

export type SymbolId = string;

/** Validation keywords carried by the IR for user-written generators. */
export interface SchemaConstraintsIR {
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly pattern?: string;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly exclusiveMinimum?: number;
  readonly exclusiveMaximum?: number;
  readonly multipleOf?: number;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly uniqueItems?: boolean;
  readonly minProperties?: number;
  readonly maxProperties?: number;
}

/**
 * Generator-neutral contract metadata. The core only carries it; each
 * generator decides how to render it.
 */
export interface MetadataIR {
  readonly description?: string;
  readonly deprecated?: boolean;
  readonly examples?: readonly unknown[];
  readonly default?: unknown;
  readonly constraints?: SchemaConstraintsIR;
  readonly annotations?: Readonly<Record<string, unknown>>;
}

export interface DomainProgramIR {
  readonly modules: DomainModuleIR[];
  /** Explicit boundary exports. API visibility and event closures start here. */
  readonly boundaries?: readonly DomainBoundaryIR[];
}

export interface DomainBoundaryIR {
  readonly name: string;
  readonly exportedEvents?: readonly SymbolId[];
  readonly exportedApis?: readonly SymbolId[];
}

export interface DomainModuleIR {
  readonly path: string;
  readonly boundary: string;
  /** Explicit `module` header, when present. */
  readonly declaredName?: string;
  readonly description?: string;
  readonly imports: ImportIR[];
  readonly declarations: DeclarationIR[];
  /** Experimental HTTP contract declarations (kept separate from domain declarations). */
  readonly endpoints?: EndpointIR[];
  readonly apis?: ApiIR[];
  readonly range?: SourceRange;
  /** Range of the explicit `module` header, when present. */
  readonly headerRange?: SourceRange;
}

export interface ImportIR {
  readonly kind: "named" | "namespace";
  /** Import path without its surrounding quote characters. */
  readonly from: string;
  /** Named import specifiers; empty for a namespace import. */
  readonly names: ImportSpecifierIR[];
  /** Local namespace alias for a namespace import. */
  readonly alias?: string;
  readonly range?: SourceRange;
}

export interface ImportSpecifierIR {
  readonly importedName: string;
  readonly alias?: string;
  readonly range?: SourceRange;
}

export type DeclarationIR =
  | ModelDeclarationIR
  | TypeAliasDeclarationIR
  | EnumDeclarationIR
  | UnionDeclarationIR
  | ErrorDeclarationIR
  | EventDeclarationIR
  | ServiceDeclarationIR;

export type TypeDeclarationIR = Exclude<DeclarationIR, ServiceDeclarationIR>;

interface BaseDeclarationIR extends MetadataIR {
  readonly id: SymbolId;
  readonly name: string;
  readonly range?: SourceRange;
}

export interface ModelDeclarationIR extends BaseDeclarationIR {
  readonly kind: "model";
  readonly fields: FieldIR[];
}

export interface ErrorDeclarationIR extends BaseDeclarationIR {
  readonly kind: "error";
  readonly fields: FieldIR[];
}

export interface EventDeclarationIR extends BaseDeclarationIR {
  readonly kind: "event";
  readonly fields: FieldIR[];
}

export interface TypeAliasDeclarationIR extends BaseDeclarationIR {
  readonly kind: "typeAlias";
  readonly target: TypeExpressionIR;
}

export interface EnumDeclarationIR extends BaseDeclarationIR {
  readonly kind: "enum";
  readonly members: EnumMemberIR[];
}

export interface EnumMemberIR extends MetadataIR {
  readonly name: string;
  readonly range?: SourceRange;
}

export interface UnionDeclarationIR extends BaseDeclarationIR {
  readonly kind: "union";
  readonly variants: UnionVariantIR[];
}

export interface UnionVariantIR extends MetadataIR {
  readonly name: string;
  readonly payload?: TypeExpressionIR;
  readonly range?: SourceRange;
}

export interface ServiceDeclarationIR extends BaseDeclarationIR {
  readonly kind: "service";
  readonly operations: OperationIR[];
}

export interface OperationIR extends MetadataIR {
  readonly name: string;
  readonly params: ParameterIR[];
  readonly result: TypeExpressionIR;
  readonly errors: TypeExpressionIR[];
  readonly range?: SourceRange;
}

export interface ParameterIR extends MetadataIR {
  readonly name: string;
  readonly type: TypeExpressionIR;
  readonly range?: SourceRange;
}

export interface FieldIR extends MetadataIR {
  readonly name: string;
  readonly type: TypeExpressionIR;
  readonly range?: SourceRange;
}

export type TypeReferenceContext =
  | "field"
  | "parameter"
  | "operationResult"
  | "errorReference"
  | "aliasTarget"
  | "unionPayload"
  | "typeArgument"
  | "apiPath"
  | "apiQuery"
  | "apiHeader"
  | "apiCookie"
  | "apiRequestBody"
  | "apiResponseBody";

export interface TypeExpressionIR {
  /** Raw written name: a builtin name or a (possibly qualified) user type name. */
  readonly name: string;
  /**
   * Optional direct symbol target for code-first builders. Import-backed
   * expressions leave this unset and resolve by module imports and name.
   */
  readonly targetId?: SymbolId;
  readonly args: TypeExpressionIR[];
  readonly context: TypeReferenceContext;
  /** Metadata declared on this type occurrence, including nested positions. */
  readonly metadata?: MetadataIR;
  readonly range?: SourceRange;
}

export type HttpMethod =
  | "GET"
  | "POST"
  | "PUT"
  | "PATCH"
  | "DELETE"
  | "HEAD"
  | "OPTIONS"
  | "TRACE"
  | "QUERY";

export type StatusCodeRange = "1XX" | "2XX" | "3XX" | "4XX" | "5XX";
export type StatusCode = number | StatusCodeRange;

export interface HeaderFieldIR extends MetadataIR {
  readonly name: string;
  readonly type: TypeExpressionIR;
  readonly required: boolean;
  readonly range?: SourceRange;
}

export interface PathParameterIR extends MetadataIR {
  readonly name: string;
  readonly type: TypeExpressionIR;
  readonly range?: SourceRange;
}

export interface QueryParameterIR extends MetadataIR {
  readonly name: string;
  readonly type: TypeExpressionIR;
  readonly required: boolean;
  readonly range?: SourceRange;
}

export interface CookieParameterIR extends MetadataIR {
  readonly name: string;
  readonly type: TypeExpressionIR;
  readonly required: boolean;
  readonly range?: SourceRange;
}

export interface EndpointRequestIR {
  readonly path: PathParameterIR[];
  readonly query: QueryParameterIR[];
  readonly headers: HeaderFieldIR[];
  readonly cookies?: CookieParameterIR[];
  readonly contentType?: string;
  readonly body?: TypeExpressionIR;
  readonly range?: SourceRange;
}

export type AccessTokenExpectationIR =
  | { readonly format: "jwt" }
  | { readonly format: "opaque" };

export interface SecurityFilterIR {
  readonly schemeName: string;
  readonly endpointIds: readonly SymbolId[];
  readonly scopes: readonly string[];
  readonly accessToken?: AccessTokenExpectationIR;
}

export interface ApiKeySecuritySchemeIR {
  readonly kind: "apiKey";
  readonly name: string;
  readonly in: "header" | "query" | "cookie";
  readonly parameterName: string;
  readonly description?: string;
}

export interface OpenIdConnectSecuritySchemeIR<Scopes extends readonly string[] = readonly string[]> {
  readonly kind: "openIdConnect";
  readonly name: string;
  /** Optional before deployment; the OpenAPI generator requires it. */
  readonly openIdConnectUrl?: string;
  readonly scopes?: Scopes;
  readonly description?: string;
}

export type SecuritySchemeIR =
  | ApiKeySecuritySchemeIR
  | OpenIdConnectSecuritySchemeIR<readonly string[]>;

export interface EndpointResponseIR extends MetadataIR {
  readonly name: string;
  readonly contentType?: string;
  readonly statusCode: StatusCode;
  readonly headers: HeaderFieldIR[];
  readonly body?: TypeExpressionIR;
  readonly range?: SourceRange;
}

export interface EndpointIR extends MetadataIR {
  readonly id: SymbolId;
  readonly name: string;
  readonly method: HttpMethod;
  readonly path: string;
  readonly summary?: string;
  readonly operationId?: string;
  readonly tags?: readonly string[];
  readonly request: EndpointRequestIR;
  readonly responses: EndpointResponseIR[];
  readonly range?: SourceRange;
}

export interface EndpointReferenceIR {
  readonly name: string;
  /** Direct endpoint target for code-first builders; name lookup is the fallback. */
  readonly targetId?: SymbolId;
  readonly range?: SourceRange;
}

export interface ApiIR extends MetadataIR {
  readonly id: SymbolId;
  readonly name: string;
  readonly securitySchemes?: readonly SecuritySchemeIR[];
  readonly securityFilters?: readonly SecurityFilterIR[];
  readonly endpointRefs: EndpointReferenceIR[];
  readonly range?: SourceRange;
}

export function symbolId(modulePath: string, name: string): SymbolId {
  return `${modulePath}#${name}`;
}

/** Extract the module part of a symbol id created by {@link symbolId}. */
export function modulePathFromSymbolId(id: SymbolId): string | undefined {
  const separator = id.lastIndexOf("#");
  return separator === -1 ? undefined : id.slice(0, separator);
}

export function isTypeDeclarationIR(
  declaration: DeclarationIR
): declaration is TypeDeclarationIR {
  return declaration.kind !== "service";
}
