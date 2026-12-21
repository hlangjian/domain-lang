#!/usr/bin/env node
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  generateArchitectureReport,
  generateArchitectureViewer,
  generateOpenApi32,
  generateTypeScript,
  loadGenerator,
  loadSchemaProgram,
  validateGeneratorFiles,
  type GeneratedFile,
  type SpikeDiagnostic,
} from "./core/index.js";

interface CliIO {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

const defaultIO: CliIO = {
  stdout: text => process.stdout.write(text + "\n"),
  stderr: text => process.stderr.write(text + "\n"),
};

function usage(): string {
  return [
    "Usage:",
    "  domain-lang check --schema model.ts [--json]",
    "  domain-lang gen --schema model.ts --out generated [--target typescript] [--json]",
    "  domain-lang gen --schema model.ts --out generated --generator my-generator.ts [--json]",
    "  domain-lang openapi --schema model.ts --out openapi [--api-version 0.1.0] [--json]",
    "  domain-lang report --schema model.ts --out architecture [--json]",
    "  domain-lang view --schema model.ts --out architecture-viewer [--json]",
  ].join("\n");
}

function formatDiagnostic(diagnostic: SpikeDiagnostic): string {
  const position = diagnostic.range
    ? `${diagnostic.module}:${diagnostic.range.start.line + 1}:${diagnostic.range.start.character + 1}`
    : diagnostic.module;
  return `${position}: ${diagnostic.code}: ${diagnostic.message}`;
}

function printDiagnostics(diagnostics: SpikeDiagnostic[], io: CliIO): void {
  for (const diagnostic of diagnostics) {
    io.stderr(formatDiagnostic(diagnostic));
  }
}

export async function runCli(argv: string[], io: CliIO = defaultIO): Promise<number> {
  const [command, ...rest] = argv;
  if (!command || command === "--help" || command === "-h") {
    io.stdout(usage());
    return 0;
  }
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: rest,
      allowPositionals: false,
      options: {
        schema: { type: "string" },
        out: { type: "string" },
        target: { type: "string", default: "typescript" },
        generator: { type: "string" },
        "api-version": { type: "string" },
        json: { type: "boolean", default: false },
      },
    });
  } catch (error) {
    io.stderr(error instanceof Error ? error.message : String(error));
    io.stderr(usage());
    return 2;
  }
  const schemaPath = parsed.values.schema ? String(parsed.values.schema) : undefined;
  const json = Boolean(parsed.values.json);
  if (!schemaPath) {
    io.stderr("Missing required option --schema");
    io.stderr(usage());
    return 2;
  }

  let loaded;
  try {
    loaded = await loadSchemaProgram(schemaPath);
  } catch (error) {
    io.stderr(error instanceof Error ? error.message : String(error));
    return 2;
  }
  const analysis = loaded.analysis;
  const diagnostics = analysis.diagnostics;

  if (command === "check") {
    if (json) {
      io.stdout(JSON.stringify({
        ok: diagnostics.length === 0,
        diagnostics,
        summary: { errors: diagnostics.length, modules: analysis.modules.size },
      }, null, 2));
    } else if (diagnostics.length === 0) {
      io.stdout(`OK: ${analysis.modules.size} schema modules`);
    } else {
      printDiagnostics(diagnostics, io);
    }
    return diagnostics.length === 0 ? 0 : 1;
  }

  if (command === "gen") {
    const outDir = parsed.values.out ? String(parsed.values.out) : undefined;
    const target = String(parsed.values.target);
    const generatorPath = parsed.values.generator
      ? String(parsed.values.generator)
      : undefined;
    if (!outDir) {
      io.stderr("Missing required option --out");
      return 2;
    }
    if (!generatorPath && target !== "typescript") {
      io.stderr(`Unsupported generator target: ${target}`);
      return 2;
    }
    if (diagnostics.length > 0) {
      if (json) {
        io.stdout(JSON.stringify({ ok: false, diagnostics }, null, 2));
      } else {
        printDiagnostics(diagnostics, io);
      }
      return 1;
    }
    let files: GeneratedFile[];
    let generatorName = target;
    if (generatorPath) {
      try {
        const generator = await loadGenerator(generatorPath);
        files = validateGeneratorFiles(
          await generator.generate(analysis, {
            configPath: loaded.realPath,
            rootDir: loaded.rootDir,
          })
        );
        generatorName = generator.name;
      } catch (error) {
        io.stderr(error instanceof Error ? error.message : String(error));
        return 2;
      }
    } else {
      files = generateTypeScript(analysis);
    }
    const absoluteOut = resolve(outDir);
    rmSync(absoluteOut, { recursive: true, force: true });
    for (const file of files) {
      const destination = resolve(absoluteOut, file.path);
      if (!destination.startsWith(absoluteOut)) {
        throw new Error(`Generator attempted to write outside output directory: ${file.path}`);
      }
      mkdirSync(dirname(destination), { recursive: true });
      writeFileSync(destination, file.content, "utf8");
    }
    if (json) {
      io.stdout(JSON.stringify({
        ok: true,
        outDir: absoluteOut,
        target,
        generator: generatorName,
        files: files.map(file => ({ path: file.path, bytes: Buffer.byteLength(file.content) })),
      }, null, 2));
    } else {
      io.stdout(`Generated ${files.length} files with generator '${generatorName}' in ${absoluteOut}`);
    }
    return 0;
  }

  if (command === "openapi") {
    const outDir = parsed.values.out ? String(parsed.values.out) : undefined;
    if (!outDir) {
      io.stderr("Missing required option --out");
      return 2;
    }
    if (diagnostics.length > 0) {
      if (json) {
        io.stdout(JSON.stringify({ ok: false, diagnostics }, null, 2));
      } else {
        printDiagnostics(diagnostics, io);
      }
      return 1;
    }
    const apiVersion = parsed.values["api-version"]
      ? String(parsed.values["api-version"])
      : undefined;
    let files: GeneratedFile[];
    try {
      files = generateOpenApi32(analysis, { apiVersion });
    } catch (error) {
      io.stderr(error instanceof Error ? error.message : String(error));
      return 2;
    }
    if (files.length === 0) {
      io.stderr("No api declarations found in the schema");
      return 1;
    }
    const absoluteOut = resolve(outDir);
    rmSync(absoluteOut, { recursive: true, force: true });
    for (const file of files) {
      const destination = resolve(absoluteOut, file.path);
      if (!destination.startsWith(absoluteOut)) {
        throw new Error(`Generator attempted to write outside output directory: ${file.path}`);
      }
      mkdirSync(dirname(destination), { recursive: true });
      writeFileSync(destination, file.content, "utf8");
    }
    if (json) {
      io.stdout(JSON.stringify({
        ok: true,
        outDir: absoluteOut,
        generator: "openapi3.2",
        files: files.map(file => ({ path: file.path, bytes: Buffer.byteLength(file.content) })),
      }, null, 2));
    } else {
      io.stdout(`Generated ${files.length} OpenAPI 3.2 documents in ${absoluteOut}`);
    }
    return 0;
  }

  if (command === "report") {
    const outDir = parsed.values.out ? String(parsed.values.out) : undefined;
    if (!outDir) {
      io.stderr("Missing required option --out");
      return 2;
    }
    let generated;
    try {
      generated = generateArchitectureReport(analysis);
    } catch (error) {
      io.stderr(error instanceof Error ? error.message : String(error));
      return 2;
    }
    const absoluteOut = resolve(outDir);
    rmSync(absoluteOut, { recursive: true, force: true });
    for (const file of generated.files) {
      const destination = resolve(absoluteOut, file.path);
      if (!destination.startsWith(absoluteOut)) {
        throw new Error(`Generator attempted to write outside output directory: ${file.path}`);
      }
      mkdirSync(dirname(destination), { recursive: true });
      writeFileSync(destination, file.content, "utf8");
    }
    if (json) {
      io.stdout(JSON.stringify({
        ok: true,
        outDir: absoluteOut,
        generator: "architecture",
        files: generated.files.map(file => ({
          path: file.path,
          bytes: Buffer.byteLength(file.content),
        })),
        summary: generated.report.summary,
      }, null, 2));
    } else {
      io.stdout(
        `Generated architecture report in ${absoluteOut} (${generated.report.summary.diagnosticCount} diagnostics)`
      );
    }
    return 0;
  }

  if (command === "view") {
    const outDir = parsed.values.out ? String(parsed.values.out) : undefined;
    if (!outDir) {
      io.stderr("Missing required option --out");
      return 2;
    }
    let files: GeneratedFile[];
    try {
      const report = generateArchitectureReport(analysis).report;
      files = generateArchitectureViewer(report);
    } catch (error) {
      io.stderr(error instanceof Error ? error.message : String(error));
      return 2;
    }
    const absoluteOut = resolve(outDir);
    rmSync(absoluteOut, { recursive: true, force: true });
    for (const file of files) {
      const destination = resolve(absoluteOut, file.path);
      if (!destination.startsWith(absoluteOut)) {
        throw new Error(`Generator attempted to write outside output directory: ${file.path}`);
      }
      mkdirSync(dirname(destination), { recursive: true });
      writeFileSync(destination, file.content, "utf8");
    }
    if (json) {
      io.stdout(JSON.stringify({
        ok: true,
        outDir: absoluteOut,
        generator: "architecture-viewer",
        files: files.map(file => ({ path: file.path, bytes: Buffer.byteLength(file.content) })),
      }, null, 2));
    } else {
      io.stdout(`Generated architecture viewer in ${absoluteOut}`);
    }
    return 0;
  }

  io.stderr(`Unknown command: ${command}`);
  io.stderr(usage());
  return 2;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = await runCli(process.argv.slice(2));
}
