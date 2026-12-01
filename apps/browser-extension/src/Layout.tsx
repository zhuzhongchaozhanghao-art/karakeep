import { useEffect } from "react";
import { House, RefreshCw, Settings, X } from "lucide-react";
import { Navigate, Outlet, useNavigate } from "react-router-dom";

import {
  HeaderIconButton,
  PopupFooter,
  PopupHeader,
} from "./components/PopupHeader";
import Spinner from "./Spinner";
import { useExtT } from "./utils/i18n";
import usePluginSettings from "./utils/settings";

export default function Layout() {
  const navigate = useNavigate();
  const { settings, isLoaded } = usePluginSettings();
  const { t } = useExtT();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const active = document.activeElement;
      if (
        active &&
        (active.tagName === "INPUT" || active.tagName === "TEXTAREA")
      ) {
        return;
      }
      window.close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (!isLoaded) {
    return (
      <div className="flex min-h-[160px] items-center justify-center py-8 text-[var(--kk-text-3)]">
        <Spinner className="size-5" />
      </div>
    );
  }

  if (!settings.apiKey || !settings.address) {
    return (
      <>
        <Navigate to="/signin" replace />
        <div className="flex min-h-[160px] items-center justify-center py-8 text-[var(--kk-text-3)]">
          <Spinner className="size-5" />
        </div>
      </>
    );
  }

  let host = settings.address.replace(/^https?:\/\//, "");
  try {
    host = new URL(settings.address).host;
  } catch {
    // Keep stripped fallback
  }

  return (
    <div className="flex flex-col bg-[var(--kk-s1)] text-[var(--kk-text-1)]">
      <PopupHeader connected>
        <a
          className="inline-flex size-[26px] items-center justify-center rounded-[5px] text-[var(--kk-text-2)] transition-colors hover:bg-[var(--kk-s3)] hover:text-[var(--kk-text-1)]"
          target="_blank"
          rel="noreferrer"
          href={`${settings.address}/dashboard/bookmarks`}
          aria-label={t("open_dashboard")}
          title={t("open_dashboard")}
        >
          <House className="size-3.5" />
        </a>
        {import.meta.env.DEV && (
          <HeaderIconButton label={t("reload")} onClick={() => navigate(0)}>
            <RefreshCw className="size-3.5" />
          </HeaderIconButton>
        )}
        <HeaderIconButton
          label={t("settings")}
          onClick={() => navigate("/options", { state: { canGoBack: true } })}
        >
          <Settings className="size-3.5" />
        </HeaderIconButton>
        <HeaderIconButton label={t("close")} onClick={() => window.close()}>
          <X className="size-3.5" />
        </HeaderIconButton>
      </PopupHeader>

      <div className="p-3">
        <Outlet />
      </div>

      <PopupFooter
        left={`${host} · ${t("connected")}`}
        right={t("press_esc_close")}
      />
    </div>
  );
}
