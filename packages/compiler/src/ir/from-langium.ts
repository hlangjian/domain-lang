import { decodeDescription } from "../language/description.js";
import type {
  DomainFile,
  EnumMember,
  Field,
  Import,
  ImportSpecifier,
  Operation,
  Parameter,
  TopLevelDeclaration,
  TypeRef,
  UnionVariant,
} from "../language/generated/ast.js";
import {
  symbolId,
  type DeclarationIR,
  type DomainModuleIR,
  type DomainProgramIR,
  type EnumMemberIR,
  type FieldIR,
  type ImportIR,
  type ImportSpecifierIR,
  type OperationIR,
  type ParameterIR,
  type SourceRange,
  type TypeExpressionIR,
  type TypeReferenceContext,
  type UnionVariantIR,
} from "./types.js";

export interface LangiumDomainSource {
  readonly path: string;
  readonly boundary: string;
  readonly ast: DomainFile;
}

function rangeOf(node: { $cstNode?: { range?: SourceRange } } | undefined): SourceRange | undefined {
  return node?.$cstNode?.range;
}

function descriptionText(raw: string | undefined): string | undefined {
  return raw === undefined ? undefined : decodeDescription(raw).text;
}

function stripQuotes(value: string): string {
  if (
    value.length >= 2 &&
    ((value.startsWith("'") && value.endsWith("'")) ||
      (value.startsWith('"') && value.endsWith('"')))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

function typeRefName(ref: TypeRef | undefined): string {
  if (!ref) {
    return "";
  }
  return ref.builtin ?? ref.target?.$refText ?? "";
}

function typeExpression(
  ref: TypeRef | undefined,
  context: TypeReferenceContext
): TypeExpressionIR {
  if (!ref) {
    // Parser-recovery trees can contain incomplete fields/operations. Keep
    // them as an unresolved-looking placeholder rather than throwing while
    // validation/LSP is asking for the workspace analysis.
    return { name: "", args: [], context };
  }
  return {
    name: typeRefName(ref),
    args: (ref.args ?? []).map(arg => typeExpression(arg, "typeArgument")),
    context,
    range: rangeOf(ref),
  };
}

function importSpecifier(specifier: ImportSpecifier): ImportSpecifierIR {
  return {
    importedName: specifier.importedName,
    alias: specifier.alias,
    range: rangeOf(specifier),
  };
}

function importDeclarations(importNode: Import): ImportIR {
  if (importNode.names.length > 0) {
    return {
      kind: "named",
      from: stripQuotes(importNode.path),
      names: importNode.names.map(importSpecifier),
      range: rangeOf(importNode),
    };
  }
  return {
    kind: "namespace",
    from: stripQuotes(importNode.path),
    names: [],
    alias: importNode.alias,
    range: rangeOf(importNode),
  };
}

function fieldIR(field: Field): FieldIR {
  return {
    name: field.name,
    description: descriptionText(field.description),
    type: typeExpression(field.type, "field"),
    range: rangeOf(field),
  };
}

function enumMemberIR(member: EnumMember): EnumMemberIR {
  return {
    name: member.name,
    description: descriptionText(member.description),
    range: rangeOf(member),
  };
}

function unionVariantIR(variant: UnionVariant): UnionVariantIR {
  return {
    name: variant.name,
    description: descriptionText(variant.description),
    payload: variant.payload
      ? typeExpression(variant.payload, "unionPayload")
      : undefined,
    range: rangeOf(variant),
  };
}

function parameterIR(parameter: Parameter): ParameterIR {
  return {
    name: parameter.name,
    description: descriptionText(parameter.description),
    type: typeExpression(parameter.type, "parameter"),
    range: rangeOf(parameter),
  };
}

function operationIR(operation: Operation): OperationIR {
  return {
    name: operation.name,
    description: descriptionText(operation.description),
    params: operation.params.map(parameterIR),
    result: typeExpression(operation.result, "operationResult"),
    errors: operation.errors.map(errorRef => typeExpression(errorRef, "errorReference")),
    range: rangeOf(operation),
  };
}

function declarationIR(declaration: TopLevelDeclaration, modulePath: string): DeclarationIR {
  const base = {
    id: symbolId(modulePath, declaration.name),
    name: declaration.name,
    description: descriptionText(declaration.description),
    range: rangeOf(declaration),
  };

  switch (declaration.$type) {
    case "ModelDecl":
      return { ...base, kind: "model", fields: declaration.fields.map(fieldIR) };
    case "ErrorDecl":
      return { ...base, kind: "error", fields: declaration.fields.map(fieldIR) };
    case "EventDecl":
      return {
        ...base,
        kind: "event",
        isPublic: Boolean(declaration.isPublic),
        fields: declaration.fields.map(fieldIR),
      };
    case "TypeAliasDecl":
      return {
        ...base,
        kind: "typeAlias",
        target: typeExpression(declaration.target, "aliasTarget"),
      };
    case "EnumDecl":
      return {
        ...base,
        kind: "enum",
        members: declaration.members.map(enumMemberIR),
      };
    case "UnionDecl":
      return {
        ...base,
        kind: "union",
        variants: declaration.variants.map(unionVariantIR),
      };
    case "ServiceDecl":
      return {
        ...base,
        kind: "service",
        operations: declaration.operations.map(operationIR),
      };
  }
}

/** Convert one parsed `.domain` document into the neutral IR. */
export function fromLangiumFile(source: LangiumDomainSource): DomainModuleIR {
  return {
    path: source.path,
    boundary: source.boundary,
    declaredName: source.ast.module?.name,
    description: descriptionText(source.ast.module?.description),
    imports: source.ast.imports.map(importDeclarations),
    declarations: source.ast.declarations.map(declaration =>
      declarationIR(declaration, source.path)
    ),
    range: rangeOf(source.ast),
    headerRange: rangeOf(source.ast.module),
  };
}

/** Convert all parsed `.domain` documents into the neutral IR. */
export function fromLangiumSources(
  sources: readonly LangiumDomainSource[]
): DomainProgramIR {
  return { modules: sources.map(fromLangiumFile) };
}
