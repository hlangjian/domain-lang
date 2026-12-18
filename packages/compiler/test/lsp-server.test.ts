import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { URI } from "langium";

interface JsonRpcMessage {
  jsonrpc?: string;
  id?: number | string;
  method?: string;
  params?: any;
  result?: any;
  error?: any;
}

class LspClient {
  private buffer = Buffer.alloc(0);
  private nextId = 1;
  private readonly pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  private readonly diagnosticWaiters = new Map<string, (diagnostics: any[]) => void>();
  private readonly stderr: string[] = [];

  constructor(private readonly child: ChildProcessWithoutNullStreams) {
    child.stdout.on("data", (chunk: Buffer) => this.onData(chunk));
    child.stderr.on("data", (chunk: Buffer) => this.stderr.push(chunk.toString("utf8")));
  }

  private onData(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (true) {
      const headerEnd = this.buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) break;
      const header = this.buffer.subarray(0, headerEnd).toString("ascii");
      const lengthMatch = /Content-Length: (\d+)/i.exec(header);
      if (!lengthMatch) throw new Error("Missing Content-Length in LSP header: " + header);
      const bodyLength = Number(lengthMatch[1]);
      const bodyStart = headerEnd + 4;
      if (this.buffer.length < bodyStart + bodyLength) break;
      const body = this.buffer.subarray(bodyStart, bodyStart + bodyLength).toString("utf8");
      this.buffer = this.buffer.subarray(bodyStart + bodyLength);
      this.handleMessage(JSON.parse(body) as JsonRpcMessage);
    }
  }

  private handleMessage(message: JsonRpcMessage): void {
    if (message.id !== undefined && message.method === undefined) {
      const pending = this.pending.get(Number(message.id));
      if (pending) {
        this.pending.delete(Number(message.id));
        if (message.error) {
          pending.reject(new Error(JSON.stringify(message.error)));
        } else {
          pending.resolve(message.result);
        }
      }
      return;
    }
    if (message.method === "textDocument/publishDiagnostics") {
      const handler = this.diagnosticWaiters.get(message.params.uri);
      if (handler) {
        this.diagnosticWaiters.delete(message.params.uri);
        handler(message.params.diagnostics ?? []);
      }
      return;
    }
    // Langium/VSCode clients sometimes ask for workspace configuration.
    if (message.id !== undefined && message.method === "workspace/configuration") {
      const count = message.params?.items?.length ?? 0;
      this.send({ jsonrpc: "2.0", id: message.id, result: Array.from({ length: count }, () => ({})) });
    }
  }

  send(message: JsonRpcMessage): void {
    const body = Buffer.from(JSON.stringify(message), "utf8");
    this.child.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
    this.child.stdin.write(body);
  }

  request(method: string, params: unknown): Promise<any> {
    const id = this.nextId++;
    return new Promise((resolvePromise, rejectPromise) => {
      this.pending.set(id, { resolve: resolvePromise, reject: rejectPromise });
      this.send({ jsonrpc: "2.0", id, method, params });
    });
  }

  notify(method: string, params: unknown): void {
    this.send({ jsonrpc: "2.0", method, params });
  }

  waitForDiagnostics(uri: string, timeoutMs = 15000): Promise<any[]> {
    return new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        this.diagnosticWaiters.delete(uri);
        rejectPromise(new Error(`Timed out waiting for diagnostics for ${uri}. stderr: ${this.stderr.join("")}`));
      }, timeoutMs);
      this.diagnosticWaiters.set(uri, diagnostics => {
        clearTimeout(timer);
        resolvePromise(diagnostics);
      });
    });
  }

  get stderrText(): string {
    return this.stderr.join("");
  }
}

const delay = (ms: number) => new Promise(resolvePromise => setTimeout(resolvePromise, ms));

describe("runnable Langium LSP server", () => {
  let child: ChildProcessWithoutNullStreams | undefined;

  afterEach(async () => {
    if (child && child.exitCode === null) {
      child.kill();
      await delay(100);
    }
    child = undefined;
  });

  it(
    "starts over stdio, initializes from a real workspace folder, publishes diagnostics and answers definition requests",
    async () => {
      child = spawn(process.execPath, ["--import", "tsx", "src/lsp-server.ts", "--stdio"], {
        cwd: process.cwd(),
        stdio: ["pipe", "pipe", "pipe"],
      });
      const client = new LspClient(child);
      const rootPath = resolve("examples/order-flow");
      const rootUri = URI.parse(pathToFileURL(rootPath).href).toString();
      const orderingPath = resolve(rootPath, "domain/sales/ordering.domain");
      const orderingUri = URI.parse(pathToFileURL(orderingPath).href).toString();
      const orderingText = readFileSync(orderingPath, "utf8");

      const initialize = await client.request("initialize", {
        processId: process.pid,
        rootUri,
        capabilities: {},
        workspaceFolders: [{ uri: rootUri, name: "order-flow-domain" }],
      });
      expect(initialize.capabilities.definitionProvider).toBe(true);
      expect(initialize.capabilities.referencesProvider).toBe(true);
      client.notify("initialized", {});

      client.notify("textDocument/didOpen", {
        textDocument: {
          uri: orderingUri,
          languageId: "domain",
          version: 1,
          text: orderingText,
        },
      });

      const diagnostics = await client.waitForDiagnostics(orderingUri);
      expect(diagnostics).toEqual([]);

      const referencedAt = orderingText.indexOf("Pricing.Money") + "Pricing.".length;
      const before = orderingText.slice(0, referencedAt);
      const lines = before.split("\n");
      const position = { line: lines.length - 1, character: lines[lines.length - 1].length };
      const definition = await client.request("textDocument/definition", {
        textDocument: { uri: orderingUri },
        position,
      });
      expect(definition.length).toBeGreaterThanOrEqual(1);
      expect(definition[0].targetUri).toContain("/domain/sales/pricing.domain");

      const shutdown = await client.request("shutdown", null);
      expect(shutdown).toBeNull();
      client.notify("exit", null);
      await delay(100);
      if (child.exitCode === null) {
        child.kill();
      }
    },
    30000
  );
});
