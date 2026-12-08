import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { zipSync } from 'three/addons/libs/fflate.module.js';
import { GAME_VERSION } from '../src/shared/config.js';

const root = fileURLToPath(new URL('../', import.meta.url)),
  dist = path.join(root, 'dist'),
  entries = {};
async function collect(directory) {
  for (const item of await fs.readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, item.name);
    if (item.isDirectory()) await collect(file);
    else
      entries[path.relative(dist, file).split(path.sep).join('/')] = new Uint8Array(
        await fs.readFile(file),
      );
  }
}
await collect(dist);
if (!entries['index.html']) throw new Error('Run npm run build first');
const output = path.join(root, 'release');
await fs.mkdir(output, { recursive: true });
const bytes = zipSync(entries, { level: 9 }),
  filename = `minive-room-${GAME_VERSION}.zip`,
  digest = createHash('sha256').update(bytes).digest('hex');
await fs.writeFile(path.join(output, filename), bytes);
await fs.writeFile(path.join(output, filename + '.sha256'), digest + '  ' + filename + '\n');
console.log(`Created release/${filename}: ${bytes.length} bytes, SHA256 ${digest}`);
