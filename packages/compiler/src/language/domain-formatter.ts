import type { AstNode } from "langium";
import { AbstractFormatter, Formatting } from "langium/lsp";
import {
  isDomainFile,
  isEnumDecl,
  isEnumMember,
  isErrorDecl,
  isEventDecl,
  isField,
  isModelDecl,
  isOperation,
  isParameter,
  isServiceDecl,
  isUnionVariant,
  isUnionDecl,
} from "./generated/ast.js";

/**
 * Canonical v0 layout:
 * - one space around declaration opening braces and a newline before closers;
 * - block bodies and members on new lines with canonical indentation;
 * - one blank line between top-level declarations and import groups, except
 *   consecutive imports which stay adjacent;
 * - no space before and one space after ':' in fields, parameters and results;
 * - blank line between Service operations.
 *
 * Description tokens are opaque: only the annotation's indentation is managed,
 * the Markdown inside `@description { ... }` is never reflowed.
 */
export class DomainFormatter extends AbstractFormatter {
  protected format(node: AstNode): void {
    if (isDomainFile(node)) {
      const formatter = this.getNodeFormatter(node);
      const sequence: AstNode[] = [];
      if (node.module) {
        sequence.push(node.module);
      }
      sequence.push(...node.imports, ...node.declarations);
      const imports = new Set<AstNode>(node.imports);
      for (let index = 1; index < sequence.length; index++) {
        const previous = sequence[index - 1];
        const current = sequence[index];
        const bothImports = imports.has(previous) && imports.has(current);
        formatter.node(current).prepend(Formatting.newLines(bothImports ? 1 : 2));
      }
      return;
    }

    if (
      isModelDecl(node) ||
      isEnumDecl(node) ||
      isUnionDecl(node) ||
      isErrorDecl(node) ||
      isEventDecl(node) ||
      isServiceDecl(node)
    ) {
      const formatter = this.getNodeFormatter(node);
      const open = formatter.keyword("{");
      const close = formatter.keyword("}");
      close.prepend(Formatting.newLine());
      open.prepend(Formatting.oneSpace());

      return;
    }

    if (isField(node) || isParameter(node) || isOperation(node)) {
      const formatter = this.getNodeFormatter(node);
      formatter.keyword(":").prepend(Formatting.noSpace()).append(Formatting.oneSpace());
    }

    if (isField(node) || isOperation(node) || isEnumMember(node) || isUnionVariant(node)) {
      const formatter = this.getNodeFormatter(node);
      if (node.description) {
        formatter.property("description").prepend(Formatting.indent());
      }
      formatter.property("name").prepend(Formatting.indent());
    }
  }
}
