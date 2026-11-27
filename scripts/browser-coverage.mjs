import { readdirSync, readFileSync } from 'node:fs';
import { join, basename } from 'node:path';

function coverageFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return coverageFiles(path);
    return entry.name === 'browser-coverage.json' ? [path] : [];
  });
}

// V8 uses UTF-16 offsets. Paint outer ranges first so nested blocks override
// them, then union execution across tests. This is source-range coverage,
// not line, branch or function coverage, and excludes Web Worker contexts.
function executedUnits(entry, length) {
  const covered = new Uint8Array(length);
  const ranges = entry.functions.flatMap((fn) => fn.ranges);
  ranges.sort((a, b) => b.endOffset - b.startOffset - (a.endOffset - a.startOffset));
  for (const range of ranges) covered.fill(Number(range.count > 0), range.startOffset, range.endOffset);
  return covered;
}

const sources = new Map(
  readdirSync('src')
    .filter((name) => name.endsWith('.mjs'))
    .map((name) => {
      const text = readFileSync(join('src', name), 'utf8');
      return [name, { text, coverage: new Uint8Array(text.length) }];
    })
);
const files = coverageFiles('test-results');
if (!files.length) throw new Error('No browser coverage records found. Run browser tests first.');
let matchingEntries = 0;
for (const path of files) {
  for (const entry of JSON.parse(readFileSync(path, 'utf8'))) {
    const url = new URL(entry.url);
    if (!['localhost', '127.0.0.1'].includes(url.hostname)) continue;
    const source = sources.get(basename(url.pathname));
    if (!source) continue;
    if (entry.source !== source.text) throw new Error(`Source mismatch: ${entry.url}`);
    const covered = executedUnits(entry, source.text.length);
    for (let index = 0; index < covered.length; index++) source.coverage[index] |= covered[index];
    matchingEntries++;
  }
}
if (!matchingEntries) throw new Error('No application scripts captured.');
let total = 0;
let executed = 0;
console.log(`Browser V8 source-range coverage (${files.length} test records; main page only)`);
for (const [name, source] of sources) {
  const count = source.coverage.reduce((sum, item) => sum + item, 0);
  total += source.text.length;
  executed += count;
  console.log(`${name.padEnd(24)} ${((100 * count) / source.text.length).toFixed(2)}%`);
}
console.log(`Total UTF-16 source range coverage: ${((100 * executed) / total).toFixed(2)}%`);
console.log('Includes unexecuted source modules in denominator; not merged with Node coverage.');
