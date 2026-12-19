import { DefaultScopeProvider, MapScope } from "langium";
import type { AstNode, AstNodeDescription, ReferenceInfo, Scope } from "langium";
import type { LangiumServices } from "langium/lsp";
import type { ApiDecl, DomainFile, TypeRef } from "./generated/ast.js";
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
    if (container.$type === "ApiDecl") {
      return this.getEndpointScope(container as ApiDecl);
    }
    if (container.$type !== "TypeRef") {
      return super.getScope(context);
    }
    const typeRef = container as TypeRef;
    const module = this.findModuleForNode(typeRef);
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
      } else if (binding.kind === "namespace") {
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

  private getEndpointScope(api: ApiDecl): Scope {
    const module = this.findModuleForNode(api);
    if (!module) {
      return new MapScope([]);
    }
    const snapshot = getWorkspaceAnalysis(this.domainServices.shared);
    if (!snapshot) {
      return new MapScope([]);
    }
    const analysisModule = snapshot.analysis.modules.get(module);
    const descriptions: AstNodeDescription[] = [];
    if (!analysisModule) {
      return new MapScope(descriptions);
    }
    const add = (id: string, name: string, symbolModulePath: string): void => {
      const declaration = snapshot.langiumDeclarationsById.get(id);
      if (!declaration) {
        return;
      }
      descriptions.push(
        this.descriptions.createDescription(
          declaration,
          name,
          snapshot.documentsByProjectPath.get(symbolModulePath)
        )
      );
    };
    for (const endpoint of analysisModule.endpoints.values()) {
      add(endpoint.id, endpoint.name, analysisModule.path);
    }
    for (const binding of analysisModule.bindings.values()) {
      if (binding.kind === "endpoint") {
        add(
          binding.target.id,
          binding.localName,
          binding.target.module.path
        );
      } else if (binding.kind === "namespace") {
        for (const endpoint of binding.target.endpoints.values()) {
          add(
            endpoint.id,
            `${binding.localName}.${endpoint.name}`,
            binding.target.path
          );
        }
      }
    }
    return new MapScope(descriptions);
  }

  private findModuleForNode(node: { $container?: unknown }): string | undefined {
    let current: any = node;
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
