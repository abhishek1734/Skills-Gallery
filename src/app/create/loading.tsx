import { PageShell } from "@/components/PageShell";
import { CreateSkeleton } from "@/components/Skeletons";

export default function CreateLoading() {
  return (
    <PageShell activePage="create">
      <CreateSkeleton />
    </PageShell>
  );
}
