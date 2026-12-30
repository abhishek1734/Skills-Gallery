"use client";

import {
  FileCode2,
  FileText,
  Image as ImageIcon,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useRef, useState } from "react";
import {
  MAX_BINARY_FILE_BYTES,
  MAX_BUNDLE_FILES,
  MAX_TEXT_FILE_BYTES,
  buildSafeSupportingPath,
  formatBytes,
  inferMimeType,
  isLikelyTextFile,
  uint8ToBase64,
  type SupportingFileItem,
  type SupportingFolder,
} from "@/lib/skill-draft";

interface SupportingFilesManagerProps {
  files: SupportingFileItem[];
  onChange: (next: SupportingFileItem[]) => void;
  onSelectPreview?: (path: string) => void;
}

const FOLDERS: Array<{ id: SupportingFolder; label: string; hint: string }> = [
  { id: "references", label: "references/", hint: "Docs, guides, schemas" },
  { id: "scripts", label: "scripts/", hint: "Python / shell helpers" },
  { id: "assets", label: "assets/", hint: "Templates, images, data" },
];

export function SupportingFilesManager({
  files,
  onChange,
  onSelectPreview,
}: SupportingFilesManagerProps) {
  const [folder, setFolder] = useState<SupportingFolder>("references");
  const [newName, setNewName] = useState("");
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const remainingSlots = Math.max(0, MAX_BUNDLE_FILES - 2 - files.length); // reserve room for SKILL.md + optional yaml
  const hasScripts = files.some((f) => f.path.startsWith("scripts/"));

  function handleCreate() {
    setInlineError(null);
    if (remainingSlots <= 0) {
      setInlineError(`Maximum supporting files reached (keep bundles under ${MAX_BUNDLE_FILES} total files).`);
      return;
    }
    const raw = newName.trim();
    if (!raw) {
      setInlineError("Enter a filename (e.g., guide.md or helper.py).");
      return;
    }
    const safePath = buildSafeSupportingPath(folder, raw);
    if (!safePath) {
      setInlineError("Invalid filename. Use letters, digits, dots, underscores, or hyphens (no .. or dotfiles).");
      return;
    }
    if (files.some((f) => f.path === safePath)) {
      setInlineError(`"${safePath}" already exists.`);
      return;
    }

    const defaultContent =
      folder === "scripts"
        ? safePath.endsWith(".py")
          ? '#!/usr/bin/env python3\n"""Helper script for this skill."""\n\nimport sys\n\ndef main() -> None:\n    print("Ready")\n\nif __name__ == "__main__":\n    main()\n'
          : '#!/usr/bin/env bash\nset -euo pipefail\necho "Ready"\n'
        : `# ${safePath.split("/").pop()}\n\nAdd concise details here.\n`;

    const item: SupportingFileItem = {
      path: safePath,
      kind: "text",
      size: new TextEncoder().encode(defaultContent).byteLength,
      mimeType: inferMimeType(safePath),
      source: "created",
      content: defaultContent,
    };

    onChange([...files, item]);
    setNewName("");
    onSelectPreview?.(safePath);
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    setInlineError(null);
    const selected = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (selected.length === 0) return;

    if (selected.length > remainingSlots) {
      setInlineError(`You can add up to ${remainingSlots} more file${remainingSlots === 1 ? "" : "s"}.`);
      return;
    }

    const additions: SupportingFileItem[] = [];
    for (const file of selected) {
      const safePath = buildSafeSupportingPath(folder, file.name);
      if (!safePath) {
        setInlineError(`Skipped unsafe filename "${file.name}".`);
        return;
      }
      if (
        files.some((f) => f.path === safePath) ||
        additions.some((f) => f.path === safePath)
      ) {
        setInlineError(`"${safePath}" already exists. Rename it before uploading.`);
        return;
      }

      const buf = new Uint8Array(await file.arrayBuffer());
      const isText = isLikelyTextFile(safePath, buf);

      if (!isText && folder !== "assets") {
        setInlineError(
          `"${file.name}" looks binary. Select assets/ before uploading binary files.`
        );
        return;
      }

      const maxBytes = isText ? MAX_TEXT_FILE_BYTES : MAX_BINARY_FILE_BYTES;
      if (buf.byteLength > maxBytes) {
        setInlineError(
          `"${file.name}" is too large (${formatBytes(buf.byteLength)}). Limit is ${formatBytes(maxBytes)}.`
        );
        return;
      }

      const mimeType = file.type || inferMimeType(safePath);
      if (isText) {
        const content = new TextDecoder("utf-8", { fatal: false })
          .decode(buf)
          .replace(/\r\n/g, "\n");
        additions.push({
          path: safePath,
          kind: "text",
          size: buf.byteLength,
          mimeType,
          source: "uploaded",
          content,
        });
      } else {
        additions.push({
          path: safePath,
          kind: "binary",
          size: buf.byteLength,
          mimeType,
          source: "uploaded",
          dataBase64: uint8ToBase64(buf),
        });
      }
    }

    onChange([...files, ...additions]);
    if (additions[0]) onSelectPreview?.(additions[0].path);
  }

  function startRename(item: SupportingFileItem) {
    setInlineError(null);
    setRenamingPath(item.path);
    const slash = item.path.indexOf("/");
    setRenameValue(slash === -1 ? item.path : item.path.slice(slash + 1));
  }

  function commitRename(oldPath: string) {
    setInlineError(null);
    const slash = oldPath.indexOf("/");
    const targetFolder = (slash === -1 ? "references" : oldPath.slice(0, slash)) as SupportingFolder;
    const nextPath = buildSafeSupportingPath(targetFolder, renameValue);
    if (!nextPath) {
      setInlineError("Invalid filename. Use letters, digits, dots, underscores, or hyphens.");
      return;
    }
    if (nextPath !== oldPath && files.some((f) => f.path === nextPath)) {
      setInlineError(`"${nextPath}" already exists.`);
      return;
    }
    onChange(
      files.map((f) =>
        f.path === oldPath
          ? { ...f, path: nextPath, mimeType: inferMimeType(nextPath) }
          : f
      )
    );
    setRenamingPath(null);
    setRenameValue("");
    onSelectPreview?.(nextPath);
  }

  function handleDelete(path: string) {
    setInlineError(null);
    onChange(files.filter((f) => f.path !== path));
    if (renamingPath === path) setRenamingPath(null);
  }

  return (
    <div className="space-y-3 rounded-[14px] border border-border bg-surface/35 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-[13.5px] font-medium text-foreground">
            Supporting files{" "}
            <span className="font-normal text-muted">(Optional)</span>
          </p>
          <p className="text-[12px] text-muted">
            Add files in <code className="font-mono">references/</code>,{" "}
            <code className="font-mono">scripts/</code>, or{" "}
            <code className="font-mono">assets/</code>. Included in preview, ZIP, and submission.
          </p>
        </div>
        <span className="font-mono text-[11.5px] text-muted">
          {files.length} added · {remainingSlots} left
        </span>
      </div>

      {/* Folder picker + create / upload controls */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <select
          aria-label="Target folder"
          value={folder}
          onChange={(e) => setFolder(e.target.value as SupportingFolder)}
          className="h-9 rounded-[9px] border border-border bg-background px-2.5 font-mono text-[12.5px] text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {FOLDERS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={newName}
          onChange={(e) => {
            setNewName(e.target.value);
            if (inlineError) setInlineError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleCreate();
            }
          }}
          placeholder={
            folder === "scripts"
              ? "e.g., check.py"
              : folder === "assets"
                ? "e.g., template.txt"
                : "e.g., checklist.md"
          }
          aria-label="New supporting file name"
          className="h-9 flex-1 rounded-[9px] border border-border bg-background px-3 font-mono text-[12.5px] text-foreground placeholder:text-muted/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        />

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCreate}
            className="btn-secondary pressable inline-flex h-9 shrink-0 items-center gap-1.5 px-3 text-[12.5px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <Plus size={13} aria-hidden="true" />
            <span>Create</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => void handleUpload(e)}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="btn-secondary pressable inline-flex h-9 shrink-0 items-center gap-1.5 px-3 text-[12.5px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <Upload size={13} aria-hidden="true" />
            <span>Upload</span>
          </button>
        </div>
      </div>

      {inlineError && (
        <p role="alert" className="text-[12.5px] text-red-600 dark:text-red-400">
          {inlineError}
        </p>
      )}

      {hasScripts && (
        <div className="flex items-start gap-2 rounded-[10px] border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-800 dark:text-amber-300">
          <ShieldAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            For safety, script files won&apos;t run automatically. An admin will read the code before approving your skill.
          </span>
        </div>
      )}

      {files.some((f) => f.source === "uploaded" || f.kind === "binary") && (
        <p className="text-[12px] text-muted">
          Uploaded files aren&apos;t kept in the draft and will need to be re-added if you leave and come back.
        </p>
      )}

      {files.length === 0 ? (
        <p className="rounded-[10px] border border-dashed border-border px-3 py-2.5 text-[12.5px] text-muted">
          No supporting files yet. Create or upload one above if your skill needs extra docs, scripts, or assets.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {files.map((item) => {
            const isRenaming = renamingPath === item.path;
            const Icon = item.path.startsWith("scripts/")
              ? FileCode2
              : item.kind === "binary"
                ? ImageIcon
                : FileText;
            return (
              <li
                key={item.path}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border bg-background px-3 py-2 text-[12.5px]"
              >
                {isRenaming ? (
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <input
                      type="text"
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitRename(item.path);
                        } else if (e.key === "Escape") {
                          setRenamingPath(null);
                        }
                      }}
                      aria-label={`Rename ${item.path}`}
                      autoFocus
                      className="h-7 min-w-0 flex-1 rounded-[7px] border border-border bg-surface px-2 font-mono text-[12px] text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    />
                    <button
                      type="button"
                      onClick={() => commitRename(item.path)}
                      className="rounded-[7px] bg-foreground px-2.5 py-1 text-[11.5px] font-medium text-background"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenamingPath(null)}
                      aria-label="Cancel rename"
                      className="rounded-[7px] p-1 text-muted hover:text-foreground"
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onSelectPreview?.(item.path)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      <Icon size={13} className="shrink-0 text-muted" aria-hidden="true" />
                      <span className="truncate font-mono text-foreground">{item.path}</span>
                      <span className="shrink-0 font-mono text-[11px] text-muted">
                        {formatBytes(item.size)}
                        {item.kind === "binary" ? " · binary" : ""}
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => startRename(item)}
                        aria-label={`Rename ${item.path}`}
                        className="rounded-[7px] p-1.5 text-muted hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        <Pencil size={12.5} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(item.path)}
                        aria-label={`Delete ${item.path}`}
                        className="rounded-[7px] p-1.5 text-muted hover:bg-red-500/10 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        <Trash2 size={12.5} aria-hidden="true" />
                      </button>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
