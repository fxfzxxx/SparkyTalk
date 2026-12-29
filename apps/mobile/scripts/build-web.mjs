/**
 * Web version of the phone app, served by the admin at /m (apps/admin/next.config.ts).
 * Uses the same API as the admin: NEXT_PUBLIC_API_URL.
 */
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const mobile = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(mobile, '../admin/public/m');
rmSync(out, { recursive: true, force: true });
const { status } = spawnSync('pnpm', ['exec', 'expo', 'export', '--platform', 'web', '--output-dir', out], {
  cwd: mobile,
  stdio: 'inherit',
  env: {
    ...process.env,
    CI: '1',
    EXPO_NO_TELEMETRY: '1',
    EXPO_WEB_BASE: '/m',
    ...(process.env.NEXT_PUBLIC_API_URL && { EXPO_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL }),
  },
});
process.exit(status ?? 1);
