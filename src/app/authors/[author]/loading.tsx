import { PageShell } from "@/components/PageShell";
import { AuthorSkeleton } from "@/components/Skeletons";

export default function AuthorLoading() {
  return (
    <PageShell activePage="detail">
      <AuthorSkeleton />
    </PageShell>
  );
}
