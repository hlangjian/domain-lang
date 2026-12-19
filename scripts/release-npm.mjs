#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Publish order is dependency order. pnpm pack rewrites workspace:* specs to
// exact versions, then npm publish handles OIDC/provenance per tarball.
const releaseOrder = [
  { directory: "packages/core", npmName: "domain-lang-core" },
  { directory: "packages/schema", npmName: "domain-lang-schema" },
  { directory: "packages/codegen", npmName: "domain-lang-codegen" },
  { directory: "packages/compiler", npmName: "domain-lang-cli" },
];

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const command = process.argv[2] ?? "help";
const flags = new Set(process.argv.slice(3));
const windows = process.platform === "win32";
const pnpmCommand = windows ? "pnpm.cmd" : "pnpm";
const npmCommand = windows ? "npm.cmd" : "npm";

function usage() {
  console.log([
    "Usage:",
    "  node scripts/release-npm.mjs pack",
    "  node scripts/release-npm.mjs publish [--provenance]",
    "",
    "publish packs and validates all four packages first, then deploys them",
    "sequentially in dependency order with npm publish.",
  ].join("\n"));
}

function quoteWindowsArgument(value) {
  if (value === "") {
    return '""';
  }
  return /[ \t"&|<>^()]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function run(commandName, args, options = {}) {
  console.log(`$ ${commandName} ${args.join(" ")}`);
  const result = windows
    // Node cannot spawn .cmd shims directly on Windows, so pass one quoted
    // command line to the shell instead of using shell:true with an args array.
    ? spawnSync(
        [commandName, ...args].map(quoteWindowsArgument).join(" "),
        {
          cwd: root,
          stdio: "inherit",
          shell: true,
          ...options,
        }
      )
    : spawnSync(commandName, args, {
        cwd: root,
        stdio: "inherit",
        ...options,
      });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function manifestFor(entry) {
  const manifest = JSON.parse(
    readFileSync(join(root, entry.directory, "package.json"), "utf8")
  );
  if (manifest.name !== entry.npmName) {
    throw new Error(
      `${entry.directory}/package.json is '${manifest.name}', expected '${entry.npmName}'`
    );
  }
  return manifest;
}

function readPackedManifest(tarball) {
  const result = spawnSync("tar", ["-xOf", tarball, "package/package.json"], {
    encoding: "utf8",
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`Unable to inspect packed manifest: ${tarball}`);
  }
  return JSON.parse(result.stdout);
}

function pack() {
  const entries = releaseOrder.map(entry => {
    const manifest = manifestFor(entry);
    return { ...entry, manifest, version: manifest.version };
  });
  const versions = new Set(entries.map(entry => entry.version));
  if (versions.size !== 1) {
    throw new Error(
      `All four packages must share one version, found: ${[...versions].join(", ")}`
    );
  }
  const [version] = versions;
  if (process.env.GITHUB_REF_NAME?.startsWith("v") && process.env.GITHUB_REF_NAME !== `v${version}`) {
    throw new Error(
      `Git tag ${process.env.GITHUB_REF_NAME} does not match package version v${version}`
    );
  }

  const outDir = join(root, "tmp", "npm-release");
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  for (const entry of entries) {
    if (!existsSync(join(root, entry.directory, "dist", "index.js"))) {
      throw new Error(`${entry.npmName} is not built: missing dist/index.js. Run pnpm build first.`);
    }
    run(pnpmCommand, ["pack", "--pack-destination", outDir], {
      cwd: join(root, entry.directory),
    });
    const tarball = join(outDir, `${entry.npmName}-${version}.tgz`);
    if (!existsSync(tarball)) {
      throw new Error(`Expected tarball was not created: ${tarball}`);
    }
    const packed = readPackedManifest(tarball);
    if (JSON.stringify(packed).includes("workspace:")) {
      throw new Error(`Packed ${entry.npmName} still contains a workspace: dependency`);
    }
    for (const section of ["dependencies", "peerDependencies", "optionalDependencies"]) {
      for (const [dependency, spec] of Object.entries(packed[section] ?? {})) {
        if (releaseOrder.some(item => item.npmName === dependency) && spec !== version) {
          throw new Error(
            `${entry.npmName} depends on ${dependency}@${spec}, expected exact version ${version}`
          );
        }
      }
    }
    entry.tarball = tarball;
    console.log(`Packed ${entry.npmName}@${version}: ${statSync(tarball).size} bytes`);
  }
  return { version, entries };
}

if (command === "pack") {
  pack();
} else if (command === "publish") {
  const { entries } = pack();
  for (const entry of entries) {
    const args = ["publish", entry.tarball, "--access", "public"];
    if (flags.has("--provenance")) {
      args.push("--provenance");
    }
    run(npmCommand, args);
  }
} else {
  usage();
  process.exitCode = command === "help" || command === "--help" || command === "-h" ? 0 : 2;
}
