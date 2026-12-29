import type { Metadata } from "next";
import { FadeIn } from "@/components/FadeIn";
import { PageShell } from "@/components/PageShell";
import { SkillCreatorClient } from "@/components/SkillCreatorClient";

export const metadata: Metadata = {
  title: "Create a skill — Skills Gallery",
  description:
    "Describe a reusable AI skill in plain language, refine it, validate it, and download a ready-to-install ZIP for Claude Code, Codex, and Cursor.",
};

export default function CreateSkillPage() {
  return (
    <PageShell activePage="create">
      <FadeIn>
        <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
          <h1 className="text-[24px] font-medium tracking-tight text-foreground sm:text-[26px]">
            Create a skill
          </h1>
          <p className="mt-1.5 max-w-[66ch] text-[14.5px] leading-relaxed text-muted">
            Describe what you want in plain language. We&apos;ll ask a few quick
            questions, generate a validated skill bundle, and let you copy or
            download it as a ZIP.
          </p>

          <div className="mt-7">
            <SkillCreatorClient />
          </div>
        </div>
      </FadeIn>
    </PageShell>
  );
}
