/**
 * Builds the real admin screens with in-memory data into one HTML file, viewable without
 * a server, database or AI: `pnpm --filter @sparkytalk/admin demo:build` → demo/dist/index.html
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const swaps = {
  "next/link": "navigation.tsx",
  "next/navigation": "navigation.tsx",
  "@/lib/api": "mock-api.ts",
};
const result = await build({
  entryPoints: [join(here, "main.tsx")],
  tsconfig: join(here, "../tsconfig.json"),
  bundle: true,
  write: false,
  minify: true,
  charset: "utf8",
  jsx: "automatic",
  target: "es2022",
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "demo-swaps",
      setup: (b) =>
        b.onResolve({ filter: /^(next\/(link|navigation)|@\/lib\/api)$/ }, ({ path }) => ({
          path: join(here, swaps[path]),
        })),
    },
  ],
});

const css = readFileSync(join(here, "../src/app/globals.css"), "utf8");
// The host page can force a theme with data-theme; repeat both palettes for it.
const [light, dark] = [...css.matchAll(/:root \{([^}]*)\}/g)].map((m) => m[1]);
const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>SparkyTalk 后台演示</title>
<meta name="claude:search" content="电工派工管理后台的可点击演示，使用虚构数据。可以查看今天谁在哪个工地、编辑一周排班、管理工地和员工、修改房间施工进度。A clickable demo of a job scheduling and site progress dashboard for electricians.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
${css}
:root[data-theme="light"] {${light}}
:root[data-theme="dark"] {${dark}}
#root { display: contents; }
.demo-note { margin: 0; padding: 6px 16px; font-size: 13px; text-align: center; background: var(--warn-bg); color: var(--warn); }
.logout { display: none; }
</style>
</head>
<body>
<div id="root"></div>
<script type="module">${result.outputFiles[0].text}</script>
</body>
</html>
`;
mkdirSync(join(here, "dist"), { recursive: true });
writeFileSync(join(here, "dist/index.html"), html);
console.log(`demo/dist/index.html ${(html.length / 1024).toFixed(0)} KB`);
