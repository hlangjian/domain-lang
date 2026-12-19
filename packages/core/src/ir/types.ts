/**
 * Langium-neutral semantic IR for domain-lang.
 *
 * The Langium parser and the future TypeScript builder both produce this
 * shape. Analysis and code generation should depend only on these types.
 * Source ranges are optional so a code-first frontend does not need to fake
 * parser locations.
 */
export interface TextPosition {
  readonly line: number;
  readonly character: number;
}

export interface SourceRange {
  readonly start: TextPosition;
  readonly end: TextPosition;
}

export type SymbolId = string;

export interface DomainProgramIR {
  readonly modules: DomainModuleIR[];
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

interface BaseDeclarationIR {
  readonly id: SymbolId;
  readonly name: string;
  readonly description?: string;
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
  readonly isPublic: boolean;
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

export interface EnumMemberIR {
  readonly name: string;
  readonly description?: string;
  readonly range?: SourceRange;
}

export interface UnionDeclarationIR extends BaseDeclarationIR {
  readonly kind: "union";
  readonly variants: UnionVariantIR[];
}

export interface UnionVariantIR {
  readonly name: string;
  readonly description?: string;
  readonly payload?: TypeExpressionIR;
  readonly range?: SourceRange;
}

export interface ServiceDeclarationIR extends BaseDeclarationIR {
  readonly kind: "service";
  readonly operations: OperationIR[];
}

export interface OperationIR {
  readonly name: string;
  readonly description?: string;
  readonly params: ParameterIR[];
  readonly result: TypeExpressionIR;
  readonly errors: TypeExpressionIR[];
  readonly range?: SourceRange;
}

export interface ParameterIR {
  readonly name: string;
  readonly description?: string;
  readonly type: TypeExpressionIR;
  readonly range?: SourceRange;
}

export interface FieldIR {
  readonly name: string;
  readonly description?: string;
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
  | "apiRequestBody"
  | "apiResponseBody";

export interface TypeExpressionIR {
  /** Raw written name: a builtin name or a (possibly qualified) user type name. */
  readonly name: string;
  /**
   * Optional direct symbol target for code-first builders. Langium-backed
   * expressions leave this unset and resolve by module imports and name.
   */
  readonly targetId?: SymbolId;
  readonly args: TypeExpressionIR[];
  readonly context: TypeReferenceContext;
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

export interface HeaderFieldIR {
  readonly name: string;
  readonly type: TypeExpressionIR;
  readonly required: boolean;
  readonly description?: string;
  readonly range?: SourceRange;
}

export interface PathParameterIR {
  readonly name: string;
  readonly type: TypeExpressionIR;
  readonly range?: SourceRange;
}

export interface QueryParameterIR {
  readonly name: string;
  readonly type: TypeExpressionIR;
  readonly required: boolean;
  readonly range?: SourceRange;
}

export interface EndpointRequestIR {
  readonly path: PathParameterIR[];
  readonly query: QueryParameterIR[];
  readonly headers: HeaderFieldIR[];
  readonly contentType?: string;
  readonly body?: TypeExpressionIR;
  readonly range?: SourceRange;
}

export interface EndpointResponseIR {
  readonly name: string;
  readonly contentType?: string;
  readonly statusCode: number;
  readonly headers: HeaderFieldIR[];
  readonly body?: TypeExpressionIR;
  readonly description?: string;
  readonly range?: SourceRange;
}

export interface EndpointIR {
  readonly id: SymbolId;
  readonly name: string;
  readonly description?: string;
  readonly method: HttpMethod;
  readonly path: string;
  readonly request: EndpointRequestIR;
  readonly responses: EndpointResponseIR[];
  readonly range?: SourceRange;
}

export interface EndpointReferenceIR {
  readonly name: string;
  /** Direct endpoint target for code-first builders; Langium uses import lookup. */
  readonly targetId?: SymbolId;
  readonly range?: SourceRange;
}

export interface ApiIR {
  readonly id: SymbolId;
  readonly name: string;
  readonly description?: string;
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
