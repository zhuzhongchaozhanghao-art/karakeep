export function setUrlHostnameFromResolvedAddress(url: URL, address: string) {
  url.hostname = address.includes(":") ? `[${address}]` : address;
}

const ALLOWED_BOOKMARK_URL_PROTOCOLS: readonly string[] = ["http:", "https:"];
const LINUX_DO_HOST_PATTERN = /(?:^|\.)linux\.do$/i;
const DISCOURSE_TOPIC_PATH_PATTERN = /^\/t\/(?:[^/]+\/)?\d+(?:\/\d+)?\/?$/i;
const LINUX_SB_TOPIC_PATH_PATTERN = /^\/topic\/\d+\/?$/;

export function isLinuxDoHost(hostname: string): boolean {
  return LINUX_DO_HOST_PATTERN.test(hostname);
}

export function isDiscourseTopicUrl(url: string): boolean {
  try {
    return DISCOURSE_TOPIC_PATH_PATTERN.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

export function isLinuxDoTopicUrl(url: string): boolean {
  try {
    const { hostname, pathname } = new URL(url);
    return (
      isLinuxDoHost(hostname) && DISCOURSE_TOPIC_PATH_PATTERN.test(pathname)
    );
  } catch {
    return false;
  }
}

export function isLinuxSbHost(hostname: string): boolean {
  return /^(?:www\.)?linux\.sb$/i.test(hostname);
}

export function isLinuxSbTopicUrl(url: string): boolean {
  try {
    const { hostname, pathname } = new URL(url);
    return (
      isLinuxSbHost(hostname) && LINUX_SB_TOPIC_PATH_PATTERN.test(pathname)
    );
  } catch {
    return false;
  }
}

export function usesLocalForumCover(url: string): boolean {
  return isLinuxDoTopicUrl(url) || isLinuxSbTopicUrl(url);
}

/**
 * Bookmark link URLs are reflected in HTML exports, RSS feeds and anchor tags,
 * so schemes like javascript:, data: and vbscript: must never be accepted.
 */
export function isAllowedBookmarkUrl(url: string): boolean {
  try {
    return ALLOWED_BOOKMARK_URL_PROTOCOLS.includes(new URL(url).protocol);
  } catch {
    return false;
  }
}
