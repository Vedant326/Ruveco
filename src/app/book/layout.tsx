import { Suspense, type ReactNode } from "react";
import { CustomerShell } from "@/components/shells";
import { FullLoader } from "@/components/ui/misc";

// Suspense is required because the shell and pages read the URL.
export default function BookLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<FullLoader />}>
      <CustomerShell>{children}</CustomerShell>
    </Suspense>
  );
}
