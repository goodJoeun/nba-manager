// 기기 안에 남기는 오류 (RELEASE_PLAN.md 6.2절 '오류 알기').
// 앱에는 방문 통계를 싣지 않으므로 출시 뒤의 오류를 알 길이 없다. 처리되지 않은 오류를 최근 몇 개만 기기 안(localStorage)에 남겨 두고,
// 의견 보내기의 버그 제보 본문에 함께 붙인다. 밖으로 보내지 않는다 (개인정보 처리방침에 더할 것이 없다).
import { BRAND } from './brand';

const KEY = 'hoop-errors';
const KEEP = 8; // 남기는 오류의 수
const MAX_STACK = 600; // 한 오류의 스택은 이만큼만 (메일 본문의 길이)

export interface ErrorEntry {
  at: string; // ISO 시각
  msg: string;
  stack?: string;
  where?: string; // 'error' | 'promise' | 'react' 등
  version: string;
}

export function readErrors(): ErrorEntry[] {
  try {
    const s = localStorage.getItem(KEY);
    const a = s ? (JSON.parse(s) as ErrorEntry[]) : [];
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
}

export function clearErrors() {
  try { localStorage.removeItem(KEY); } catch { /* 저장소를 못 쓰면 그만이다 */ }
}

export function recordError(err: unknown, where = 'error') {
  try {
    const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : JSON.stringify(err));
    const entry: ErrorEntry = {
      at: new Date().toISOString(),
      msg: String(e.message || e.name || '알 수 없는 오류').slice(0, 300),
      stack: e.stack ? e.stack.slice(0, MAX_STACK) : undefined,
      where,
      version: BRAND.version,
    };
    const list = readErrors();
    // 같은 오류가 잇달아 나면 하나만 남긴다
    if (list.length && list[list.length - 1].msg === entry.msg) list[list.length - 1] = entry;
    else list.push(entry);
    localStorage.setItem(KEY, JSON.stringify(list.slice(-KEEP)));
  } catch {
    /* 오류를 적다 난 오류는 삼킨다 */
  }
}

let installed = false;
// 처리되지 않은 오류와 거부된 약속을 받는다. 게임을 띄울 때 한 번 부른다
export function installErrorLog() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (ev) => recordError(ev.error ?? ev.message, 'error'));
  window.addEventListener('unhandledrejection', (ev) => recordError(ev.reason, 'promise'));
}

// 의견 보내기 본문에 붙이는 줄
export function errorLines(list = readErrors()): string[] {
  return list.map((e) => {
    const top = e.stack?.split('\n').slice(1, 3).map((l) => l.trim()).join(' / ');
    return `${e.at.slice(0, 16).replace('T', ' ')} [${e.where ?? 'error'} v${e.version}] ${e.msg}${top ? ` @ ${top}` : ''}`;
  });
}
