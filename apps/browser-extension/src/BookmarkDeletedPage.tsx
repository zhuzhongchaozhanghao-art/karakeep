import { Trash2 } from "lucide-react";

import { useExtT } from "./utils/i18n";

export default function BookmarkDeletedPage() {
  const { t } = useExtT();

  return (
    <div className="flex flex-col items-center gap-2.5 py-6 text-center">
      <div className="grid size-9 place-items-center rounded-lg border border-[var(--kk-border)] bg-[var(--kk-s2)]">
        <Trash2 className="size-4 text-[var(--kk-text-2)]" />
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-sm font-semibold text-[var(--kk-text-1)]">
          {t("bookmark_deleted_title")}
        </p>
        <p className="text-xs text-[var(--kk-text-3)]">
          {t("bookmark_deleted_desc")}
        </p>
      </div>
    </div>
  );
}
