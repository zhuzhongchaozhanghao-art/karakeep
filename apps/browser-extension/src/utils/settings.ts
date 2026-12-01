import React from "react";
import { z } from "zod";

export const DEFAULT_BADGE_CACHE_EXPIRE_MS = 60 * 60 * 1000; // 1 hour
export const DEFAULT_SHOW_COUNT_BADGE = false;

const zSettingsSchema = z.object({
  apiKey: z.string(),
  apiKeyId: z.string().optional(),
  address: z.string().optional().default("https://cloud.karakeep.com"),
  theme: z.enum(["light", "dark", "system"]).optional().default("dark"),
  language: z.enum(["zh", "en"]).optional().default("zh"),
  showCountBadge: z.boolean().default(DEFAULT_SHOW_COUNT_BADGE),
  useBadgeCache: z.boolean().default(true),
  badgeCacheExpireMs: z.number().min(0).default(DEFAULT_BADGE_CACHE_EXPIRE_MS),
  customHeaders: z.record(z.string(), z.string()).optional().default({}),
  useSingleFile: z.boolean().default(false),
  singleFileIncludeImages: z.boolean().default(true),
  autoSave: z.boolean().default(true),
});

const DEFAULT_SETTINGS: Settings = {
  apiKey: "",
  address: "https://cloud.karakeep.com",
  theme: "dark",
  language: "zh",
  showCountBadge: DEFAULT_SHOW_COUNT_BADGE,
  useBadgeCache: true,
  badgeCacheExpireMs: DEFAULT_BADGE_CACHE_EXPIRE_MS,
  customHeaders: {},
  useSingleFile: false,
  singleFileIncludeImages: true,
  autoSave: true,
};

export type Settings = z.infer<typeof zSettingsSchema>;

const STORAGE =
  typeof chrome !== "undefined" ? chrome.storage?.sync : undefined;

export default function usePluginSettings() {
  const [settings, setSettingsInternal] =
    React.useState<Settings>(DEFAULT_SETTINGS);

  const [isInit, setIsInit] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    if (!isInit) {
      getPluginSettings()
        .then((loaded) => {
          if (active) {
            setSettingsInternal(loaded);
            setIsInit(true);
          }
        })
        .catch(() => {
          if (active) {
            setSettingsInternal(DEFAULT_SETTINGS);
            setIsInit(true);
          }
        });
    }
    const onChange = (
      changes: Record<string, chrome.storage.StorageChange>,
    ) => {
      if (changes.settings === undefined) {
        return;
      }
      const parsedSettings = zSettingsSchema.safeParse(
        changes.settings.newValue,
      );
      if (parsedSettings.success) {
        setSettingsInternal(parsedSettings.data);
      }
    };
    STORAGE?.onChanged?.addListener(onChange);
    return () => {
      active = false;
      STORAGE?.onChanged?.removeListener(onChange);
    };
  }, []);

  const setSettings = async (s: (_: Settings) => Settings) => {
    const newVal = s(settings);
    setSettingsInternal(newVal);
    await STORAGE?.set({ settings: newVal });
  };

  return { settings, setSettings, isLoaded: isInit };
}

export async function getPluginSettings() {
  if (!STORAGE) {
    return DEFAULT_SETTINGS;
  }
  try {
    const parsedSettings = zSettingsSchema.safeParse(
      (await STORAGE.get("settings")).settings,
    );
    if (parsedSettings.success) {
      return parsedSettings.data;
    }
    return DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function subscribeToSettingsChanges(
  callback: (settings: Settings) => void,
) {
  STORAGE?.onChanged?.addListener((changes) => {
    if (changes.settings === undefined) {
      return;
    }
    const parsedSettings = zSettingsSchema.safeParse(changes.settings.newValue);
    if (parsedSettings.success) {
      callback(parsedSettings.data);
    } else {
      callback(DEFAULT_SETTINGS);
    }
  });
}
