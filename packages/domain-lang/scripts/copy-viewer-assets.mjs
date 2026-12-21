import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const source = join(packageRoot, "src", "core", "api");
const destination = join(packageRoot, "dist", "core", "api");

mkdirSync(destination, { recursive: true });
for (const file of ["architecture-viewer-client.js", "architecture-viewer-client.css"]) {
  copyFileSync(join(source, file), join(destination, file));
}
