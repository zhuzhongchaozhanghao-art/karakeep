import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Bookmark, Server, X } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { ErrorCallout } from "./components/ErrorCallout";
import {
  HeaderIconButton,
  PopupFooter,
  PopupHeader,
} from "./components/PopupHeader";
import Spinner from "./Spinner";
import { useExtT } from "./utils/i18n";
import usePluginSettings from "./utils/settings";
import { useTRPC } from "./utils/trpc";

const enum LoginType {
  Password = "PASSWORD",
  ApiKey = "API_KEY",
}

function getLoginErrorMessage(
  error: { data?: { code?: string } | null; message: string },
  unauthorizedMessage: string,
  connectionErrorMessage: string,
) {
  if (error.data?.code === "UNAUTHORIZED") {
    return unauthorizedMessage;
  }

  if (error.message.toLowerCase().includes("fetch")) {
    return connectionErrorMessage;
  }

  return error.message;
}

export default function SignInPage() {
  const api = useTRPC();
  const navigate = useNavigate();
  const { settings, setSettings } = usePluginSettings();
  const { t } = useExtT();
  const [error, setError] = useState<string | undefined>();
  const [loginType, setLoginType] = useState<LoginType>(LoginType.Password);

  const [formData, setFormData] = useState({ email: "", password: "" });
  const [apiKey, setApiKey] = useState("");

  const { mutate: login, isPending: userNamePasswordRequestIsPending } =
    useMutation(
      api.apiKeys.exchange.mutationOptions({
        onSuccess: (resp) => {
          setSettings((s) => ({ ...s, apiKey: resp.key, apiKeyId: resp.id }));
          navigate("/options");
        },
        onError: (e) => {
          setError(
            getLoginErrorMessage(
              e,
              t("incorrect_credentials"),
              t("connection_error"),
            ),
          );
        },
      }),
    );

  const { mutate: validateApiKey, isPending: apiKeyValueRequestIsPending } =
    useMutation(
      api.apiKeys.validate.mutationOptions({
        onSuccess: (_resp, req) => {
          setSettings((s) => ({ ...s, apiKey: req.apiKey }));
          navigate("/options");
        },
        onError: (e) => {
          setError(
            getLoginErrorMessage(
              e,
              t("invalid_api_key"),
              t("connection_error"),
            ),
          );
        },
      }),
    );

  const isPending =
    userNamePasswordRequestIsPending || apiKeyValueRequestIsPending;

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(undefined);
    if (loginType === LoginType.Password) {
      const randStr = (Math.random() + 1).toString(36).substring(5);
      login({
        email: formData.email.trim(),
        password: formData.password,
        keyName: `Browser extension: (${randStr})`,
      });
    } else {
      validateApiKey({ apiKey: apiKey.trim() });
    }
  };

  return (
    <div className="flex flex-col bg-[var(--kk-s1)] text-[var(--kk-text-1)]">
      <PopupHeader title={t("connect_server")}>
        <HeaderIconButton label={t("close")} onClick={() => window.close()}>
          <X className="size-3.5" />
        </HeaderIconButton>
      </PopupHeader>

      <div className="flex flex-col gap-3.5 px-3.5 py-4">
        <div className="text-center">
          <div className="mx-auto mb-2.5 grid size-9 place-items-center rounded-[9px] border border-[var(--kk-border-strong)] bg-gradient-to-b from-[#2a2a32] to-[#1c1c21] text-[#ededef]">
            <Bookmark className="size-4" strokeWidth={2} />
          </div>
          <div className="text-sm font-semibold text-[var(--kk-text-1)]">
            {t("sign_in_title")}
          </div>
          <div className="mt-0.5 text-[11.5px] text-[var(--kk-text-3)]">
            {t("sign_in_subtitle")}
          </div>
        </div>

        {/* Server Pill */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--kk-text-3)]">
            <span>{t("server_address")}</span>
            <button
              type="button"
              onClick={() => navigate("/server")}
              className="text-[10.5px] font-normal text-indigo-400 hover:underline"
            >
              {t("change_server")}
            </button>
          </div>
          <button
            type="button"
            onClick={() => navigate("/server")}
            className="flex w-full items-center gap-2 rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)] px-2.5 py-1.5 text-left font-mono text-xs text-[var(--kk-text-2)] transition-colors hover:border-[var(--kk-border-strong)] hover:text-[var(--kk-text-1)]"
          >
            <Server className="size-3.5 shrink-0 text-[var(--kk-text-3)]" />
            <span className="truncate">{settings.address}</span>
          </button>
        </div>

        <form className="flex flex-col gap-3" onSubmit={onSubmit}>
          {loginType === LoginType.Password ? (
            <>
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="email"
                  className="text-[11px] font-semibold text-[var(--kk-text-3)]"
                >
                  {t("email")}
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  placeholder="you@example.com"
                  autoFocus
                  value={formData.email}
                  onChange={(e) =>
                    setFormData((f) => ({ ...f, email: e.target.value }))
                  }
                  className="w-full rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)] px-2.5 py-1.5 text-xs text-[var(--kk-text-1)] outline-none placeholder:text-[var(--kk-text-3)] focus:border-[var(--kk-border-strong)]"
                />
              </div>
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--kk-text-3)]">
                  <label htmlFor="password">{t("password")}</label>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginType(LoginType.ApiKey);
                      setError(undefined);
                    }}
                    className="text-[10.5px] font-normal text-indigo-400 hover:underline"
                  >
                    {t("use_api_key")}
                  </button>
                </div>
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  value={formData.password}
                  onChange={(e) =>
                    setFormData((f) => ({ ...f, password: e.target.value }))
                  }
                  className="w-full rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)] px-2.5 py-1.5 text-xs text-[var(--kk-text-1)] outline-none placeholder:text-[var(--kk-text-3)] focus:border-[var(--kk-border-strong)]"
                />
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--kk-text-3)]">
                <label htmlFor="apiKey">{t("api_key")}</label>
                <button
                  type="button"
                  onClick={() => {
                    setLoginType(LoginType.Password);
                    setError(undefined);
                  }}
                  className="text-[10.5px] font-normal text-indigo-400 hover:underline"
                >
                  {t("use_password")}
                </button>
              </div>
              <input
                id="apiKey"
                name="apiKey"
                type="password"
                autoComplete="off"
                placeholder={t("paste_api_key")}
                autoFocus
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                className="w-full rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)] px-2.5 py-1.5 font-mono text-xs text-[var(--kk-text-1)] outline-none placeholder:text-[var(--kk-text-3)] focus:border-[var(--kk-border-strong)]"
              />
            </div>
          )}

          {error && <ErrorCallout>{error}</ErrorCallout>}

          <button
            type="submit"
            disabled={isPending}
            className="mt-0.5 inline-flex h-[34px] w-full items-center justify-center gap-2 rounded-[6px] border border-white/15 bg-[var(--kk-accent)] text-[12.5px] font-medium text-white transition-colors hover:bg-[#6b76de] disabled:opacity-50"
          >
            {isPending && <Spinner className="size-3.5" />}
            <span>
              {isPending ? t("signing_in") : t("connect_and_sign_in")}
            </span>
          </button>
        </form>

        <div className="text-center text-[11px] text-[var(--kk-text-3)]">
          <span>{t("new_to_karakeep")} </span>
          <a
            href={`${settings.address}/signup`}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-[var(--kk-text-1)] underline-offset-4 hover:underline"
          >
            {t("create_account")}
          </a>
        </div>
      </div>

      <PopupFooter left={settings.address.replace(/^https?:\/\//, "")} />
    </div>
  );
}
