import type { AstNode } from "langium";
import { AstNodeHoverProvider } from "langium/lsp";
import type { LangiumServices } from "langium/lsp";
import { decodeDescription } from "./description.js";

/**
 * Hover content comes from our semantic `@description` metadata rather than
 * comments (the language intentionally has no comment syntax).
 */
export class DomainHoverProvider extends AstNodeHoverProvider {
  constructor(services: LangiumServices) {
    super(services);
  }

  protected getAstNodeHoverContent(node: AstNode): string | undefined {
    const description = (node as { description?: unknown }).description;
    if (typeof description !== "string" || description.length === 0) {
      return undefined;
    }
    try {
      return decodeDescription(description).text;
    } catch {
      return undefined;
    }
  }
}
