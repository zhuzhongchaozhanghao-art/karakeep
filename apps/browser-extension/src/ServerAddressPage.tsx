import { useEffect, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { ErrorCallout } from "./components/ErrorCallout";
import { HeaderIconButton, PopupHeader } from "./components/PopupHeader";
import { useExtT } from "./utils/i18n";
import usePluginSettings from "./utils/settings";
import { isHttpUrl } from "./utils/url";

export default function ServerAddressPage() {
  const navigate = useNavigate();
  const { settings, setSettings } = usePluginSettings();
  const { t } = useExtT();

  const [error, setError] = useState("");
  const [serverAddress, setServerAddress] = useState(settings.address);

  useEffect(() => {
    setServerAddress(settings.address);
  }, [settings.address]);

  const [headers, setHeaders] = useState<{ key: string; value: string }[]>([]);
  const [newHeaderKey, setNewHeaderKey] = useState("");
  const [newHeaderValue, setNewHeaderValue] = useState("");

  useEffect(() => {
    setHeaders(
      Object.entries(settings.customHeaders || {}).map(([key, value]) => ({
        key,
        value,
      })),
    );
  }, [settings.customHeaders]);

  const handleAddHeader = () => {
    if (!newHeaderKey.trim() || !newHeaderValue.trim()) {
      return;
    }

    const existingIndex = headers.findIndex((h) => h.key === newHeaderKey);
    if (existingIndex >= 0) {
      const updatedHeaders = [...headers];
      updatedHeaders[existingIndex].value = newHeaderValue;
      setHeaders(updatedHeaders);
    } else {
      setHeaders([...headers, { key: newHeaderKey, value: newHeaderValue }]);
    }

    setNewHeaderKey("");
    setNewHeaderValue("");
  };

  const handleRemoveHeader = (index: number) => {
    setHeaders(headers.filter((_, i) => i !== index));
  };

  const handleSave = () => {
    const address = serverAddress.trim();
    if (address == "") {
      setError(t("server_address_required"));
      return;
    }

    if (!isHttpUrl(address)) {
      setError(t("server_address_http"));
      return;
    }

    const headersObject = headers.reduce(
      (acc, { key, value }) => {
        if (key.trim() && value.trim()) {
          acc[key] = value;
        }
        return acc;
      },
      {} as Record<string, string>,
    );

    setSettings((s) => ({
      ...s,
      address: address.replace(/\/$/, ""),
      customHeaders: headersObject,
    }));
    navigate(-1);
  };

  const handleCancel = () => {
    navigate(-1);
  };

  return (
    <div className="flex flex-col bg-[var(--kk-s1)] text-[var(--kk-text-1)]">
      <PopupHeader title={t("server_settings")} onBack={handleCancel}>
        <HeaderIconButton label={t("close")} onClick={() => window.close()}>
          <X className="size-3.5" />
        </HeaderIconButton>
      </PopupHeader>

      <div className="flex flex-col gap-3.5 p-3">
        {error && <ErrorCallout>{error}</ErrorCallout>}

        <section className="flex flex-col gap-1.5">
          <label
            htmlFor="address"
            className="text-[11px] font-semibold text-[var(--kk-text-3)]"
          >
            {t("server_address")}
          </label>
          <input
            id="address"
            name="address"
            value={serverAddress}
            placeholder="https://cloud.karakeep.com"
            autoComplete="url"
            autoFocus
            onChange={(e) => {
              setServerAddress(e.target.value);
              setError("");
            }}
            className="w-full rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)] px-2.5 py-1.5 font-mono text-xs text-[var(--kk-text-1)] outline-none placeholder:text-[var(--kk-text-3)] focus:border-[var(--kk-border-strong)]"
          />
          <p className="text-[10.5px] leading-snug text-[var(--kk-text-3)]">
            {t("server_address_hint")}
          </p>
        </section>

        <section className="flex flex-col gap-2">
          <div className="flex flex-col gap-0.5">
            <h2 className="text-[11px] font-semibold text-[var(--kk-text-3)]">
              {t("custom_headers")}
              {headers.length > 0 && (
                <span className="font-mono font-normal">
                  {" "}
                  ({headers.length})
                </span>
              )}
            </h2>
            <p className="text-[10.5px] leading-snug text-[var(--kk-text-3)]">
              {t("custom_headers_hint")}
            </p>
          </div>

          {headers.length > 0 && (
            <div className="flex max-h-40 flex-col divide-y divide-[var(--kk-border-sub)] overflow-y-auto rounded-[7px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)]">
              {headers.map((header, index) => (
                <div
                  key={index}
                  className="flex items-center gap-2 py-1.5 pl-2.5 pr-1.5"
                >
                  <div className="flex min-w-0 flex-1 flex-col">
                    <p className="truncate font-mono text-[11px] font-semibold text-[var(--kk-text-1)]">
                      {header.key}
                    </p>
                    <p className="truncate font-mono text-[10.5px] text-[var(--kk-text-3)]">
                      {header.value}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveHeader(index)}
                    className="grid size-6 shrink-0 place-items-center rounded text-[var(--kk-text-3)] hover:bg-red-400/12 hover:text-red-400"
                    aria-label={`${t("remove_header")} ${header.key}`}
                    title={t("remove_header")}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <form
            className="flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              handleAddHeader();
            }}
          >
            <input
              placeholder={t("header_name")}
              aria-label={t("header_name")}
              value={newHeaderKey}
              onChange={(e) => setNewHeaderKey(e.target.value)}
              autoCapitalize="none"
              className="h-8 min-w-0 flex-1 rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)] px-2 font-mono text-[11px] text-[var(--kk-text-1)] outline-none placeholder:text-[var(--kk-text-3)] focus:border-[var(--kk-border-strong)]"
            />
            <input
              placeholder={t("header_value")}
              aria-label={t("header_value")}
              value={newHeaderValue}
              onChange={(e) => setNewHeaderValue(e.target.value)}
              autoCapitalize="none"
              className="h-8 min-w-0 flex-1 rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)] px-2 font-mono text-[11px] text-[var(--kk-text-1)] outline-none placeholder:text-[var(--kk-text-3)] focus:border-[var(--kk-border-strong)]"
            />
            <button
              type="submit"
              disabled={!newHeaderKey.trim() || !newHeaderValue.trim()}
              className="grid size-8 shrink-0 place-items-center rounded-[6px] border border-[var(--kk-border)] bg-[var(--kk-s3)] text-[var(--kk-text-1)] transition-colors hover:border-[var(--kk-border-strong)] disabled:opacity-40"
              aria-label={t("add_header")}
              title={t("add_header")}
            >
              <Plus className="size-3.5" />
            </button>
          </form>
        </section>
      </div>

      <div className="flex gap-2 border-t border-[var(--kk-border-sub)] bg-[var(--kk-s0)] p-3">
        <button
          type="button"
          onClick={handleCancel}
          className="h-8 flex-1 rounded-[6px] border border-[var(--kk-border)] bg-[var(--kk-s2)] text-xs font-medium text-[var(--kk-text-1)] transition-colors hover:border-[var(--kk-border-strong)] hover:bg-[var(--kk-s3)]"
        >
          {t("cancel")}
        </button>
        <button
          type="button"
          onClick={handleSave}
          className="h-8 flex-1 rounded-[6px] border border-white/15 bg-[var(--kk-accent)] text-xs font-medium text-white transition-colors hover:bg-[#6b76de]"
        >
          {t("save")}
        </button>
      </div>
    </div>
  );
}
