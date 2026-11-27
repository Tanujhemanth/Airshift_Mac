import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Assemble unchanged native ES modules and public assets for static hosting. */
const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'dist');
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
cpSync(join(root, 'public'), output, { recursive: true });
cpSync(join(root, 'src'), output, { recursive: true });
console.log('Static build generated in dist/');
