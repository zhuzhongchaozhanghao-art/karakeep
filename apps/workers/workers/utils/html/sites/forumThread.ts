import { repairImageElement, resolveUrl } from "./forumImages";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface ForumPost {
  postNumber: number;
  author: string;
  isoTime: string | null;
  displayTime: string;
  bodyHtml: string;
}

function renderPostHtml(
  post: ForumPost,
  opts: { isOp: boolean; isChinese: boolean },
): string {
  const opLabel = opts.isChinese ? "楼主" : "OP";
  const badgeText = opts.isOp
    ? `#${post.postNumber} · ${opLabel}`
    : `#${post.postNumber}`;
  const articleClass = opts.isOp
    ? "discourse-post discourse-post-op"
    : "discourse-post";
  const badgeClass = opts.isOp
    ? "discourse-post-badge discourse-post-badge-op"
    : "discourse-post-badge";
  const opAttr = opts.isOp ? ' data-discourse-op="true"' : "";

  const headerParts = [
    `<span class="${badgeClass}">${escapeHtml(badgeText)}</span>`,
  ];
  if (post.author) {
    headerParts.push(
      `<span class="discourse-post-author">${escapeHtml(post.author)}</span>`,
    );
  }
  if (post.displayTime) {
    const dtAttr = post.isoTime
      ? ` datetime="${escapeHtml(post.isoTime)}"`
      : "";
    headerParts.push(
      `<time class="discourse-post-time"${dtAttr}>${escapeHtml(post.displayTime)}</time>`,
    );
  }

  return [
    `<article class="${articleClass}" data-discourse-post="${post.postNumber}"${opAttr}>`,
    `<header class="discourse-post-header">${headerParts.join("")}</header>`,
    `<div class="discourse-post-body">${post.bodyHtml}</div>`,
    `</article>`,
  ].join("");
}

export function renderForumThread(
  opPost: ForumPost | undefined,
  replies: ForumPost[],
  isChinese: boolean,
  taxonomy = "",
): string {
  // Reader styling and readability assessment share this markup across forums.
  const parts: string[] = [
    '<div class="discourse-thread" data-discourse-thread="true">',
  ];

  if (taxonomy) {
    parts.push(taxonomy);
  }

  if (opPost) {
    parts.push(renderPostHtml(opPost, { isOp: true, isChinese }));
  }

  if (replies.length > 0) {
    const repliesHeading = isChinese
      ? `回复 (${replies.length})`
      : `Replies (${replies.length})`;
    parts.push(
      '<section class="discourse-replies" data-discourse-replies="true">',
    );
    parts.push(
      `<div class="discourse-replies-heading">${escapeHtml(repliesHeading)}</div>`,
    );
    for (const reply of replies) {
      const isOpReply = !!opPost?.author && reply.author === opPost.author;
      parts.push(renderPostHtml(reply, { isOp: isOpReply, isChinese }));
    }
    parts.push("</section>");
  }

  parts.push("</div>");
  return parts.join("");
}

export function repairForumBodyUrls(body: Element, baseUrl: string): void {
  // Repair remaining images (emojis, regular images, data-orig-src, relative URLs).
  for (const img of Array.from(body.querySelectorAll("img"))) {
    const ok = repairImageElement(img, baseUrl);
    if (!ok) {
      img.remove();
    }
  }

  // Resolve relative links and drop empty anchor fragments.
  for (const link of Array.from(body.querySelectorAll("a[href]"))) {
    const resolved = resolveUrl(link.getAttribute("href"), baseUrl);
    if (resolved) {
      link.setAttribute("href", resolved);
    } else {
      link.removeAttribute("href");
    }
    if (!link.textContent?.trim() && !link.querySelector("img")) {
      link.remove();
    }
  }
}
