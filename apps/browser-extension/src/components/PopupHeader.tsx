import { ArrowLeft, Bookmark } from "lucide-react";

import { cn } from "../utils/css";
import { useExtT } from "../utils/i18n";
import { Button } from "./ui/button";

export function PopupHeader({
  title,
  onBack,
  connected = false,
  children,
}: {
  title?: string;
  onBack?: () => void;
  connected?: boolean;
  children?: React.ReactNode;
}) {
  const { t } = useExtT();

  return (
    <header className="flex h-[42px] min-h-[42px] shrink-0 items-center justify-between border-b border-[var(--kk-border-sub)] bg-[var(--kk-s0)] px-2.5">
      <div className="flex min-w-0 items-center gap-2 text-[12.5px] font-semibold text-[var(--kk-text-1)]">
        {onBack ? (
          <Button
            variant="ghost"
            size="icon"
            className="size-[26px] rounded-[5px] text-[var(--kk-text-2)] hover:bg-[var(--kk-s3)] hover:text-[var(--kk-text-1)]"
            onClick={onBack}
            aria-label={t("back")}
            title={t("back")}
          >
            <ArrowLeft className="size-3.5" />
          </Button>
        ) : (
          <span className="grid size-5 shrink-0 place-items-center rounded-[5px] border border-[var(--kk-border-strong)] bg-gradient-to-b from-[#2a2a32] to-[#1c1c21] text-[#ededef]">
            <Bookmark className="size-3" strokeWidth={2.2} />
          </span>
        )}
        <span className="truncate">{title ?? t("brand")}</span>
        {!title && connected && (
          <span
            className="ml-0.5 size-1.5 shrink-0 rounded-full bg-emerald-400"
            title={t("connected_service")}
          />
        )}
      </div>
      <div className="flex shrink-0 items-center gap-0.5">{children}</div>
    </header>
  );
}

export function HeaderIconButton({
  label,
  className,
  ...props
}: React.ComponentProps<typeof Button> & { label: string }) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn(
        "size-[26px] rounded-[5px] text-[var(--kk-text-2)] hover:bg-[var(--kk-s3)] hover:text-[var(--kk-text-1)]",
        className,
      )}
      aria-label={label}
      title={label}
      {...props}
    />
  );
}

export function PopupFooter({
  left,
  right,
}: {
  left: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <footer className="flex h-[30px] min-h-[30px] shrink-0 items-center justify-between border-t border-[var(--kk-border-sub)] bg-[var(--kk-s0)] px-3 text-[10.5px] text-[var(--kk-text-3)]">
      <span className="min-w-0 truncate">{left}</span>
      {right && <span className="shrink-0 pl-2">{right}</span>}
    </footer>
  );
}
