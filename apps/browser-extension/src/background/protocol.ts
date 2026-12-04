import { z } from "zod";

import {
  MAX_BOOKMARK_TITLE_LENGTH,
  zBookmarkUrlSchema,
  zNewBookmarkRequestSchema,
} from "@karakeep/shared/types/bookmarks";

export const NEW_BOOKMARK_REQUEST_KEY_NAME = "karakeep-new-bookmark";
export const CLIP_ARCHIVE_META_KEY_NAME = "karakeep-clip-archive-meta";

export const zSavedBookmarkHandoffSchema = z.object({
  type: z.literal("saved-bookmark"),
  bookmarkId: z.string().min(1),
  tabId: z.number().optional(),
  createdAt: z.number(),
});

export type SavedBookmarkHandoff = z.infer<typeof zSavedBookmarkHandoffSchema>;

export const zClipArchiveMetaSchema = z.object({
  bookmarkId: z.string().min(1),
  assetId: z.string().min(1),
  filename: z.string().min(1),
  savedAs: z.enum(["link", "link-fragment", "text-attachment"]),
  sourceUrl: z.string(),
  imageFailedCount: z.number().optional(),
  imageFailureReason: z.string().optional(),
  savedAt: z.number(),
});

export type ClipArchiveMeta = z.infer<typeof zClipArchiveMetaSchema>;

export const zPendingBookmarkSchema = z.union([
  zNewBookmarkRequestSchema,
  z.object({
    type: z.literal("image"),
    url: zBookmarkUrlSchema.or(z.literal("")),
    sourceUrl: zBookmarkUrlSchema.optional(),
    tabId: z.number().optional(),
    frameId: z.number().optional(),
    frameUrl: zBookmarkUrlSchema.optional(),
    title: z.string().max(MAX_BOOKMARK_TITLE_LENGTH).optional(),
    note: z.string().optional(),
  }),
]);

export type PendingBookmark = z.infer<typeof zPendingBookmarkSchema>;
export type PendingImage = Extract<PendingBookmark, { type: "image" }>;

export interface ClipFetchResourceRequest {
  type: "ELEMENT_CLIP_FETCH_RESOURCE";
  url: string;
}

export interface ClipFetchResourceResponse {
  ok: boolean;
  dataUrl?: string;
  error?: string;
}

export interface ClipSaveToKarakeepRequest {
  type: "ELEMENT_CLIP_SAVE";
  requestId?: string;
  html: string;
  filename: string;
  title: string;
  note?: string;
  sourceUrl: string;
  textSummary: string;
  selector: string;
  imageFailedCount?: number;
  imageFailureReason?: string;
}

export type ClipPopupMode =
  | "action-popup"
  | "fallback-window"
  | "fallback-tab"
  | "cancelled"
  | "tab-closed"
  | "none";

export interface ClipSaveToKarakeepResponse {
  ok: boolean;
  bookmarkId?: string;
  assetId?: string;
  previewUrl?: string;
  archiveAssetUrl?: string;
  savedAs?: "link" | "link-fragment" | "text-attachment";
  popupMode?: ClipPopupMode;
  cancelled?: boolean;
  error?: string;
}

export interface ClipCancelRequest {
  type: "ELEMENT_CLIP_CANCEL";
  requestId: string;
}

export interface ClipOpenTabRequest {
  type: "ELEMENT_CLIP_OPEN_TAB";
  url: string;
}

export interface ClipStartRequest {
  type: "ELEMENT_CLIP_START";
}
