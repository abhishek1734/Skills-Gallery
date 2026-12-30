"use client";

import {
  CheckCircle2,
  ChevronDown,
  FileCode2,
  FileText,
  FolderTree,
  Image as ImageIcon,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";

const SAMPLE_SKILL_MD = `---
name: focused-pr-reviewer
description: Reviews pull request diffs for bugs, edge cases, and readability. Use when asked to review a PR or diff.
---

# Focused PR Reviewer

1. Summarize what the change does in 2 sentences.
2. Flag real bugs, security risks, or missing edge cases.
3. Suggest concise, actionable improvements.`;

export function SubmissionGuidelines() {
  const [open, setOpen] = useState(false);

  return (
    <section
      id="guidelines"
      aria-labelledby="guidelines-heading"
      className="mt-10 scroll-mt-20 border-t border-border pt-6"
    >
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-controls="guidelines-panel"
        className="flex w-full items-center justify-between gap-4 rounded-[12px] border border-border bg-surface/50 px-5 py-4 text-left transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <div>
          <h2
            id="guidelines-heading"
            className="text-[15.5px] font-semibold tracking-tight text-foreground"
          >
            Submission guidelines &amp; formats
          </h2>
          <p className="mt-0.5 text-[13px] text-muted">
            Accepted files, folder structure, size limits, and review rules.
          </p>
        </div>
        <ChevronDown
          size={18}
          className={`shrink-0 text-muted transition-transform duration-200 ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id="guidelines-panel"
          className="mt-4 space-y-6 rounded-[14px] border border-border bg-background p-5 sm:p-6"
        >
          {/* 1. Accepted formats & limits */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="space-y-1.5 rounded-[12px] bg-surface/60 p-4">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
                <FileText size={15} className="text-primary" aria-hidden="true" />
                <span>Skill upload formats</span>
              </div>
              <p className="text-[13px] leading-relaxed text-muted">
                Upload a single <code className="font-mono text-foreground">SKILL.md</code>{" "}
                (or <code className="font-mono">.md</code> /{" "}
                <code className="font-mono">.txt</code>), or a{" "}
                <code className="font-mono text-foreground">.zip</code> /{" "}
                <code className="font-mono text-foreground">.skill</code> bundle
                up to <strong className="font-medium text-foreground">4 MB</strong>{" "}
                total.
              </p>
            </div>

            <div className="space-y-1.5 rounded-[12px] bg-surface/60 p-4">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
                <FileCode2 size={15} className="text-primary" aria-hidden="true" />
                <span>Supporting file limits</span>
              </div>
              <p className="text-[13px] leading-relaxed text-muted">
                Up to <strong className="font-medium text-foreground">16 files</strong>{" "}
                per skill. Text files max{" "}
                <strong className="font-medium text-foreground">120 KB</strong>{" "}
                each; binary assets inside{" "}
                <code className="font-mono">assets/</code> max{" "}
                <strong className="font-medium text-foreground">1.5 MB</strong>.
              </p>
            </div>

            <div className="space-y-1.5 rounded-[12px] bg-surface/60 p-4">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
                <ImageIcon size={15} className="text-primary" aria-hidden="true" />
                <span>Cover image</span>
              </div>
              <p className="text-[13px] leading-relaxed text-muted">
                Optional PNG, JPG, or WebP up to{" "}
                <strong className="font-medium text-foreground">2 MB</strong>.
                Recommended size:{" "}
                <strong className="font-medium text-foreground">
                  1600 × 1000 px
                </strong>{" "}
                (16:10 ratio) so cards don&apos;t crop.
              </p>
            </div>
          </div>

          {/* 2. Folder structure & SKILL.md example */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-[13.5px] font-semibold text-foreground">
                <FolderTree size={15} aria-hidden="true" />
                <span>Recommended folder structure</span>
              </div>
              <pre className="overflow-x-auto rounded-[10px] border border-border bg-surface p-4 font-mono text-[12.5px] leading-relaxed text-foreground">
{`my-skill/
├── SKILL.md              # Required at top level
├── references/           # Optional docs & checklists
│   └── guide.md
├── scripts/              # Optional helper scripts
│   └── check.py
└── assets/               # Optional images or PDFs
    └── preview.png`}
              </pre>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2 text-[13.5px] font-semibold text-foreground">
                <FileText size={15} aria-hidden="true" />
                <span>Minimal SKILL.md format</span>
              </div>
              <pre className="overflow-x-auto rounded-[10px] border border-border bg-surface p-4 font-mono text-[12px] leading-relaxed text-foreground">
                {SAMPLE_SKILL_MD}
              </pre>
            </div>
          </div>

          {/* 3. Field & safety checklist */}
          <div className="grid grid-cols-1 gap-5 border-t border-border pt-5 md:grid-cols-2">
            <div className="space-y-2.5">
              <h3 className="flex items-center gap-2 text-[13.5px] font-semibold text-foreground">
                <CheckCircle2
                  size={15}
                  className="text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <span>Quality guidelines</span>
              </h3>
              <ul className="space-y-1.5 text-[13px] leading-relaxed text-muted">
                <li>
                  <strong className="font-medium text-foreground">Title:</strong>{" "}
                  3–100 characters, clear and specific.
                </li>
                <li>
                  <strong className="font-medium text-foreground">
                    Short summary:
                  </strong>{" "}
                  10–300 characters explaining what it does and when to use it.
                </li>
                <li>
                  <strong className="font-medium text-foreground">
                    Instructions:
                  </strong>{" "}
                  At least 20 characters; write direct, actionable steps without
                  TODOs or placeholders.
                </li>
                <li>
                  <strong className="font-medium text-foreground">
                    Agents &amp; license:
                  </strong>{" "}
                  Only select agents you tested (or pick{" "}
                  <em>Not sure / untested</em>), and credit the original source
                  and license if sharing someone else&apos;s work.
                </li>
              </ul>
            </div>

            <div className="space-y-2.5">
              <h3 className="flex items-center gap-2 text-[13.5px] font-semibold text-foreground">
                <ShieldCheck
                  size={15}
                  className="text-primary"
                  aria-hidden="true"
                />
                <span>Safety &amp; review process</span>
              </h3>
              <ul className="space-y-1.5 text-[13px] leading-relaxed text-muted">
                <li>
                  Every submission stays{" "}
                  <strong className="font-medium text-foreground">
                    private until approved
                  </strong>{" "}
                  by an admin.
                </li>
                <li>
                  Script files are{" "}
                  <strong className="font-medium text-foreground">
                    never run automatically
                  </strong>
                  ; reviewers read the code before approving.
                </li>
                <li>
                  Do not include API keys, passwords, private tokens, or unsafe
                  file paths.
                </li>
                <li>
                  Limit: up to{" "}
                  <strong className="font-medium text-foreground">
                    5 submissions per 24 hours
                  </strong>{" "}
                  per account.
                </li>
              </ul>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
