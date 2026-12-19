// 세이브 저장소. 커리어는 시즌이 쌓일수록 커져(펴면 10시즌 1.6MB, 100시즌 4.0MB) localStorage 한도(대개 5MB)를 세 칸이 넘을 수 있어 IndexedDB에 둔다.
// 넣을 때 gzip으로 묶는다 (100시즌 0.9MB). 묶지 않고 넣은 예전 값도 그대로 읽는다.
import { packJson, unpackJson } from '@/platform/gzip';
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

// 묶어 넣은 값의 모양. 예전 세이브(값을 그대로 넣은 것)는 이 모양이 아니므로 그대로 읽는다
interface Packed { hoopGzip: 1; data: ArrayBuffer }
const isPacked = (v: unknown): v is Packed => !!v && typeof v === 'object' && (v as Packed).hoopGzip === 1 && (v as Packed).data instanceof ArrayBuffer;

export async function readBlob<T>(key: string): Promise<T | null> {
  try {
    const v = await run('readonly', (s) => s.get(key));
    if (isPacked(v)) return await unpackJson<T>(v.data);
    return (v as T | undefined) ?? null;
  } catch { return null; }
}
// 묶을 수 있으면 gzip으로 묶어 넣는다 (gzip.ts). 묶지 못하면 예전처럼 값을 그대로 넣는다
export async function writeBlob(key: string, value: unknown): Promise<boolean> {
  try {
    let packed: ArrayBuffer | null = null;
    try { packed = await packJson(value); } catch { packed = null; }
    const v: unknown = packed ? ({ hoopGzip: 1, data: packed } satisfies Packed) : value;
    await run('readwrite', (s) => s.put(v, key));
    return true;
  } catch { return false; }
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
