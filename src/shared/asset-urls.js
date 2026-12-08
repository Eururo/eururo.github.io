import paths from './assets.json';
export function publicUrl(path) {
  const base = new URL(import.meta.env.BASE_URL, document.baseURI);
  return new URL(path.replace(/^\.\//, ''), base).href;
}
function resolve(value) {
  return typeof value === 'string'
    ? publicUrl(value)
    : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolve(item)]));
}
export const assets = resolve(paths);
