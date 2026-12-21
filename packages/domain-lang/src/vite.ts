import path from "node:path";
import ts from "typescript";
import type { Plugin, ResolvedConfig } from "vite";

const BUILDER_EXPORTS = new Set([
  "scalar",
  "alias",
  "optional",
  "list",
  "map",
  "lazy",
  "model",
  "error",
  "event",
  "enumeration",
  "variant",
  "union",
  "operation",
  "service",
  "endpoint",
  "apiKeySecurity",
  "openIdConnectSecurity",
  "securityFilter",
  "api",
  "defineBoundary",
  "defineModule",
  "defineProgram",
]);

export interface DomainLangSourceRangesOptions {
  /** File filter; defaults to TypeScript/JavaScript module extensions. */
  readonly include?: RegExp;
  /** Module specifier that exports the builders. */
  readonly packageName?: string;
}

/**
 * Experimental Vite plugin that annotates builder calls with their original
 * source range before TypeScript is transpiled.
 *
 * Supported imports are direct named imports and namespace imports from
 * `domain-lang`. Calls through local wrappers, dynamic properties, or a
 * re-exporting module are intentionally not instrumented.
 */
export function domainLangSourceRanges(
  options: DomainLangSourceRangesOptions = {}
): Plugin {
  const include = options.include ?? /\.[cm]?[jt]sx?$/;
  const packageName = options.packageName ?? "domain-lang";
  let config: ResolvedConfig | undefined;

  return {
    name: "domain-lang:source-ranges",
    enforce: "pre",
    configResolved(resolvedConfig) {
      config = resolvedConfig;
    },
    transform(code, id) {
      if (id.startsWith("\0") || id.includes("?")) return null;
      if (id.includes("/node_modules/") || id.includes("\\node_modules\\")) return null;
      if (!include.test(id)) return null;
      if (!code.includes(packageName)) return null;

      const sourceFile = ts.createSourceFile(
        id,
        code,
        ts.ScriptTarget.Latest,
        true
      );
      const directBindings = new Set<string>();
      const namespaceBindings = new Set<string>();

      for (const statement of sourceFile.statements) {
        if (
          !ts.isImportDeclaration(statement) ||
          !ts.isStringLiteral(statement.moduleSpecifier) ||
          statement.moduleSpecifier.text !== packageName ||
          statement.importClause?.isTypeOnly
        ) {
          continue;
        }
        const bindings = statement.importClause?.namedBindings;
        if (!bindings) continue;
        if (ts.isNamespaceImport(bindings)) {
          namespaceBindings.add(bindings.name.text);
          continue;
        }
        for (const element of bindings.elements) {
          if (element.isTypeOnly) continue;
          const imported = (element.propertyName ?? element.name).text;
          if (BUILDER_EXPORTS.has(imported)) {
            directBindings.add(element.name.text);
          }
        }
      }
      if (directBindings.size === 0 && namespaceBindings.size === 0) return null;

      const builderName = (expression: ts.Expression): string | undefined => {
        if (ts.isIdentifier(expression)) {
          return directBindings.has(expression.text) ? expression.text : undefined;
        }
        if (
          ts.isPropertyAccessExpression(expression) &&
          ts.isIdentifier(expression.expression) &&
          namespaceBindings.has(expression.expression.text) &&
          BUILDER_EXPORTS.has(expression.name.text)
        ) {
          return expression.name.text;
        }
        return undefined;
      };

      const ranges: { start: number; end: number }[] = [];
      const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && builderName(node.expression)) {
          ranges.push({ start: node.getStart(sourceFile), end: node.getEnd() });
        }
        ts.forEachChild(node, visit);
      };
      visit(sourceFile);
      if (ranges.length === 0) return null;

      let helperName = "__domainLangWithSourceRange";
      while (code.includes(helperName)) helperName += "_";
      const file = config
        ? path.relative(config.root, id).replaceAll("\\", "/")
        : id.replaceAll("\\", "/");

      type Insertion = {
        readonly position: number;
        readonly kind: "open" | "close";
        readonly start: number;
        readonly text: string;
      };
      const insertions: Insertion[] = [];
      for (const range of ranges) {
        const start = sourceFile.getLineAndCharacterOfPosition(range.start);
        const end = sourceFile.getLineAndCharacterOfPosition(range.end);
        insertions.push({
          position: range.start,
          kind: "open",
          start: range.start,
          text: `${helperName}(`,
        });
        insertions.push({
          position: range.end,
          kind: "close",
          start: range.start,
          text: `, ${JSON.stringify({
            file,
            start: { line: start.line, character: start.character },
            end: { line: end.line, character: end.character },
          })})`,
        });
      }
      insertions.sort((left, right) => {
        if (left.position !== right.position) return left.position - right.position;
        if (left.kind !== right.kind) return left.kind === "close" ? -1 : 1;
        return left.kind === "close" ? right.start - left.start : left.start - right.start;
      });

      let transformed = "";
      let cursor = 0;
      for (const insertion of insertions) {
        transformed += code.slice(cursor, insertion.position) + insertion.text;
        cursor = insertion.position;
      }
      transformed += code.slice(cursor);
      transformed += `\nimport { withSourceRange as ${helperName} } from ${JSON.stringify(packageName)};\n`;

      // The injected range values are recorded from the original source text.
      // The experimental plugin intentionally does not attempt to compose a
      // source map for the rewritten TS; Vite's later TS transform still
      // produces JS, and compiler diagnostics use the embedded ranges.
      return { code: transformed, map: null };
    },
  };
}

export default domainLangSourceRanges;
