import SidebarItem from "@/components/shared/sidebar/SidebarItem";
import SidebarVersion from "@/components/shared/sidebar/SidebarVersion";
import { useTranslation } from "@/lib/i18n/server";
import { ArrowLeft } from "lucide-react";

import serverConfig from "@karakeep/shared/config";

import type { SectionNavGroup } from "./SectionNav";

/** The desktop sidebar of settings and admin: back-to-app, then the groups. */
export default async function SectionSidebar({
  groups,
}: {
  groups: SectionNavGroup[];
}) {
  // oxlint-disable-next-line rules-of-hooks
  const { t } = await useTranslation();

  return (
    <aside className="flex h-full w-full flex-col overflow-hidden bg-[var(--kk-s0)]">
      <div className="sidebar-scrollbar flex flex-1 flex-col gap-4 overflow-y-auto px-2 py-2.5">
        <ul className="text-[12.5px]">
          <SidebarItem
            logo={<ArrowLeft className="size-3.5" />}
            name={t("settings.back_to_app")}
            path="/dashboard/bookmarks"
          />
        </ul>
        {groups.map((group, index) => (
          <div key={group.label ?? index} className="space-y-1">
            {group.label && (
              <h2 className="px-2 text-[11px] font-semibold text-[var(--kk-text-3)]">
                {group.label}
              </h2>
            )}
            <ul className="space-y-0.5 text-[12.5px]">
              {group.items.map((item) => (
                <SidebarItem
                  key={item.path}
                  logo={item.icon}
                  name={item.name}
                  path={item.path}
                  matchSubPaths
                />
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-[var(--kk-border-sub)] px-2.5 py-1.5">
        <SidebarVersion
          serverVersion={serverConfig.serverVersion}
          changeLogVersion={serverConfig.changelogVersion}
        />
      </div>
    </aside>
  );
}
