import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";

import {
  HeaderIconButton,
  PopupFooter,
  PopupHeader,
} from "./components/PopupHeader";
import { Switch } from "./components/ui/switch";
import Spinner from "./Spinner";
import { cn } from "./utils/css";
import { useExtT } from "./utils/i18n";
import {
  hasHostPermission,
  removeHostPermission,
  requestHostPermission,
} from "./utils/permissions";
import usePluginSettings, {
  DEFAULT_BADGE_CACHE_EXPIRE_MS,
} from "./utils/settings";
import { useTheme } from "./utils/ThemeProvider";
import { useTRPC } from "./utils/trpc";

export default function OptionsPage() {
  const api = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { settings, setSettings } = usePluginSettings();
  const { setTheme, theme } = useTheme();
  const { t, lang } = useExtT();

  const [hostPermissionGranted, setHostPermissionGranted] = useState(false);
  useEffect(() => {
    let cancelled = false;
    hasHostPermission().then((granted) => {
      if (!cancelled) setHostPermissionGranted(granted);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const clientSideCrawlingEnabled =
    settings.useSingleFile && hostPermissionGranted;

  const onToggleClientSideCrawling = async (checked: boolean) => {
    if (checked) {
      const granted = await requestHostPermission();
      if (!granted) {
        return;
      }
      setHostPermissionGranted(true);
      await setSettings((s) => ({ ...s, useSingleFile: true }));
    } else {
      await setSettings((s) => ({ ...s, useSingleFile: false }));
      await removeHostPermission();
      setHostPermissionGranted(false);
    }
  };

  const { data: whoami, error: whoAmIError } = useQuery(
    api.users.whoami.queryOptions(undefined, {
      enabled: settings.address != "",
    }),
  );

  const { mutate: deleteKey } = useMutation(
    api.apiKeys.revoke.mutationOptions(),
  );

  const invalidateWhoami = () => {
    queryClient.refetchQueries(api.users.whoami.queryFilter());
  };

  useEffect(() => {
    invalidateWhoami();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  let accountLabel: React.ReactNode;
  if (whoAmIError) {
    if (whoAmIError.data?.code == "UNAUTHORIZED") {
      accountLabel = t("not_signed_in");
    } else {
      accountLabel = (
        <span className="text-red-400">
          {t("something_went_wrong")}: {whoAmIError.message}
        </span>
      );
    }
  } else if (whoami) {
    accountLabel = whoami.email;
  } else {
    accountLabel = <Spinner className="size-3.5 text-[var(--kk-text-3)]" />;
  }

  const onBack = () => {
    if ((location.state as { canGoBack?: boolean } | null)?.canGoBack) {
      navigate(-1);
    } else {
      navigate("/");
    }
  };

  const onLogout = () => {
    if (settings.apiKeyId) {
      deleteKey({ id: settings.apiKeyId });
    }
    setSettings((s) => ({ ...s, apiKey: "", apiKeyId: undefined }));
    invalidateWhoami();
    navigate("/signin");
  };

  const themeOptions = [
    { value: "light", label: t("theme_light") },
    { value: "dark", label: t("theme_dark") },
    { value: "system", label: t("theme_system") },
  ] as const;

  return (
    <div className="flex flex-col bg-[var(--kk-s1)] text-[var(--kk-text-1)]">
      <PopupHeader
        title={t("settings")}
        onBack={location.key !== "default" ? onBack : undefined}
      >
        <HeaderIconButton label={t("close")} onClick={() => window.close()}>
          <X className="size-3.5" />
        </HeaderIconButton>
      </PopupHeader>

      <div className="flex flex-col gap-3 p-3">
        <SettingsSection title={t("account_and_server")}>
          <div className="flex items-center justify-between gap-2.5 px-2.5 py-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="grid size-7 shrink-0 place-items-center rounded-[6px] border border-[var(--kk-border)] bg-[var(--kk-s3)] text-[11px] font-semibold uppercase text-[var(--kk-text-1)]">
                {whoami?.email?.[0] ?? "?"}
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-[var(--kk-text-1)]">
                  {accountLabel}
                </div>
                <div className="truncate font-mono text-[10.5px] text-[var(--kk-text-3)]">
                  {settings.address}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded-[5px] border border-[var(--kk-border)] bg-[var(--kk-s3)] px-2 text-[11px] font-medium text-[var(--kk-text-1)] transition-colors hover:border-[var(--kk-border-strong)] hover:bg-[var(--kk-s4)]"
            >
              {t("sign_out")}
            </button>
          </div>
        </SettingsSection>

        <SettingsSection title={t("saving_behavior")}>
          <SettingsRow
            label={t("auto_save_on_open")}
            description={t("auto_save_on_open_desc")}
          >
            <Switch
              checked={settings.autoSave}
              onCheckedChange={(checked) =>
                setSettings((s) => ({ ...s, autoSave: checked }))
              }
            />
          </SettingsRow>
          <SettingsRow
            label={t("client_side_crawling")}
            description={t("client_side_crawling_desc")}
          >
            <Switch
              checked={clientSideCrawlingEnabled}
              onCheckedChange={onToggleClientSideCrawling}
            />
          </SettingsRow>
          {clientSideCrawlingEnabled && (
            <SettingsRow
              label={t("include_images")}
              description={t("include_images_desc")}
              inset
            >
              <Switch
                checked={settings.singleFileIncludeImages}
                onCheckedChange={(checked) =>
                  setSettings((s) => ({
                    ...s,
                    singleFileIncludeImages: checked,
                  }))
                }
              />
            </SettingsRow>
          )}
        </SettingsSection>

        <SettingsSection title={t("toolbar_badge")}>
          <SettingsRow
            label={t("show_badge")}
            description={t("show_badge_desc")}
          >
            <Switch
              checked={settings.showCountBadge}
              onCheckedChange={(checked) =>
                setSettings((s) => ({ ...s, showCountBadge: checked }))
              }
            />
          </SettingsRow>
          {settings.showCountBadge && (
            <SettingsRow
              label={t("cache_badge")}
              description={t("cache_badge_desc")}
            >
              <Switch
                checked={settings.useBadgeCache}
                onCheckedChange={(checked) =>
                  setSettings((s) => ({ ...s, useBadgeCache: checked }))
                }
              />
            </SettingsRow>
          )}
          {settings.showCountBadge && settings.useBadgeCache && (
            <SettingsRow label={t("cache_duration")} inset>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={Math.round(settings.badgeCacheExpireMs / 1000)}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      badgeCacheExpireMs:
                        parseInt(e.target.value, 10) * 1000 ||
                        DEFAULT_BADGE_CACHE_EXPIRE_MS,
                    }))
                  }
                  className="w-16 rounded-[5px] border border-[var(--kk-border-sub)] bg-[var(--kk-s1)] px-2 py-1 text-right font-mono text-xs text-[var(--kk-text-1)] outline-none focus:border-[var(--kk-border-strong)]"
                />
                <span className="text-[11px] text-[var(--kk-text-3)]">
                  {t("seconds")}
                </span>
              </div>
            </SettingsRow>
          )}
        </SettingsSection>

        <SettingsSection title={t("appearance_and_lang")}>
          <SettingsRow label={t("theme")}>
            <div
              role="group"
              aria-label={t("theme")}
              className="grid w-[166px] grid-cols-3 gap-0.5 rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s1)] p-0.5"
            >
              {themeOptions.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={theme === value}
                  onClick={() => setTheme(value)}
                  className={cn(
                    "h-6 rounded-[4px] text-[11px] transition-colors",
                    theme === value
                      ? "bg-[var(--kk-s3)] font-medium text-[var(--kk-text-1)]"
                      : "text-[var(--kk-text-3)] hover:text-[var(--kk-text-2)]",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </SettingsRow>
          <SettingsRow label={t("language")}>
            <div
              role="group"
              aria-label={t("language")}
              className="grid w-[132px] grid-cols-2 gap-0.5 rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s1)] p-0.5"
            >
              {(["zh", "en"] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  aria-pressed={lang === code}
                  onClick={() =>
                    setSettings((s) => ({ ...s, language: code }))
                  }
                  className={cn(
                    "h-6 rounded-[4px] text-[11px] transition-colors",
                    lang === code
                      ? "bg-[var(--kk-s3)] font-medium text-[var(--kk-text-1)]"
                      : "text-[var(--kk-text-3)] hover:text-[var(--kk-text-2)]",
                  )}
                >
                  {code === "zh" ? t("lang_zh") : t("lang_en")}
                </button>
              ))}
            </div>
          </SettingsRow>
        </SettingsSection>
      </div>

      <PopupFooter
        left={t("settings_auto_saved")}
        right={lang === "zh" ? t("lang_zh") : t("lang_en")}
      />
    </div>
  );
}

function SettingsSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1.5">
      <h2 className="text-[11px] font-semibold text-[var(--kk-text-3)]">
        {title}
      </h2>
      <div className="flex flex-col divide-y divide-[var(--kk-border-sub)] overflow-hidden rounded-[7px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)]">
        {children}
      </div>
    </section>
  );
}

function SettingsRow({
  label,
  description,
  inset,
  children,
}: {
  label: React.ReactNode;
  description?: string;
  inset?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 px-2.5 py-2",
        inset && "bg-white/[0.015] pl-5",
      )}
    >
      <div className="flex min-w-0 flex-col">
        <span className="text-xs font-medium text-[var(--kk-text-1)]">
          {label}
        </span>
        {description && (
          <span className="mt-0.5 text-[10.5px] leading-snug text-[var(--kk-text-3)]">
            {description}
          </span>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}
