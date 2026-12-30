import type { Metadata } from "next";
import { FadeIn } from "@/components/FadeIn";
import { PageShell } from "@/components/PageShell";
import { SubmissionGuidelines } from "@/components/SubmissionGuidelines";
import { SubmitSkillForm } from "@/components/SubmitSkillForm";

export const metadata: Metadata = {
  title: "Submit a skill — Skills Gallery",
  description: "Share a reusable AI skill for review and publication.",
};

export default function SubmitPage() {
  return (
    <PageShell activePage="submit">
      <FadeIn>
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
          <SubmitSkillForm />
          <SubmissionGuidelines />
        </div>
      </FadeIn>
    </PageShell>
  );
}
