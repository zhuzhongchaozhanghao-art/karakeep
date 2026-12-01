import { useTranslation } from "@/lib/i18n/server";
import { TFunction } from "i18next";

import serverConfig from "@karakeep/shared/config";

import SidebarItem from "./SidebarItem";
import SidebarVersion from "./SidebarVersion";
import { TSidebarItem } from "./TSidebarItem";

export default async function Sidebar({
  items,
  extraSections,
}: {
  items: (t: TFunction) => TSidebarItem[];
  extraSections?: React.ReactNode;
}) {
  // oxlint-disable-next-line rules-of-hooks
  const { t } = await useTranslation();

  return (
    <aside className="flex h-full w-full flex-col overflow-hidden bg-[var(--kk-s0)]">
      <div className="sidebar-scrollbar flex flex-1 flex-col gap-3.5 overflow-y-auto px-1.5 py-2">
        <div>
          <p className="px-2 pb-1 text-[11px] font-semibold text-[var(--kk-text-3)]">
            {t("workbench.library")}
          </p>
          <ul className="space-y-0.5 text-[12.5px]">
            {items(t).map((item) => (
              <SidebarItem
                key={item.name}
                logo={item.icon}
                name={item.name}
                path={item.path}
              />
            ))}
          </ul>
        </div>
        {extraSections}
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
