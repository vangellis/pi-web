import { closeSync, fstatSync, openSync, readSync } from "node:fs";

const MAX_HEAD_BYTES = 16 * 1024;
const MAX_DESCRIPTION_LENGTH = 500;
const MAX_COMMENT_LINES = 20;

function commentText(lines: readonly string[]): string {
  const cleaned = lines
    .map((line) => line
      .replace(/^\s*\/\*+/, "")
      .replace(/\*\/\s*$/, "")
      .replace(/^\s*\*+\s?/, "")
      .replace(/^\s*\/\/+\s?/, "")
      .trim())
    .filter((line) => line.length > 0 && !/^(@(ts-|param|returns?|example|see)|eslint-|prettier-|#!)/.test(line));
  return cleaned.join(" ").replace(/\s+/g, " ").trim();
}

function clipDescription(text: string): string | undefined {
  if (!text) return undefined;
  return text.length > MAX_DESCRIPTION_LENGTH
    ? `${text.slice(0, MAX_DESCRIPTION_LENGTH - 1).trimEnd()}…`
    : text;
}

/**
 * A standalone extension has no package.json, so its leading line or block
 * comment is the description shown in Settings › Plugins and extensions.
 */
export function extensionDescriptionFromSource(source: string): string | undefined {
  const lines = source.slice(0, MAX_HEAD_BYTES).split(/\r?\n/);
  let lineComments: string[] = [];
  let blockComments: string[] = [];
  let inBlock = false;

  const flushLineComments = () => {
    if (lineComments.length === 0) return undefined;
    const lines = lineComments.slice(0, MAX_COMMENT_LINES);
    lineComments = [];
    return clipDescription(commentText(lines));
  };
  const flushBlockComments = () => {
    if (blockComments.length === 0) return undefined;
    const lines = blockComments.slice(0, MAX_COMMENT_LINES);
    blockComments = [];
    return clipDescription(commentText(lines));
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (inBlock) {
      blockComments.push(line);
      if (trimmed.includes("*/")) {
        inBlock = false;
        const text = flushBlockComments();
        if (text) return text;
      }
      continue;
    }
    if (trimmed.startsWith("/*")) {
      const lineComment = flushLineComments();
      if (lineComment) return lineComment;
      inBlock = true;
      blockComments.push(line);
      if (trimmed.includes("*/")) {
        inBlock = false;
        const text = flushBlockComments();
        if (text) return text;
      }
      continue;
    }
    if (trimmed.startsWith("//")) {
      lineComments.push(line);
      continue;
    }
    const lineComment = flushLineComments();
    if (lineComment) return lineComment;
    if (trimmed.startsWith("export default")) break;
  }
  return flushLineComments() ?? (inBlock ? undefined : flushBlockComments());
}

export function readExtensionDescriptionFile(filePath: string): string | undefined {
  try {
    const fd = openSync(filePath, "r");
    try {
      const stats = fstatSync(fd);
      if (!stats.isFile() || stats.size <= 0) return undefined;
      const size = Math.min(MAX_HEAD_BYTES, stats.size);
      const buffer = Buffer.alloc(size);
      const bytes = readSync(fd, buffer, 0, size, 0);
      return extensionDescriptionFromSource(buffer.subarray(0, bytes).toString("utf8"));
    } finally {
      closeSync(fd);
    }
  } catch {
    return undefined;
  }
}
