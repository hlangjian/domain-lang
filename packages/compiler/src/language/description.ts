const KEYWORD = "@description";

function isHorizontalSpace(ch: string | undefined): boolean {
  return ch === " " || ch === "\t";
}

/**
 * Custom Chevrotain token matcher for @description.
 *
 * Valid forms:
 *   @description some inline markdown
 *   @description {
 *     multiline markdown
 *   }
 *
 * A block closes on a line whose indentation equals the annotation's
 * indentation and whose remaining text is `}` plus optional whitespace.
 * Any other non-empty line before the close must be indented more deeply.
 */
export function matchDescriptionToken(
  text: string,
  offset: number
): ([string] & { payload?: unknown }) | null {
  if (!text.startsWith(KEYWORD, offset)) {
    return null;
  }

  const afterKeyword = offset + KEYWORD.length;
  const next = text[afterKeyword];
  if (next !== undefined && !isHorizontalSpace(next) && next !== "\r" && next !== "\n") {
    return null;
  }

  const lineStart = text.lastIndexOf("\n", offset - 1) + 1;
  const indent = text.slice(lineStart, offset);
  if (!/^[\t ]*$/.test(indent)) {
    return null;
  }

  let firstLineEnd = text.indexOf("\n", afterKeyword);
  if (firstLineEnd === -1) {
    firstLineEnd = text.length;
  }
  let firstLineContentEnd = firstLineEnd;
  if (firstLineContentEnd > afterKeyword && text[firstLineContentEnd - 1] === "\r") {
    firstLineContentEnd--;
  }

  const firstLineRest = text.slice(afterKeyword, firstLineContentEnd);
  if (firstLineRest.trim().length === 0) {
    return null;
  }

  // Block form: the opening brace is the only non-whitespace content on the first line.
  if (/^[ \t]*\{[ \t]*$/.test(firstLineRest)) {
    if (firstLineEnd >= text.length) {
      return null;
    }
    let lineStartPos = firstLineEnd + 1;
    while (lineStartPos <= text.length) {
      const nextNewline = text.indexOf("\n", lineStartPos);
      const rawLineEnd = nextNewline === -1 ? text.length : nextNewline;
      let line = text.slice(lineStartPos, rawLineEnd);
      if (line.endsWith("\r")) {
        line = line.slice(0, -1);
      }

      if (line.startsWith(indent)) {
        const remainder = line.slice(indent.length);
        if (/^\}[ \t]*$/.test(remainder)) {
          const endOffset = lineStartPos + indent.length + 1;
          return [text.slice(offset, endOffset)];
        }
      }

      if (line.trim().length > 0) {
        const leading = line.match(/^[\t ]*/)?.[0] ?? "";
        if (leading.length <= indent.length) {
          return null;
        }
      }

      if (nextNewline === -1) {
        break;
      }
      lineStartPos = nextNewline + 1;
    }
    return null;
  }

  // Single-line form: everything up to the end of this line is content.
  return [text.slice(offset, firstLineContentEnd)];
}

export interface DescriptionValue {
  readonly block: boolean;
  readonly text: string;
}

/**
 * Converts the raw DESCRIPTION token (including `@description`) into the
 * normalized description string that belongs in the semantic model.
 */
export function decodeDescription(raw: string): DescriptionValue {
  if (!raw.startsWith(KEYWORD)) {
    throw new Error(`Not a description token: ${JSON.stringify(raw.slice(0, 40))}`);
  }

  const firstLineEnd = raw.indexOf("\n");
  const firstLine = firstLineEnd === -1 ? raw : raw.slice(0, firstLineEnd);
  const firstLineRest = firstLine.slice(KEYWORD.length).replace(/\r$/, "");

  if (!/^[ \t]*\{[ \t]*$/.test(firstLineRest)) {
    return { block: false, text: firstLineRest.trim() };
  }

  const closingLineStart = raw.lastIndexOf("\n");
  if (firstLineEnd === -1 || closingLineStart <= firstLineEnd) {
    throw new Error("Malformed description block");
  }

  const rawBody = raw.slice(firstLineEnd + 1, closingLineStart);
  const lines = rawBody.split(/\r?\n/);
  const nonBlankLines = lines.filter(line => line.trim().length > 0);
  const commonIndent = nonBlankLines.reduce((min, line) => {
    const leading = line.match(/^[\t ]*/)?.[0].length ?? 0;
    return Math.min(min, leading);
  }, Number.POSITIVE_INFINITY);

  const dedented = lines.map(line => line.slice(Math.min(commonIndent, line.length)));
  while (dedented.length > 0 && dedented[0].trim() === "") {
    dedented.shift();
  }
  while (dedented.length > 0 && dedented[dedented.length - 1].trim() === "") {
    dedented.pop();
  }

  return { block: true, text: dedented.join("\n") };
}
