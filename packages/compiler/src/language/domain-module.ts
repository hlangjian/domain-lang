import { DefaultTokenBuilder, inject } from "langium";
import type { ValidationAcceptor } from "langium";
import type { Module } from "langium";
import { createDefaultModule, createDefaultSharedModule } from "langium/lsp";
import type {
  DefaultSharedModuleContext,
  LangiumServices,
  LangiumSharedServices,
  PartialLangiumServices,
} from "langium/lsp";
import { matchDescriptionToken } from "./description.js";
import { DomainFormatter } from "./domain-formatter.js";
import { DomainHoverProvider } from "./domain-hover-provider.js";
import { DomainScopeProvider } from "./domain-scope-provider.js";
import type { DomainFile } from "./generated/ast.js";
import { getWorkspaceAnalysis } from "./workspace-analysis.js";
import { projectPathForUri } from "./workspace-layout.js";
import { DomainGeneratedModule, DomainGeneratedSharedModule } from "./generated/module.js";

/**
 * Replace the placeholder DESCRIPTION regex with a state-free custom matcher
 * that understands the indentation-delimited Markdown block.
 */
class DomainTokenBuilder extends DefaultTokenBuilder {
  override buildTokens(grammar: any, options?: any): any {
    const vocabulary = super.buildTokens(grammar, options);
    if (!Array.isArray(vocabulary)) {
      throw new Error("Expected a flat token vocabulary");
    }
    const descriptionToken = vocabulary.find((token: any) => token.name === "DESCRIPTION");
    if (!descriptionToken) {
      throw new Error("DESCRIPTION token was not generated");
    }
    descriptionToken.PATTERN = matchDescriptionToken;
    descriptionToken.LINE_BREAKS = true;
    return vocabulary;
  }
}

export const DomainModule: Module<LangiumServices, PartialLangiumServices> = {
  parser: {
    TokenBuilder: () => new DomainTokenBuilder(),
  },
  references: {
    ScopeProvider: services => new DomainScopeProvider(services),
  },
  lsp: {
    Formatter: () => new DomainFormatter(),
    HoverProvider: services => new DomainHoverProvider(services),
  },
};

export function createDomainServices(context: DefaultSharedModuleContext): {
  shared: LangiumSharedServices;
  domain: LangiumServices;
} {
  const shared = inject(createDefaultSharedModule(context), DomainGeneratedSharedModule);
  const domain = inject(
    createDefaultModule({ shared }),
    DomainGeneratedModule,
    DomainModule
  );
  shared.ServiceRegistry.register(domain);
  if (!context.connection) {
    shared.workspace.ConfigurationProvider.initialized({});
  }

  // Surface our semantic diagnostics through Langium's standard validation
  // pipeline. The workspace-level analysis cache is shared with scoping, so
  // validation of multiple documents does not recompute the whole project.
  const semanticValidator = {
    checkDomainFile(node: DomainFile, accept: ValidationAcceptor): void {
      const ownUri = node.$document?.uri.toString();
      if (!ownUri) {
        return;
      }
      const ownPath = projectPathForUri(shared, ownUri);
      if (!ownPath) {
        return;
      }
      const analysis = getWorkspaceAnalysis(shared)?.analysis;
      if (!analysis) {
        return;
      }
      for (const diagnostic of analysis.diagnostics) {
        if (diagnostic.file === ownPath) {
          accept("error", diagnostic.message, {
            node,
            code: diagnostic.code,
            range: diagnostic.range,
          });
        }
      }
    },
  };
  domain.validation.ValidationRegistry.register(
    { DomainFile: semanticValidator.checkDomainFile },
    semanticValidator
  );

  return { shared, domain };
}
