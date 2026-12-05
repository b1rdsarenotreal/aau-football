// The bracket library from AAU Dynasty's bracket editor (IndexedDB
// `aau-brackets`, store 'kv', key 'library', shared by every app on the
// site): read when the app loads and when it comes back into view, never
// created here. A conference picks one as its tournament format; the season
// keeps its own copy (settings.customBrackets), so a bracket edited or
// deleted later doesn't change a season already set.

import { LIBRARY_DB, validate } from './custom-bracket.js?v=20261204232705';

let cache = [];
function readDb() {
  return new Promise(resolve => {
    if (!globalThis.indexedDB) return resolve(null);
    let req, created = false;
    try { req = indexedDB.open(LIBRARY_DB); } catch { return resolve(null); }
    req.onupgradeneeded = () => { created = true; req.transaction.abort(); };
    req.onerror = () => resolve(null);
    req.onsuccess = () => {
      const db = req.result;
      if (created) { db.close(); return resolve(null); }
      try {
        const g = db.transaction('kv').objectStore('kv').get('library');
        g.onsuccess = () => { db.close(); resolve(g.result || null); };
        g.onerror = () => { db.close(); resolve(null); };
      } catch { db.close(); resolve(null); }
    };
  });
}
export async function loadBracketLibrary() {
  const list = await readDb();
  const before = JSON.stringify(cache.map(b => [b.id, b.updated]));
  cache = (Array.isArray(list) ? list : []).filter(b => b && b.id && Array.isArray(b.games) && !validate(b).errors.length);
  return JSON.stringify(cache.map(b => [b.id, b.updated])) !== before;
}
export const bracketLibrary = () => cache;
let onChange = null;
export function onBracketLibraryLoaded(fn) { onChange = fn; }
if (globalThis.document) {
  const refresh = () => loadBracketLibrary().then(changed => { if (changed) onChange?.(); }).catch(() => {});
  refresh();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
}
