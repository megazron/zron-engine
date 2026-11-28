// npm runs this after installing the engine from git (and on `npm install` here): build the library so
// `import 'zron-engine'` works in projects made with `zron new`. Set ZRON_SKIP_PREPARE=1 to skip.
import { execSync } from 'node:child_process';
if (process.env.ZRON_SKIP_PREPARE) process.exit(0);
execSync('npx vite build --config vite.lib.config.ts --logLevel warn', { stdio: 'inherit' });
execSync('npx tsc -p tsconfig.lib.json', { stdio: 'inherit' });
