import { Suspense } from "react";
import ErrorFallback from "@/components/dashboard/ErrorFallback";
import Header from "@/components/dashboard/header/Header";
import DemoModeBanner from "@/components/DemoModeBanner";
import LoadingSpinner from "@/components/ui/spinner";
import ValidAccountCheck from "@/components/utils/ValidAccountCheck";
import { ErrorBoundary } from "react-error-boundary";

import serverConfig from "@karakeep/shared/config";

import WorkbenchShell from "./WorkbenchShell";

export default function SidebarLayout({
  children,
  mobileSidebar,
  sidebar,
  modal,
  enableInspector = false,
}: {
  children: React.ReactNode;
  mobileSidebar: React.ReactNode;
  sidebar: React.ReactNode;
  modal?: React.ReactNode;
  enableInspector?: boolean;
}) {
  return (
    <>
      <ValidAccountCheck />
      <WorkbenchShell
        header={<Header />}
        sidebar={sidebar}
        mobileSidebar={mobileSidebar}
        modal={modal}
        demoBanner={serverConfig.demoMode ? <DemoModeBanner /> : null}
        enableInspector={enableInspector}
      >
        <ErrorBoundary fallback={<ErrorFallback />}>
          <Suspense fallback={<LoadingSpinner />}>{children}</Suspense>
        </ErrorBoundary>
      </WorkbenchShell>
    </>
  );
}
