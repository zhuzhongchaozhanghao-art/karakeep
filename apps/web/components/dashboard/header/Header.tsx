import { redirect } from "next/navigation";
import GlobalActions from "@/components/dashboard/GlobalActions";
import ProfileOptions from "@/components/dashboard/header/ProfileOptions";
import WorkbenchHeaderLeft from "@/components/dashboard/header/WorkbenchHeaderLeft";
import { SearchInput } from "@/components/dashboard/search/SearchInput";
import { getServerAuthSession } from "@/server/auth";

export default async function Header() {
  const session = await getServerAuthSession();
  if (!session) {
    redirect("/");
  }

  return (
    <header className="z-30 flex h-11 min-h-11 w-full shrink-0 items-center justify-between gap-2 border-b border-[var(--kk-border-sub)] bg-[var(--kk-s0)] px-2.5">
      <WorkbenchHeaderLeft />
      <div className="mx-auto flex min-w-0 max-w-[480px] flex-1 items-center">
        <SearchInput className="w-full" />
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <GlobalActions />
        <ProfileOptions />
      </div>
    </header>
  );
}
