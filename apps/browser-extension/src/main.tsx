import React from "react";
import ReactDOM from "react-dom/client";

import "./index.css";

import { HashRouter, Navigate, Route, Routes } from "react-router-dom";

import BookmarkDeletedPage from "./BookmarkDeletedPage.tsx";
import BookmarkSavedPage from "./BookmarkSavedPage.tsx";
import Layout from "./Layout.tsx";
import OptionsPage from "./OptionsPage.tsx";
import SavePage from "./SavePage.tsx";
import ServerAddressPage from "./ServerAddressPage.tsx";
import SignInPage from "./SignInPage.tsx";
import { Providers } from "./utils/providers.tsx";

class PopupErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-[160px] w-[364px] flex-col justify-center gap-2 bg-[var(--kk-s1)] p-4 text-xs text-[var(--kk-text-1)]">
          <p className="font-semibold text-red-400">
            Karakeep extension failed to render
          </p>
          <p className="break-words font-mono text-[11px] text-[var(--kk-text-2)]">
            {this.state.error.message || String(this.state.error)}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-1 inline-flex h-7 w-fit items-center rounded-[5px] border border-[var(--kk-border)] bg-[var(--kk-s3)] px-2.5 text-[11px] font-medium text-[var(--kk-text-1)] hover:border-[var(--kk-border-strong)]"
          >
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function App() {
  return (
    <div className="flex min-h-[160px] w-[364px] flex-col overflow-x-hidden bg-[var(--kk-s1)] text-[var(--kk-text-1)]">
      <PopupErrorBoundary>
        <Providers>
          <HashRouter>
            <Routes>
              <Route element={<Layout />}>
                <Route path="/" element={<SavePage />} />
                <Route
                  path="/bookmark/:bookmarkId"
                  element={<BookmarkSavedPage />}
                />
                <Route
                  path="/bookmarkdeleted"
                  element={<BookmarkDeletedPage />}
                />
              </Route>
              <Route path="/options" element={<OptionsPage />} />
              <Route path="/signin" element={<SignInPage />} />
              <Route path="/server" element={<ServerAddressPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </HashRouter>
        </Providers>
      </PopupErrorBoundary>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(<App />);
