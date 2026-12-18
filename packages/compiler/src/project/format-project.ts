import { EmptyFileSystem, URI } from "langium";
import { createDomainServices } from "../language/domain-module.js";
import type { LoadedProjectFile } from "./load-project.js";

export interface FormattedProjectFile {
  readonly file: LoadedProjectFile;
  readonly formatted: string;
  readonly changed: boolean;
}

interface TextPosition {
  readonly line: number;
  readonly character: number;
}

interface TextEdit {
  readonly range: {
    readonly start: TextPosition;
    readonly end: TextPosition;
  };
  readonly newText: string;
}

function offsetAt(text: string, position: TextPosition): number {
  let offset = 0;
  for (let line = 0; line < position.line; line++) {
    const next = text.indexOf("\n", offset);
    if (next === -1) {
      return text.length;
    }
    offset = next + 1;
  }
  return offset + position.character;
}

export function applyTextEdits(text: string, edits: readonly TextEdit[]): string {
  const sorted = [...edits].sort(
    (a, b) => offsetAt(text, b.range.start) - offsetAt(text, a.range.start)
  );
  let result = text;
  for (const edit of sorted) {
    const start = offsetAt(text, edit.range.start);
    const end = offsetAt(text, edit.range.end);
    result = result.slice(0, start) + edit.newText + result.slice(end);
  }
  return result;
}

export async function formatLoadedProject(
  files: readonly LoadedProjectFile[]
): Promise<FormattedProjectFile[]> {
  const { shared, domain } = createDomainServices(EmptyFileSystem);
  const documents = files.map(file =>
    shared.workspace.LangiumDocuments.createDocument(
      URI.parse(`file:///workspace/${file.projectPath}`),
      file.text
    )
  );
  await shared.workspace.DocumentBuilder.build(documents, { validation: false });

  const formatter = domain.lsp.Formatter;
  if (!formatter) {
    throw new Error("Langium formatter service is not available");
  }

  const results: FormattedProjectFile[] = [];
  for (let index = 0; index < files.length; index++) {
    const file = files[index];
    const document = documents[index];
    const edits = await formatter.formatDocument(document, {
      textDocument: { uri: document.uri.toString() },
      options: { tabSize: 2, insertSpaces: true },
    });
    const formatted = applyTextEdits(file.text, edits);
    results.push({ file, formatted, changed: formatted !== file.text });
  }
  return results;
}
