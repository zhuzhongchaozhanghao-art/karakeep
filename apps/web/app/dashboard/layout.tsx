import { redirect } from "next/navigation";
import AllLists from "@/components/dashboard/sidebar/AllLists";
import MobileSidebar from "@/components/shared/sidebar/MobileSidebar";
import Sidebar from "@/components/shared/sidebar/Sidebar";
import SidebarLayout from "@/components/shared/sidebar/SidebarLayout";
import { Separator } from "@/components/ui/separator";
import { ReaderSettingsProvider } from "@/lib/readerSettings";
import { UserSettingsContextProvider } from "@/lib/userSettings";
import { api } from "@/server/api/client";
import { getServerAuthSession } from "@/server/auth";
import { TRPCError } from "@trpc/server";
import { TFunction } from "i18next";
import {
  Archive,
  ClipboardList,
  Highlighter,
  Home,
  Network,
  Rss,
  Search,
  Star,
  Tag,
} from "lucide-react";

import { PluginManager, PluginType } from "@karakeep/shared/plugins";
import { tryCatch } from "@karakeep/shared/tryCatch";

export default async function Dashboard({
  children,
  modal,
}: Readonly<{
  children: React.ReactNode;
  modal: React.ReactNode;
}>) {
  const session = await getServerAuthSession();
  if (!session) {
    redirect("/");
  }

  const [lists, userSettings] = await Promise.all([
    tryCatch(api.lists.list()),
    tryCatch(api.users.settings()),
  ]);

  if (userSettings.error) {
    if (userSettings.error instanceof TRPCError) {
      if (
        userSettings.error.code === "NOT_FOUND" ||
        userSettings.error.code === "UNAUTHORIZED"
      ) {
        redirect("/logout");
      }
    }
    throw userSettings.error;
  }

  if (lists.error) {
    throw lists.error;
  }

  const items = (t: TFunction) =>
    [
      {
        name: t("common.home"),
        icon: <Home className="size-3.5 shrink-0" strokeWidth={1.8} />,
        path: "/dashboard/bookmarks",
      },
      {
        name: t("lists.favourites"),
        icon: (
          <Star
            className="size-3.5 shrink-0 text-amber-400"
            strokeWidth={1.8}
          />
        ),
        path: "/dashboard/favourites",
      },
      {
        name: t("common.highlights"),
        icon: (
          <Highlighter
            className="size-3.5 shrink-0 text-orange-400"
            strokeWidth={1.8}
          />
        ),
        path: "/dashboard/highlights",
      },
      {
        name: t("common.archive"),
        icon: <Archive className="size-3.5 shrink-0" strokeWidth={1.8} />,
        path: "/dashboard/archive",
      },
      PluginManager.isRegistered(PluginType.Search)
        ? [
            {
              name: t("common.search"),
              icon: (
                <Search
                  className="size-3.5 shrink-0 text-sky-400"
                  strokeWidth={1.8}
                />
              ),
              path: "/dashboard/search",
            },
          ]
        : [],
      {
        name: t("common.tags"),
        icon: <Tag className="size-3.5 shrink-0" strokeWidth={1.8} />,
        path: "/dashboard/tags",
      },
      {
        name: t("graph.title"),
        icon: <Network className="size-3.5 shrink-0" strokeWidth={1.8} />,
        path: "/dashboard/graph",
      },
      {
        name: t("settings.feeds.rss_subscriptions"),
        icon: (
          <Rss className="size-3.5 shrink-0 text-sky-400" strokeWidth={1.8} />
        ),
        path: "/settings/feeds",
      },
    ].flat();

  const mobileSidebar = (t: TFunction) => [
    ...items(t),
    {
      name: t("lists.all_lists"),
      icon: <ClipboardList className="size-3.5 shrink-0" strokeWidth={1.8} />,
      path: "/dashboard/lists",
    },
  ];

  return (
    <UserSettingsContextProvider userSettings={userSettings.data}>
      <ReaderSettingsProvider>
        <SidebarLayout
          enableInspector={true}
          sidebar={
            <Sidebar
              items={items}
              extraSections={
                <>
                  <Separator className="bg-[var(--kk-border-sub)]" />
                  <AllLists initialData={lists.data} />
                </>
              }
            />
          }
          mobileSidebar={<MobileSidebar items={mobileSidebar} />}
          modal={modal}
        >
          {children}
        </SidebarLayout>
      </ReaderSettingsProvider>
    </UserSettingsContextProvider>
  );
}
