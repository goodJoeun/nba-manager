// 플랫폼 계층 (RELEASE_PLAN.md 5.2절). 플랫폼마다 다른 것은 여기 한 곳에 모은다: 큰 값의 저장, 파일 고르기·내보내기, 뒤로 가기, Steam.
// 화면과 게임 로직은 이 인터페이스만 본다. 실행 환경을 보고 셋 가운데 하나를 고른다:
//   web       브라우저 (IndexedDB, <input type=file>, 내려받기)
//   capacitor Android·iOS 앱 (IndexedDB는 앱 전용 저장소라 그대로 쓴다. 내보내기는 공유 창, 뒤로 가기는 하드웨어 버튼)
//   electron  Steam (세이브를 사용자 데이터 폴더의 파일로 둔다: Steam 자동 클라우드가 폴더째 맞춘다. 파일 창은 운영체제의 것)
import * as idb from '@/state/store';

export type PlatformKind = 'web' | 'capacitor' | 'electron';

// Electron의 preload(electron/preload.cjs)가 window.hoopNative로 내주는 것
export interface NativeBridge {
  store: {
    read(key: string): Promise<string | null>;
    write(key: string, json: string): Promise<boolean>;
    remove(key: string): Promise<void>;
  };
  saveFile(name: string, text: string): Promise<boolean>;
  openFile(extensions: string[]): Promise<{ name: string; text: string } | null>;
  quit(): void;
  steam?: { unlock(achievement: string): void; available(): Promise<boolean> };
  fullscreen?(on?: boolean): Promise<boolean>;
}

declare global {
  interface Window {
    hoopNative?: NativeBridge;
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  }
}

export const platformKind = (): PlatformKind => {
  if (typeof window === 'undefined') return 'web';
  if (window.hoopNative) return 'electron';
  if (window.Capacitor?.isNativePlatform?.()) return 'capacitor';
  return 'web';
};

// ---------- 큰 값의 저장 (세이브, 팩) ----------

export const store = {
  async read<T>(key: string): Promise<T | null> {
    const n = window.hoopNative;
    if (n) { try { const s = await n.store.read(key); return s ? (JSON.parse(s) as T) : null; } catch { return null; } }
    return idb.readBlob<T>(key);
  },
  async write(key: string, value: unknown): Promise<boolean> {
    const n = window.hoopNative;
    if (n) { try { return await n.store.write(key, JSON.stringify(value)); } catch { return false; } }
    return idb.writeBlob(key, value);
  },
  async remove(key: string): Promise<void> {
    const n = window.hoopNative;
    if (n) { try { await n.store.remove(key); } catch { /* 지우기 실패는 무시한다 */ } return; }
    return idb.removeBlob(key);
  },
};

// ---------- 파일 ----------

// 파일 하나를 고른다 (팩·세이브 불러오기). 고르지 않으면 null
export async function pickFile(extensions: string[]): Promise<{ name: string; text: string } | null> {
  const n = window.hoopNative;
  if (n) return n.openFile(extensions);
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = [...extensions.map((x) => `.${x}`), 'application/json'].join(',');
    input.style.display = 'none';
    let done = false;
    input.onchange = () => {
      done = true;
      const f = input.files?.[0];
      input.remove();
      if (!f) { resolve(null); return; }
      f.text().then((text) => resolve({ name: f.name, text }), () => resolve(null));
    };
    // 창을 닫고 고르지 않은 경우 (지원하는 브라우저에서만 온다)
    input.addEventListener('cancel', () => { if (!done) { input.remove(); resolve(null); } });
    document.body.appendChild(input);
    input.click();
  });
}

// 글 파일 하나를 내보낸다: 브라우저는 내려받기, 앱은 공유 창(파일 앱·메일·드라이브), Steam은 저장 창. 내보냈으면 true
// 앱의 공유 창을 감독이 그냥 닫은 것은 실패가 아니므로 true다 (공유 플러그인은 이것도 오류로 던진다)
export async function saveFile(name: string, text: string): Promise<boolean> {
  const n = window.hoopNative;
  if (n) return n.saveFile(name, text);
  if (platformKind() === 'capacitor') {
    try {
      const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
      const { Share } = await import('@capacitor/share');
      const r = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
      await Share.share({ title: name, files: [r.uri] });
      return true;
    } catch (e) {
      return /cancel/i.test(String((e as Error)?.message ?? e));
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}

// ---------- 뒤로 가기 ----------

// Android의 뒤로 가기 버튼: 화면의 Esc와 같은 일을 한다 (모달·선수 창 닫기, 경기 화면의 확인).
// 아무도 받지 않으면(Esc가 막히지 않으면) onIdle을 부른다 (표지에서 끝낼지 묻기 등)
export async function listenBack(onIdle: () => void): Promise<() => void> {
  if (platformKind() !== 'capacitor') return () => {};
  const { App } = await import('@capacitor/app');
  const h = await App.addListener('backButton', () => {
    const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    const handled = !window.dispatchEvent(e) || e.defaultPrevented;
    if (!handled) onIdle();
  });
  return () => { void h.remove(); };
}

export async function exitApp() {
  if (window.hoopNative) { window.hoopNative.quit(); return; }
  if (platformKind() === 'capacitor') { const { App } = await import('@capacitor/app'); await App.exitApp(); }
}

// 앱이 뒤로 갈 때(다른 앱으로, 화면 꺼짐) 부른다: 저장할 때
export async function onPause(handler: () => void): Promise<() => void> {
  if (platformKind() === 'capacitor') {
    const { App } = await import('@capacitor/app');
    const h = await App.addListener('appStateChange', ({ isActive }) => { if (!isActive) handler(); });
    return () => { void h.remove(); };
  }
  const f = () => { if (document.visibilityState === 'hidden') handler(); };
  document.addEventListener('visibilitychange', f);
  return () => document.removeEventListener('visibilitychange', f);
}

// ---------- 글씨 크기 ----------

// 기기의 '글씨 크기' 설정을 안드로이드의 WebView는 모든 글씨에 곱한다 (앱에서는 130%까지만 받는다: MainActivity).
// 그 배율을 재어 --tz에 둔다. 폭이 정해진 칸과 표지의 제목처럼 글씨와 함께 커지거나 커지면 안 되는 곳이 쓴다. 웹과 Steam에서는 1이다
export function measureTextZoom() {
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;font-size:100px';
  document.body.appendChild(probe);
  const zoom = parseFloat(getComputedStyle(probe).fontSize) / 100 || 1;
  probe.remove();
  document.documentElement.style.setProperty('--tz', String(zoom));
}

// ---------- 화면 켜 두기 ----------

// 경기를 보는 동안에는 손을 대지 않아도 화면이 꺼지지 않게 한다 (Screen Wake Lock). 앱이 뒤로 가면 운영체제가 저절로 푼다.
// 받치지 않는 기기에서는 조용히 넘긴다. Steam(PC)은 화면 끄기를 건드리지 않는다
let awake = false;
let lock: WakeLockSentinel | null = null;
export function keepAwake(on: boolean) {
  awake = on;
  if (!on) { void lock?.release().catch(() => {}); lock = null; nativeAwake(false); return; }
  if (lock && !lock.released) return;
  if (window.hoopNative) return;
  if (!navigator.wakeLock) { nativeAwake(true); return; }
  navigator.wakeLock.request('screen').then((l) => {
    if (!awake || (lock && !lock.released)) { void l.release().catch(() => {}); return; } // 기다리는 사이 경기가 멈췄다
    lock = l;
  }, () => { if (awake) nativeAwake(true); });
}
// 아이폰 앱에서 Screen Wake Lock이 되지 않으면 앱이 대신 켜 둔다 (PhonePlugin.swift). 안드로이드 쪽에는 이 길이 없어 조용히 넘어간다
function nativeAwake(on: boolean) {
  if (platformKind() !== 'capacitor') return;
  void phoneBridge().then((p) => p.awake({ on })).catch(() => {});
}

// ---------- 휴대폰 앱 ----------

// 앱 쪽의 짝: android/app/src/main/java/com/hoopgm/app/PhonePlugin.java, ios/App/App/PhonePlugin.swift
interface PhoneBridge {
  musicPlaying(): Promise<{ playing: boolean }>;
  portrait(o: { on: boolean }): Promise<void>;
  awake(o: { on: boolean }): Promise<void>; // iOS만
}
let bridge: Promise<PhoneBridge> | null = null;
const phoneBridge = () => (bridge ??= import('@capacitor/core').then(({ registerPlugin }) => {
  const p = registerPlugin<PhoneBridge>('Phone');
  return { musicPlaying: () => p.musicPlaying(), portrait: (o) => p.portrait(o), awake: (o) => p.awake(o) }; // 플러그인 자체를 돌려주면 Promise가 then을 불러 버린다
}));

// 다른 앱의 음악이 나오고 있는가. 게임의 소리가 멈춰 있을 때만 묻는다. 알 수 없는 곳(웹, Steam)에서는 아니라고 본다.
// 잠깐 나갔다 바로 돌아오면 방금 멈춘 게임의 소리가 아직 잡힐 수 있어, 나온다고 하면 조금 뒤에 한 번 더 묻는다
export async function otherMusic(): Promise<boolean> {
  if (platformKind() !== 'capacitor') return false;
  try {
    const p = await phoneBridge();
    if (!(await p.musicPlaying()).playing) return false;
    await new Promise((r) => setTimeout(r, 700));
    return (await p.musicPlaying()).playing;
  } catch { return false; }
}

// 휴대폰 앱을 세로로 고정한다 (경기 화면만 눕혀 볼 수 있게 푼다)
export function holdPortrait(on: boolean) {
  if (platformKind() !== 'capacitor') return;
  void phoneBridge().then((p) => p.portrait({ on })).catch(() => {});
}

// ---------- Steam ----------

export const unlockAchievement = (key: string) => { try { window.hoopNative?.steam?.unlock(key); } catch { /* Steam이 없으면 조용히 넘긴다 */ } };
