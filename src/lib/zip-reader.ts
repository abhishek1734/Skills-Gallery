/**
 * Safe pure-TypeScript ZIP reader for importing skill bundles in the browser.
 * Supports STORE (0) and DEFLATE (8, via native DecompressionStream).
 *
 * Security checks:
 * - Blocks path traversal (..), absolute paths, backslashes, dotfiles, null bytes.
 * - Limits archive size, total uncompressed size (zip-bomb protection), and file count.
 * - Never executes any file contents.
 */

import {
  MAX_BINARY_FILE_BYTES,
  MAX_BUNDLE_FILES,
  MAX_TEXT_FILE_BYTES,
  MAX_TOTAL_IMPORT_BYTES,
  inferMimeType,
  isLikelyTextFile,
  uint8ToBase64,
  type SupportingFileItem,
} from "@/lib/skill-draft";
import { isAllowedSkillPath, sanitizeRelativePath } from "@/lib/skill-validator";

export interface ImportedSkillBundle {
  folderName: string | null;
  skillMd: string;
  includeYaml: boolean;
  supportingFiles: SupportingFileItem[];
  skippedFiles: string[];
}

function findEocdOffset(bytes: Uint8Array): number {
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      return i;
    }
  }
  return -1;
}

async function inflateRaw(compressed: Uint8Array, maxBytes: number): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error(
      "This browser cannot decompress deflated ZIP files. Upload an uncompressed ZIP or SKILL.md directly."
    );
  }
  const copy = compressed.buffer.slice(
    compressed.byteOffset,
    compressed.byteOffset + compressed.byteLength
  ) as ArrayBuffer;
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([copy]).stream().pipeThrough(ds);
  const reader = stream.getReader();

  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("ZIP expands beyond the allowed safety limit.");
      }
      chunks.push(value);
    }
  }

  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return out;
}

function stripCommonRootFolder(paths: string[]): {
  folderName: string | null;
  stripPrefix: string;
} {
  const nonEmpty = paths.filter(Boolean);
  if (nonEmpty.length === 0) return { folderName: null, stripPrefix: "" };

  const firstParts = nonEmpty.map((p) => {
    const idx = p.indexOf("/");
    return idx === -1 ? "" : p.slice(0, idx);
  });

  const candidate = firstParts[0];
  if (
    candidate &&
    firstParts.every((p) => p === candidate) &&
    !["references", "scripts", "assets", "agents"].includes(candidate.toLowerCase())
  ) {
    return { folderName: candidate, stripPrefix: `${candidate}/` };
  }

  return { folderName: null, stripPrefix: "" };
}

export async function readSkillZipBytes(
  buffer: ArrayBuffer
): Promise<ImportedSkillBundle> {
  if (buffer.byteLength > MAX_TOTAL_IMPORT_BYTES) {
    throw new Error(
      `ZIP file is too large (max ${(MAX_TOTAL_IMPORT_BYTES / (1024 * 1024)).toFixed(1)} MB).`
    );
  }

  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const eocdOffset = findEocdOffset(bytes);
  if (eocdOffset === -1) {
    throw new Error("Not a valid ZIP archive.");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  if (totalEntries === 0) {
    throw new Error("The ZIP archive is empty.");
  }
  if (totalEntries > MAX_BUNDLE_FILES * 3) {
    throw new Error(
      `Too many entries in ZIP (${totalEntries}). Limit is ${MAX_BUNDLE_FILES} skill files.`
    );
  }

  const decoder = new TextDecoder("utf-8", { fatal: false });
  interface RawZipEntry {
    rawName: string;
    method: number;
    compressedSize: number;
    uncompressedSize: number;
    localHeaderOffset: number;
  }

  const rawEntries: RawZipEntry[] = [];
  let ptr = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (ptr + 46 > bytes.length || view.getUint32(ptr, true) !== 0x02014b50) {
      throw new Error("ZIP central directory is corrupted.");
    }
    const method = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const uncompressedSize = view.getUint32(ptr + 24, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const rawName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    // Ignore macOS metadata and directories
    if (rawName.endsWith("/")) continue;
    if (rawName.includes("__MACOSX/") || rawName.endsWith(".DS_Store")) continue;

    // Reject dangerous paths immediately
    const norm = rawName.replace(/\\/g, "/");
    if (
      norm.startsWith("/") ||
      /^[a-zA-Z]:/.test(norm) ||
      norm.includes("\0") ||
      norm.split("/").some((seg) => seg === "..")
    ) {
      throw new Error(`Blocked unsafe path in ZIP: "${rawName}".`);
    }

    rawEntries.push({
      rawName: norm,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
  }

  if (rawEntries.length > MAX_BUNDLE_FILES) {
    throw new Error(
      `Too many files in ZIP (${rawEntries.length}). Maximum allowed is ${MAX_BUNDLE_FILES}.`
    );
  }

  const { folderName, stripPrefix } = stripCommonRootFolder(
    rawEntries.map((e) => e.rawName)
  );

  let skillMd: string | null = null;
  let includeYaml = false;
  let totalUncompressed = 0;
  const supportingFiles: SupportingFileItem[] = [];
  const skippedFiles: string[] = [];

  for (const entry of rawEntries) {
    const relRaw = stripPrefix ? entry.rawName.slice(stripPrefix.length) : entry.rawName;
    const safePath = sanitizeRelativePath(relRaw);
    if (!safePath) {
      skippedFiles.push(entry.rawName);
      continue;
    }

    const allowed = isAllowedSkillPath(safePath);
    if (!allowed.ok) {
      skippedFiles.push(safePath);
      continue;
    }

    const lhPtr = entry.localHeaderOffset;
    if (lhPtr + 30 > bytes.length || view.getUint32(lhPtr, true) !== 0x04034b50) {
      throw new Error(`Corrupted file entry in ZIP: "${safePath}".`);
    }

    const localNameLen = view.getUint16(lhPtr + 26, true);
    const localExtraLen = view.getUint16(lhPtr + 28, true);
    const dataStart = lhPtr + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + entry.compressedSize;
    if (dataEnd > bytes.length) {
      throw new Error(`Truncated file data in ZIP: "${safePath}".`);
    }

    const maxEntry = safePath.startsWith("assets/")
      ? MAX_BINARY_FILE_BYTES
      : MAX_TEXT_FILE_BYTES;
    if (entry.uncompressedSize > maxEntry) {
      throw new Error(
        `"${safePath}" exceeds the per-file limit (${Math.round(maxEntry / 1000)} KB).`
      );
    }

    const compressedSlice = bytes.subarray(dataStart, dataEnd);
    let fileBytes: Uint8Array;
    if (entry.method === 0) {
      fileBytes = compressedSlice;
    } else if (entry.method === 8) {
      fileBytes = await inflateRaw(compressedSlice, maxEntry);
    } else {
      throw new Error(`Unsupported compression method in ZIP for "${safePath}".`);
    }

    totalUncompressed += fileBytes.byteLength;
    if (totalUncompressed > MAX_TOTAL_IMPORT_BYTES) {
      throw new Error("Total uncompressed ZIP size exceeds the safety limit.");
    }

    if (safePath === "SKILL.md") {
      skillMd = decoder.decode(fileBytes).replace(/\r\n/g, "\n");
      continue;
    }

    if (safePath === "agents/openai.yaml") {
      includeYaml = true;
      continue;
    }

    const isText = isLikelyTextFile(safePath, fileBytes);
    if (!isText && !safePath.startsWith("assets/")) {
      throw new Error(
        `Binary files are only allowed inside assets/ (found "${safePath}").`
      );
    }

    const mimeType = inferMimeType(safePath);
    if (isText) {
      supportingFiles.push({
        path: safePath,
        kind: "text",
        size: fileBytes.byteLength,
        mimeType,
        content: decoder.decode(fileBytes).replace(/\r\n/g, "\n"),
      });
    } else {
      supportingFiles.push({
        path: safePath,
        kind: "binary",
        size: fileBytes.byteLength,
        mimeType,
        dataBase64: uint8ToBase64(fileBytes),
      });
    }
  }

  if (!skillMd) {
    throw new Error(
      "No SKILL.md found. Add it to the top of your folder and upload again."
    );
  }

  return {
    folderName,
    skillMd,
    includeYaml,
    supportingFiles,
    skippedFiles,
  };
}
