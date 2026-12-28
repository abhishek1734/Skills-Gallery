"use client";

import { Sparkles, Terminal } from "lucide-react";
import { useState } from "react";

interface SkillInstallationProps {
  command: string;
  prompt: string;
}

export function SkillInstallation({ command, prompt }: SkillInstallationProps) {
  const [tab, setTab] = useState<"command" | "prompt">("command");

  return (
    <section aria-labelledby="installation-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id="installation-heading"
          className="text-[12px] font-semibold tracking-[0.08em] text-muted uppercase"
        >
          Installation
        </h2>

        <div
          role="tablist"
          aria-label="Installation method"
          className="inline-flex items-center gap-0.5 rounded-[10px] border border-border bg-surface p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "command"}
            onClick={() => setTab("command")}
            className={`pressable inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1 text-[12.5px] font-medium transition-colors ${
              tab === "command"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted hover:text-foreground"
            }`}
          >
            <Terminal size={12.5} strokeWidth={1.85} aria-hidden="true" />
            <span>Command</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === "prompt"}
            onClick={() => setTab("prompt")}
            className={`pressable inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1 text-[12.5px] font-medium transition-colors ${
              tab === "prompt"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted hover:text-foreground"
            }`}
          >
            <Sparkles size={12.5} strokeWidth={1.85} aria-hidden="true" />
            <span>Prompt</span>
          </button>
        </div>
      </div>

      <div className="group relative flex items-center rounded-[10px] border border-border bg-surface px-4 py-3">
        <div className="min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {tab === "command" ? (
            <code className="font-mono text-[13px] whitespace-nowrap text-foreground">
              <span className="mr-2 select-none text-muted">$</span>
              {command}
            </code>
          ) : (
            <p className="text-[13.5px] leading-relaxed text-foreground/90">
              {prompt}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
