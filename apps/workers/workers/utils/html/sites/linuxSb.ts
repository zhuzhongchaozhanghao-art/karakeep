import type { Rules } from "metascraper";

import { isLinuxSbHost, isLinuxSbTopicUrl } from "@karakeep/shared/utils/url";

import { collectSiteLogoUrls, findForumCoverSource } from "./forumImages";
import type { ForumPost } from "./forumThread";
import { renderForumThread, repairForumBodyUrls } from "./forumThread";
import type { SiteAdapter } from "./types";

const POST = ".topic-post-list > .post-entry";
const BODY = ".post-content";
const READABLE_BODY = ".post-readability-content, .nb-editor-post-content";
const BODY_NOISE =
  '.post-avatar, .avatar-profile-link, .avatar-img, .avatar, img[src*="/avatar_upload/"], .gacha-title-badge, .long-content-fold-actions, .sb-limit-edit-time-note, .post-signature-content, .donate-area, .quick-reply-slot, .code-copy-button, .code-block-lang';
const NON_COVER =
  BODY_NOISE + ", blockquote, .emoji, .emoticon, .badge, .site-icon";

function openingPostSelector(url: string): string {
  const topicId = new URL(url).pathname.split("/")[2];
  return `${POST}[id="post-${topicId}"]:not([data-floor])`;
}

function getPost(
  row: Element,
  postNumber: number,
  url: string,
): ForumPost | null {
  const content = row.querySelector(BODY);
  if (!content) {
    return null;
  }
  const body = (content.querySelector(READABLE_BODY) ?? content).cloneNode(
    true,
  ) as Element;
  for (const noise of body.querySelectorAll(BODY_NOISE)) {
    noise.remove();
  }
  for (const heading of body.querySelectorAll("h1")) {
    // The reader already uses h1 for the topic title.
    const sectionHeading = row.ownerDocument.createElement("h2");
    for (const { name, value } of heading.attributes) {
      sectionHeading.setAttribute(name, value);
    }
    sectionHeading.append(...heading.childNodes);
    heading.replaceWith(sectionHeading);
  }
  repairForumBodyUrls(body, url);
  if (!body.textContent?.trim() && !body.querySelector("img, video, audio")) {
    return null;
  }
  return {
    postNumber,
    author: row.querySelector(".post-author")?.textContent?.trim() ?? "",
    displayTime: row.querySelector(".post-time")?.textContent?.trim() ?? "",
    isoTime: null,
    bodyHtml: body.innerHTML,
  };
}

function createLinuxSbRules(): Rules {
  return {
    pkgName: "metascraper-linux-sb",
    title: ({ htmlDom: $, url }) =>
      isLinuxSbTopicUrl(url)
        ? $(".post-content-title").first().text().trim() || undefined
        : undefined,
    image: ({ htmlDom: $, url }) => {
      if (!isLinuxSbTopicUrl(url)) {
        return undefined;
      }
      const content = $(openingPostSelector(url)).find(BODY).first();
      const readable = content.find(READABLE_BODY).first();
      const siteLogoUrls = collectSiteLogoUrls($, url);
      for (const image of (readable.length ? readable : content)
        .find("img")
        .toArray()) {
        const img = $(image);
        const width = Number.parseInt(img.attr("width") ?? "", 10);
        const height = Number.parseInt(img.attr("height") ?? "", 10);
        if (img.closest(NON_COVER).length || width <= 32 || height <= 32) {
          continue;
        }
        const cover = findForumCoverSource(
          img.attr("src"),
          [
            img.attr("data-orig-src"),
            img.attr("data-src"),
            img.attr("data-original"),
          ],
          url,
          siteLogoUrls,
          true,
        );
        if (cover && !/\.(?:svg|ico)(?:$|[?#])/i.test(cover)) {
          return cover;
        }
      }
      return undefined;
    },
  };
}

export const linuxSb: SiteAdapter = {
  id: "linux-sb",
  matches: isLinuxSbHost,
  useContentImagesOnly: isLinuxSbTopicUrl,
  metascraper: { "after-date": async () => [createLinuxSbRules()] },
  extractContent(document, url) {
    if (!isLinuxSbTopicUrl(url)) {
      return null;
    }
    const opening = document.querySelector(openingPostSelector(url));
    const op = opening ? getPost(opening, 1, url) : null;
    const replies = Array.from(document.querySelectorAll(`${POST}[data-floor]`))
      .map((row) => {
        const floor = Number(row.getAttribute("data-floor"));
        return Number.isSafeInteger(floor) && floor > 0
          ? getPost(row, floor + 1, url)
          : null;
      })
      .filter((post) => post !== null);
    return op || replies.length
      ? renderForumThread(op ?? undefined, replies, true)
      : null;
  },
};
