import { DefaultScopeProvider, MapScope } from "langium";
import type { AstNode, AstNodeDescription, ReferenceInfo, Scope } from "langium";
import type { LangiumServices } from "langium/lsp";
import type { DomainFile, TypeRef } from "./generated/ast.js";
import { getWorkspaceAnalysis } from "./workspace-analysis.js";
import { projectPathForUri } from "./workspace-layout.js";

/**
 * Bridges our path-based import semantics into Langium's cross-reference
 * resolution. The type grammar uses a real Langium reference (`target`), so
 * default definition/reference/completion plumbing can work with it once this
 * provider exposes the names visible in the current module.
 */
export class DomainScopeProvider extends DefaultScopeProvider {
  constructor(private readonly domainServices: LangiumServices) {
    super(domainServices);
  }

  override getScope(context: ReferenceInfo): Scope {
    const container = context.container;
    if (container.$type !== "TypeRef") {
      return super.getScope(context);
    }
    const typeRef = container as TypeRef;
    const module = this.findModuleForTypeRef(typeRef);
    if (!module) {
      return super.getScope(context);
    }

    const snapshot = getWorkspaceAnalysis(this.domainServices.shared);
    if (!snapshot) {
      return super.getScope(context);
    }
    const analysisModule = snapshot.analysis.modules.get(module);
    if (!analysisModule) {
      return super.getScope(context);
    }

    const descriptions: AstNodeDescription[] = [];
    const add = (declaration: AstNode | undefined, name: string, symbolModulePath: string): void => {
      if (!declaration) {
        return;
      }
      const document = snapshot.documentsByProjectPath.get(symbolModulePath);
      descriptions.push(this.descriptions.createDescription(declaration, name, document));
    };

    for (const symbol of analysisModule.symbols.values()) {
      add(
        snapshot.langiumDeclarationsById.get(symbol.declaration.id),
        symbol.name,
        analysisModule.path
      );
    }
    for (const binding of analysisModule.bindings.values()) {
      if (binding.kind === "symbol") {
        add(
          snapshot.langiumDeclarationsById.get(binding.target.declaration.id),
          binding.localName,
          binding.target.module.path
        );
      } else {
        for (const symbol of binding.target.symbols.values()) {
          add(
            snapshot.langiumDeclarationsById.get(symbol.declaration.id),
            `${binding.localName}.${symbol.name}`,
            binding.target.path
          );
        }
      }
    }

    return new MapScope(descriptions);
  }

  private findModuleForTypeRef(typeRef: TypeRef): string | undefined {
    let current: any = typeRef;
    while (current && current.$type !== "DomainFile") {
      current = current.$container;
    }
    const root = current as DomainFile | undefined;
    const uri = root?.$document?.uri.toString();
    if (!uri) {
      return undefined;
    }
    return projectPathForUri(this.domainServices.shared, uri);
  }

}
