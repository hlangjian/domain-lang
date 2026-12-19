import { existsSync, readFileSync } from "node:fs";
import { posix, relative, resolve, sep } from "node:path";
import { URI } from "langium";
import type { LangiumSharedCoreServices } from "langium";

export const TEST_WORKSPACE_ROOT = "file:///workspace/";

interface BoundaryDirectory {
  readonly name: string;
  readonly prefix: string;
}

interface Layout {
  readonly rootUri: string;
  readonly boundaries?: readonly BoundaryDirectory[];
}

const layoutCache = new WeakMap<LangiumSharedCoreServices, Layout>();

/**
 * A real LSP session gets its root from `workspaceFolders`. Unit tests and the
 * early in-memory workspace do not initialize the WorkspaceManager, so they
 * use the conventional `/workspace/` root. The returned URI always ends in `/`.
 */
export function getWorkspaceRootUri(shared: LangiumSharedCoreServices): string {
  const folder = shared.workspace.WorkspaceManager.workspaceFolders?.[0];
  if (folder) {
    return folder.uri.endsWith("/") ? folder.uri : `${folder.uri}/`;
  }
  return TEST_WORKSPACE_ROOT;
}

/**
 * Convert a document URI under the project root into a synthetic project path,
 * e.g. file:///root/sales/ordering.domain -> sales/ordering.domain, and
 * file:///root/shop/get_order.api -> shop/get_order.api.
 */
export function projectPathFromUri(
  uri: string,
  rootUri: string
): string | undefined {
  if (!uri.startsWith(rootUri)) {
    return undefined;
  }
  const path = decodeURIComponent(uri.slice(rootUri.length));
  return path.endsWith(".domain") || path.endsWith(".api") ? path : undefined;
}

function readBoundaryDirectories(rootUri: string): BoundaryDirectory[] | undefined {
  if (!rootUri.startsWith("file:")) {
    return undefined;
  }
  const rootPath = URI.parse(rootUri).fsPath;
  const configPath = resolve(rootPath, "domain.config.json");
  if (!existsSync(configPath)) {
    return undefined;
  }
  try {
    const config = JSON.parse(readFileSync(configPath, "utf8")) as {
      boundaries?: Record<string, string>;
    };
    if (!config.boundaries) {
      return undefined;
    }
    return Object.entries(config.boundaries).map(([name, directory]) => {
      const absolute = resolve(rootPath, directory);
      const rel = relative(rootPath, absolute).split(sep).join("/");
      const normalized = posix.normalize(rel).replace(/^\.\//, "").replace(/\/$/, "");
      if (normalized.startsWith("../") || normalized === ".." || normalized === "") {
        throw new Error(`Invalid boundary directory for '${name}': ${directory}`);
      }
      return { name, prefix: `${normalized}/` };
    });
  } catch (error) {
    throw new Error(
      `Failed to read workspace boundary config ${configPath}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

function getLayout(shared: LangiumSharedCoreServices): Layout {
  const rootUri = getWorkspaceRootUri(shared);
  const cached = layoutCache.get(shared);
  if (cached?.rootUri === rootUri) {
    return cached;
  }
  const layout: Layout = { rootUri, boundaries: readBoundaryDirectories(rootUri) };
  layoutCache.set(shared, layout);
  return layout;
}

/**
 * Map a document URI to the synthetic `<boundary>/<path-inside-boundary>.domain`
 * path used by the semantic analyzer. If the workspace contains a
 * domain.config.json, its boundary directories are applied; otherwise the first
 * path segment below the workspace root is the boundary (convenient in tests).
 */
export function projectPathForUri(
  shared: LangiumSharedCoreServices,
  uri: string
): string | undefined {
  const layout = getLayout(shared);
  const relativePath = projectPathFromUri(uri, layout.rootUri);
  if (!relativePath) {
    return undefined;
  }
  if (!layout.boundaries) {
    return relativePath;
  }
  for (const boundary of layout.boundaries) {
    if (relativePath.startsWith(boundary.prefix)) {
      return `${boundary.name}/${relativePath.slice(boundary.prefix.length)}`;
    }
  }
  return undefined;
}
