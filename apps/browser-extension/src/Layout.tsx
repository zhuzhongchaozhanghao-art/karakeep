import { useEffect, useState } from "react";
import { House, RefreshCw, Scan, Settings, X } from "lucide-react";
import { Navigate, Outlet, useNavigate } from "react-router-dom";

import { ErrorCallout } from "./components/ErrorCallout";
import {
  HeaderIconButton,
  PopupFooter,
  PopupHeader,
} from "./components/PopupHeader";
import Spinner from "./Spinner";
import { startElementClipOnTab } from "./utils/elementClipLauncher";
import { useExtT } from "./utils/i18n";
import usePluginSettings from "./utils/settings";
import { isHttpUrl } from "./utils/url";

export default function Layout() {
  const navigate = useNavigate();
  const { settings, isLoaded } = usePluginSettings();
  const { t } = useExtT();
  const [clipError, setClipError] = useState<string | null>(null);
  const [isLaunchingClip, setIsLaunchingClip] = useState(false);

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

  const handleStartElementClip = async () => {
    if (isLaunchingClip) return;
    setClipError(null);
    setIsLaunchingClip(true);
    try {
      const [activeTab] = await chrome.tabs.query({
        active: true,
        lastFocusedWindow: true,
      });
      let targetTab = activeTab;
      if (!targetTab?.url || !isHttpUrl(targetTab.url)) {
        const normalTabs = await chrome.tabs.query({
          active: true,
          windowType: "normal",
        });
        targetTab =
          normalTabs.find((tab) => tab.url && isHttpUrl(tab.url)) ?? targetTab;
      }
      await startElementClipOnTab(targetTab ?? {});
      window.close();
    } catch (e) {
      setClipError(
        e instanceof Error ? e.message : t("clip_element_start_failed"),
      );
    } finally {
      setIsLaunchingClip(false);
    }
  };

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
        <button
          type="button"
          onClick={handleStartElementClip}
          disabled={isLaunchingClip}
          title={t("clip_element_tooltip")}
          aria-label={t("clip_element_tooltip")}
          className="mr-1 inline-flex h-[26px] items-center gap-1 rounded-[5px] border border-[var(--kk-accent-border)] bg-[var(--kk-accent-soft)] px-2 text-[11px] font-medium text-[#c7d2fe] transition-colors hover:bg-[var(--kk-accent)] hover:text-white disabled:opacity-50"
        >
          <Scan className="size-3" />
          <span>{t("clip_element")}</span>
        </button>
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
        {clipError && (
          <div className="mb-2.5">
            <ErrorCallout title={t("clip_element_start_failed")}>
              {clipError}
            </ErrorCallout>
          </div>
        )}
        <Outlet />
      </div>

      <PopupFooter
        left={`${host} · ${t("connected")}`}
        right={t("press_esc_close")}
      />
    </div>
  );
}
