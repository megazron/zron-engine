// diag: typecheck and the Text to Game unit tests only (fast feedback on a diag/* branch)
import { execSync } from 'node:child_process';
const run = (c) => { console.log('$ ' + c); execSync(c, { stdio: 'inherit' }); };
run('npm run typecheck');
run('npx vitest run tests/unit/model-grounding.test.ts tests/unit/textgame.test.ts --reporter=verbose');
