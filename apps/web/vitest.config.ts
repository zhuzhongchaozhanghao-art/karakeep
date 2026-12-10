/// <reference types="vitest" />

import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [tsconfigPaths({ skip: (dir) => dir === ".claude" })],
  // apps/web/tsconfig.json 为 Next.js 设置了 jsx: preserve，测试环境需启用自动 JSX 转译
  oxc: {
    jsx: {
      runtime: "automatic",
    },
  },
  test: {
    alias: {
      "@/*": "./*",
    },
  },
});
