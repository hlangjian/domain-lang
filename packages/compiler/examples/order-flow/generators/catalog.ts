import type { DomainGenerator } from "../../../src/codegen-sdk.js";

const generator: DomainGenerator = {
  name: "catalog",
  generate(program) {
    const lines: string[] = ["# Order Flow domain catalog", ""];
    for (const module of [...program.modules.values()].sort((a, b) =>
      a.path.localeCompare(b.path)
    )) {
      lines.push(`## ${module.boundary}.${module.name}`, "");
      for (const declaration of module.ast.declarations) {
        lines.push(`- ${declaration.$type} \`${declaration.name}\``);
      }
      lines.push("");
    }
    for (const [boundary, symbols] of program.publicByBoundary) {
      const names = [...symbols]
        .filter(symbol => symbol.module.boundary === boundary)
        .map(symbol => symbol.name)
        .sort();
      lines.push(`## Public surface: ${boundary}`, "", ...names.map(name => `- \`${name}\``), "");
    }
    return [{ path: "catalog.md", content: lines.join("\n") }];
  },
};

export default generator;
