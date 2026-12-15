import { Suspense } from "react";

import { AuditWorkbench } from "@/components/AuditWorkbench";

interface AuditPageProps {
  params: Promise<{ id: string }>;
}

async function AuditRouteLoader({ params }: AuditPageProps) {
  const { id } = await params;
  const decoded = decodeURIComponent(id);
  return <AuditWorkbench key={decoded} auditId={decoded} />;
}

export default function AuditPage({ params }: AuditPageProps) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-bg flex items-center justify-center font-mono text-[12px] text-mu">
          Loading audit workbench…
        </div>
      }
    >
      <AuditRouteLoader params={params} />
    </Suspense>
  );
}
