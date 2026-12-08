let unavailable = false;
export function readPreference(key, fallback = null) {
  try {
    const raw = globalThis.localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch (e) {
    if (e.name !== 'SyntaxError') unavailable = true;
    return fallback;
  }
}
export function writePreference(key, value) {
  try {
    globalThis.localStorage.setItem(key, JSON.stringify(value));
    unavailable = false;
    return true;
  } catch {
    unavailable = true;
    return false;
  }
}
export function preferencesAvailable() {
  return !unavailable;
}
export const finite = (v, min, max) =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
