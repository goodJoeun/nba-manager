// 세이브 저장소. 커리어는 시즌이 쌓일수록 커져(10시즌에 1.3MB 안팎) localStorage 한도(대개 5MB)를 세 칸이 넘을 수 있어 IndexedDB에 둔다.
// 칸 목록의 요약과 설정처럼 작은 것은 localStorage에 둔다 (표지를 그릴 때 바로 읽을 수 있게).
// 저장소가 막혀 있어도(사생활 보호 모드 등) 게임은 계속된다: 쓰기 실패는 false를 돌려줄 뿐이다.
const DB_NAME = 'nba-manager';
const STORE = 'saves';

let dbPromise: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

function run<T>(mode: IDBTransactionMode, body: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then((d) => new Promise<T>((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const req = body(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

export async function readBlob<T>(key: string): Promise<T | null> {
  try { return ((await run('readonly', (s) => s.get(key))) as T | undefined) ?? null; } catch { return null; }
}
export async function writeBlob(key: string, value: unknown): Promise<boolean> {
  try { await run('readwrite', (s) => s.put(value, key)); return true; } catch { return false; }
}
export async function removeBlob(key: string): Promise<void> {
  try { await run('readwrite', (s) => s.delete(key)); } catch { /* 지우기 실패는 무시한다 */ }
}

export function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
export function writeJson(key: string, value: unknown): boolean {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
export function removeKey(key: string) {
  try { localStorage.removeItem(key); } catch { /* 지우기 실패는 무시한다 */ }
}
