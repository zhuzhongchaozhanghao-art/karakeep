import type { SiteAdapter } from "../types";

const X_HOST_PATTERN = /(?:^|\.)(?:twitter\.com|x\.com)$/i;

export const x: SiteAdapter = {
  id: "x",
  matches: (hostname) => X_HOST_PATTERN.test(hostname),

  metascraper: {
    // 优先使用帖子自身的发布时间，避免被 X 外壳页面日期覆盖
    "before-date": async () => {
      const { createXDatePublishedRule } = await import("./metascraper");
      return [createXDatePublishedRule()];
    },
    // 使用 X 适配器抓取的结构化元数据填充标题、正文摘要、作者与首图
    "after-date": async () => {
      const { createXMetadataRules } = await import("./metascraper");
      return [createXMetadataRules()];
    },
    // 当 syndication 接口不可用时，保留 metascraper-x 作为降级规则
    "before-image": async () => {
      const { default: metascraperX } = await import("metascraper-x");
      return [metascraperX()];
    },
  },

  provideContent: async (url) => {
    const { getXPostContent } = await import("./metascraper");
    return await getXPostContent(url);
  },
};
