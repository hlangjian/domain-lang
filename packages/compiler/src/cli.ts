#!/usr/bin/env node
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { generateTypeScript } from "./generators/typescript.js";
import { loadProject } from "./project/load-project.js";
import { formatLoadedProject } from "./project/format-project.js";
import type { SpikeDiagnostic } from "./language/project-analysis.js";
import { loadGenerator, validateGeneratorFiles } from "./codegen/load-generator.js";
import type { GeneratedFile } from "./codegen-sdk.js";

interface CliIO {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

const defaultIO: CliIO = {
  stdout: text => process.stdout.write(text + "\n"),
  stderr: text => process.stderr.write(text + "\n"),
};

function formatDiagnostic(diagnostic: SpikeDiagnostic): string {
  const position = diagnostic.range
    ? `${diagnostic.file}:${diagnostic.range.start.line + 1}:${diagnostic.range.start.character + 1}`
    : diagnostic.file;
  return `${position}: ${diagnostic.code}: ${diagnostic.message}`;
}

function printDiagnostics(diagnostics: SpikeDiagnostic[], io: CliIO): void {
  for (const diagnostic of diagnostics) {
    io.stderr(formatDiagnostic(diagnostic));
  }
}

function usage(): string {
  return [
    "Usage:",
    "  domain-lang check --config domain.config.json [--json]",
    "  domain-lang fmt --config domain.config.json [--check] [--json]",
    "  domain-lang gen --config domain.config.json --out generated [--target typescript] [--json]",
    "  domain-lang gen --config domain.config.json --out generated --generator my-generator.ts [--json]",
  ].join("\n");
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
        config: { type: "string", default: "domain.config.json" },
        out: { type: "string" },
        target: { type: "string", default: "typescript" },
        generator: { type: "string" },
        json: { type: "boolean", default: false },
        check: { type: "boolean", default: false },
      },
    });
  } catch (error) {
    io.stderr(error instanceof Error ? error.message : String(error));
    io.stderr(usage());
    return 2;
  }

  const config = parsed.positionals.length === 0 ? String(parsed.values.config) : "domain.config.json";
  const json = Boolean(parsed.values.json);
  let project;
  try {
    project = await loadProject(config);
  } catch (error) {
    io.stderr(error instanceof Error ? error.message : String(error));
    return 2;
  }

  if (command === "check") {
    if (json) {
      io.stdout(JSON.stringify({
        ok: project.diagnostics.length === 0,
        diagnostics: project.diagnostics.map(d => ({
          code: d.code,
          severity: d.severity,
          message: d.message,
          file: d.file,
          range: d.range,
        })),
        summary: { errors: project.diagnostics.length },
      }, null, 2));
    } else if (project.diagnostics.length === 0) {
      io.stdout(`OK: ${project.files.length} domain files`);
    } else {
      printDiagnostics(project.diagnostics, io);
    }
    return project.diagnostics.length === 0 ? 0 : 1;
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
    if (project.diagnostics.length > 0) {
      if (json) {
        io.stdout(JSON.stringify({ ok: false, diagnostics: project.diagnostics }, null, 2));
      } else {
        printDiagnostics(project.diagnostics, io);
      }
      return 1;
    }

    let files: GeneratedFile[];
    let generatorName = target;
    if (generatorPath) {
      try {
        const generator = await loadGenerator(generatorPath);
        const context = {
          configPath: project.configPath,
          rootDir: project.rootDir,
        };
        files = validateGeneratorFiles(
          await generator.generate(project.analysis, context)
        );
        generatorName = generator.name;
      } catch (error) {
        io.stderr(error instanceof Error ? error.message : String(error));
        return 2;
      }
    } else {
      files = generateTypeScript(project.analysis);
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

  if (command === "fmt") {
    const syntaxErrors = project.diagnostics.filter(diagnostic => diagnostic.code.startsWith("DSL1"));
    if (syntaxErrors.length > 0) {
      if (json) {
        io.stdout(JSON.stringify({ ok: false, diagnostics: syntaxErrors }, null, 2));
      } else {
        printDiagnostics(syntaxErrors, io);
      }
      return 1;
    }

    const formatted = await formatLoadedProject(project.files);
    const changed = formatted.filter(entry => entry.changed);
    const check = Boolean(parsed.values.check);

    if (!check) {
      for (const entry of changed) {
        writeFileSync(entry.file.realPath, entry.formatted, "utf8");
      }
    }

    if (json) {
      io.stdout(JSON.stringify({
        ok: check ? changed.length === 0 : true,
        check,
        changed: changed.map(entry => entry.file.realPath),
        totalFiles: formatted.length,
      }, null, 2));
    } else if (check) {
      if (changed.length === 0) {
        io.stdout(`Formatting OK: ${formatted.length} domain files`);
      } else {
        for (const entry of changed) {
          io.stdout(`Needs formatting: ${entry.file.realPath}`);
        }
      }
    } else {
      io.stdout(`Formatted ${changed.length} of ${formatted.length} domain files`);
    }
    return check && changed.length > 0 ? 1 : 0;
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
