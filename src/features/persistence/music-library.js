// Local MP3 bytes stay in this origin's IndexedDB; no upload or filesystem path is stored.
export class MusicLibrary {
  async open() {
    this.db = await new Promise((resolve, reject) => {
      const r = indexedDB.open('little-room-music-v22', 1);
      let settled = false;
      const timer = setTimeout(() => {
        settled = true;
        reject(new Error('音乐本地存储暂不可用'));
      }, 2500);
      r.onupgradeneeded = () => r.result.createObjectStore('tracks', { keyPath: 'fileKey' });
      r.onerror = r.onblocked = () => {
        clearTimeout(timer);
        settled = true;
        reject(new Error('音乐本地存储暂不可用'));
      };
      r.onsuccess = () => {
        clearTimeout(timer);
        if (settled) r.result.close();
        else resolve(r.result);
      };
    });
    this.db.onversionchange = () => this.db.close();
    return this.request('readonly', (store) => store.getAll());
  }
  request(mode, action) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('tracks', mode),
        request = action(tx.objectStore('tracks'));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('音乐本地保存失败'));
    });
  }
  save(record) {
    if (!this.db) return Promise.reject(new Error('音乐只在本页可用，本地存储暂不可用'));
    return this.request('readwrite', (store) => store.put(record));
  }
  close() {
    this.db?.close();
  }
}
