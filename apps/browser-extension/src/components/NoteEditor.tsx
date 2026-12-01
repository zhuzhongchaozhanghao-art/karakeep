import { useCallback, useEffect, useRef, useState } from "react";

import {
  useAutoRefreshingBookmarkQuery,
  useUpdateBookmark,
} from "@karakeep/shared-react/hooks/bookmarks";

import { useExtT } from "../utils/i18n";

export function NoteEditor({ bookmarkId }: { bookmarkId: string }) {
  const { t } = useExtT();
  const { data: bookmark } = useAutoRefreshingBookmarkQuery({ bookmarkId });
  const [error, setError] = useState<string | null>(null);
  const [noteValue, setNoteValue] = useState("");
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (bookmark && !hasUnsavedChanges) {
      setNoteValue(bookmark.note ?? "");
    }
  }, [bookmark?.note, bookmark, hasUnsavedChanges]);

  const updateBookmarkMutator = useUpdateBookmark({
    onSuccess: () => {
      setError(null);
      setHasUnsavedChanges(false);
      setJustSaved(true);
    },
    onError: (e) => {
      setError(e.message || t("something_went_wrong"));
    },
  });

  const isSaving = updateBookmarkMutator.isPending;
  const normalizedBookmarkNote = bookmark?.note ?? "";

  const commitSave = useCallback(
    (valueToSave: string) => {
      if (!bookmark || valueToSave === normalizedBookmarkNote || isSaving) {
        return;
      }
      setError(null);
      updateBookmarkMutator.mutate({
        bookmarkId: bookmark.id,
        note: valueToSave,
      });
    },
    [bookmark, normalizedBookmarkNote, isSaving, updateBookmarkMutator],
  );

  // Auto-save after short idle debounce
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    timerRef.current = setTimeout(() => {
      commitSave(noteValue);
    }, 800);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [noteValue, hasUnsavedChanges, commitSave]);

  if (!bookmark) {
    return null;
  }

  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--kk-text-3)]">
        <label htmlFor="ext-note-input">{t("section_note")}</label>
        <span className="text-[10.5px] font-normal">
          {error ? (
            <span className="text-red-400">{error}</span>
          ) : isSaving ? (
            <span>{t("saving")}</span>
          ) : justSaved && !hasUnsavedChanges ? (
            <span className="text-emerald-400">{t("saved")}</span>
          ) : (
            <span>{t("auto_save")}</span>
          )}
        </span>
      </div>
      <textarea
        id="ext-note-input"
        className="min-h-[58px] w-full resize-none rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)] px-2.5 py-2 text-xs leading-relaxed text-[var(--kk-text-1)] outline-none transition-colors placeholder:text-[var(--kk-text-3)] focus:border-[var(--kk-border-strong)]"
        value={noteValue}
        placeholder={t("note_placeholder")}
        onChange={(e) => {
          const next = e.currentTarget.value;
          setNoteValue(next);
          setJustSaved(false);
          setHasUnsavedChanges(next !== normalizedBookmarkNote);
        }}
        onBlur={() => {
          if (timerRef.current) clearTimeout(timerRef.current);
          commitSave(noteValue);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            if (timerRef.current) clearTimeout(timerRef.current);
            commitSave(noteValue);
          }
        }}
      />
    </section>
  );
}
