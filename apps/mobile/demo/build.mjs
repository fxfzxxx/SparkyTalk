/**
 * Builds the real phone screens with in-memory data into one HTML file, viewable without a
 * phone, server or AI: `pnpm --filter @sparkytalk/mobile demo:build` → demo/dist/index.html
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const swaps = {
  'expo-router': join(here, 'router.tsx'),
  '@/lib/api': join(here, '../../admin/demo/mock-api.ts'),
  '../src/lib/api': join(here, '../../admin/demo/mock-api.ts'),
  '@/lib/geofence': join(here, 'native.ts'),
  '@/lib/local': join(here, 'native.ts'),
  'expo-secure-store': join(here, 'native.ts'),
  'react-native': createRequire(import.meta.url).resolve('react-native-web/dist/index.js'),
};
const result = await build({
  entryPoints: [join(here, 'main.tsx')],
  tsconfig: join(here, '../tsconfig.json'),
  bundle: true,
  write: false,
  minify: true,
  charset: 'utf8',
  jsx: 'automatic',
  target: 'es2022',
  resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.json'],
  mainFields: ['browser', 'module', 'main'],
  loader: { '.js': 'jsx' },
  define: { 'process.env.NODE_ENV': '"production"', __DEV__: 'false', global: 'globalThis' },
  plugins: [
    {
      name: 'demo-swaps',
      setup: (b) => b.onResolve({ filter: /.*/ }, ({ path }) => (swaps[path] ? { path: swaps[path] } : undefined)),
    },
  ],
});

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>SparkyTalk 手机演示</title>
<meta name="claude:search" content="电工手机应用的可点击演示，使用虚构数据。工人可以打卡、更新工地进度、写备注，老板可以看谁在哪个工地。A clickable phone app demo for electricians: check in at a site, tick off progress, and see who is where.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
:root { color-scheme: only light; }
html, body { height: 100%; margin: 0; }
body { background: #dcdbe4; color: #121117; font: 14px/1.45 system-ui, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif; }
#root { box-sizing: border-box; display: flex; flex-direction: column; align-items: center; gap: 12px; height: 100%; padding: 14px; }
header { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
header div { display: flex; padding: 4px; background: #fff; border-radius: 24px; }
header button { min-height: 40px; padding: 0 18px; font: inherit; font-weight: 500; color: #4d4c55; background: none; border: 0; border-radius: 20px; cursor: pointer; }
header button:disabled { opacity: 0.4; cursor: default; }
header button[aria-pressed="true"] { color: #fff; background: #121117; }
header .signal { min-height: 48px; background: #fff; border-radius: 24px; }
header .signal[aria-pressed="true"] { color: #121117; background: #e0a346; }
.phone { position: relative; display: flex; flex: 1; flex-direction: column; box-sizing: border-box; width: 100%; max-width: 410px; min-height: 0; max-height: 860px; overflow: hidden; background: #f0eff4; border: 9px solid #121117; border-radius: 48px; }
.phone * { scrollbar-width: none; }
.phone ::-webkit-scrollbar { display: none; }
textarea, input { outline-offset: 2px; }
p { margin: 0; max-width: 410px; font-size: 12.5px; text-align: center; color: #4d4c55; }
@media (max-width: 480px) {
  #root { gap: 0; padding: 0; background: #f0eff4; }
  header { box-sizing: border-box; width: 100%; padding: 8px; background: #dcdbe4; }
  .phone { max-width: none; max-height: none; border: 0; border-radius: 0; }
  p { padding: 4px 10px; font-size: 11.5px; }
}
</style>
</head>
<body>
<div id="root"></div>
<script type="module">${result.outputFiles[0].text}</script>
</body>
</html>
`;
mkdirSync(join(here, 'dist'), { recursive: true });
writeFileSync(join(here, 'dist/index.html'), html);
console.log(`demo/dist/index.html ${(html.length / 1024).toFixed(0)} KB`);
