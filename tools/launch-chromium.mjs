// Launches Playwright's Chromium. If the exact build this Playwright wants is not downloaded (offline
// machines), it falls back to the newest Chromium already in the Playwright cache.
import { chromium } from 'playwright';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

export async function launchChromium(opts = {}) {
  try {
    return await chromium.launch(opts);
  } catch (e) {
    const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), '.cache', 'ms-playwright');
    const dirs = existsSync(cache) ? readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => +b.split('-')[1] - +a.split('-')[1]) : [];
    for (const d of dirs) {
      for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
        const exe = join(cache, d, rel);
        if (existsSync(exe)) {
          console.warn(`[zron] using cached ${d} (${exe})`);
          return chromium.launch({ ...opts, executablePath: exe });
        }
      }
    }
    throw e;
  }
}
