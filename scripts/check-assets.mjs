import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url)),
  publicDir = path.join(root, 'public');
export async function filesIn(directory) {
  const result = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...(await filesIn(file)));
    else result.push(file);
  }
  return result.sort();
}
const actual = new Set(
  (await filesIn(publicDir)).map((file) =>
    path.relative(publicDir, file).split(path.sep).join('/'),
  ),
);
const catalog = JSON.parse(await fs.readFile(path.join(root, 'src/shared/assets.json'), 'utf8'));
const values = (value) =>
  typeof value === 'string' ? [value] : Object.values(value).flatMap(values);
for (const relative of values(catalog)) {
  if (relative.endsWith('/')) {
    assert.ok(
      [...actual].some((file) => file.startsWith(relative)),
      relative,
    );
    continue;
  }
  assert.ok(actual.has(relative), 'Missing public asset or wrong case: ' + relative);
}
let models = 0,
  textures = 0;
for (const relative of actual) {
  const bytes = await fs.readFile(path.join(publicDir, relative));
  assert.ok(
    !bytes.subarray(0, 80).toString().startsWith('version https://git-lfs.github.com/spec/v1'),
    'Git LFS pointer: ' + relative,
  );
  if (!relative.endsWith('.glb')) continue;
  models++;
  assert.equal(bytes.subarray(0, 4).toString(), 'glTF', relative);
  const doc = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  assert.ok(
    !doc.extensionsUsed?.includes('KHR_draco_mesh_compression'),
    'A Draco decoder must be added before importing this model',
  );
  for (const image of doc.images || []) {
    if (!image.uri) continue;
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(relative), image.uri));
    assert.ok(actual.has(target), 'Missing GLB texture or wrong case: ' + target);
    textures++;
  }
}
const playlist = JSON.parse(await fs.readFile(path.join(publicDir, catalog.data.playlist), 'utf8'));
for (const track of playlist.tracks)
  assert.ok(actual.has(track.src.replace(/^\.\//, '')), 'Missing music: ' + track.src);
console.log(
  `Assets OK: ${actual.size} files, ${models} GLBs, ${textures} external texture references.`,
);
