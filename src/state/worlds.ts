// 세계 고르기 (RELEASE_PLAN.md 3.4절): 기본 세계, 무작위 세계, 사용자가 불러오거나 고친 세계.
// 기본 세계는 앱에 싣는다 (worlds/default.pack.json). 나머지 팩은 저장소(platform store)에 'pack:<id>'로 두고, 목록의 요약은 localStorage에 둔다.
// 세이브는 시작한 팩의 id·rev를 적어 두고(NbaCareer.pack), 열 때 그 팩을 찾아 연다.
import DEFAULT from '../../worlds/default.pack.json';
import { makeWorld } from '@/game/gen/warm';
import { checkPack, type PackCheck } from '@/game/world/validate';
import { openWorld, worldOpen, world } from '@/game/world/world';
import type { WorldPack } from '@/game/world/pack';
import { store } from '@/platform';
import { readJson, writeJson } from './store';

export const DEFAULT_ID = 'default';
const LIST_KEY = 'hoop-worlds-v1';
const packKey = (id: string) => `pack:${id}`;

export interface WorldInfo {
  id: string; rev: number; title: string; note?: string; startSeason: number; teams: number; players: number;
  builtin?: boolean; kind: 'default' | 'random' | 'custom'; real?: boolean; // real: 실제 역사(history)가 있는 팩
  added?: string;
}

let defaultPack: WorldPack | null = null;
export function builtinDefault(): WorldPack {
  if (defaultPack) return defaultPack;
  const r = checkPack(DEFAULT);
  if (!r.ok) throw new Error(`기본 세계가 검증을 통과하지 못했다: ${r.errors[0]}`);
  return (defaultPack = r.pack!);
}

export const infoOf = (p: WorldPack, extra: Partial<WorldInfo> = {}): WorldInfo => ({
  id: p.id, rev: p.rev, title: p.title.kr || p.title.en, note: p.note, startSeason: p.startSeason,
  teams: p.franchises.filter((f) => f.from <= p.startSeason).length, players: p.rosters.length,
  kind: p.id === DEFAULT_ID ? 'default' : p.id.startsWith('random-') ? 'random' : 'custom',
  ...(p.history && Object.keys(p.history).length ? { real: true } : {}),
  ...extra,
});

export function listWorlds(): WorldInfo[] {
  const saved = readJson<WorldInfo[]>(LIST_KEY, []).filter((x) => x.id !== DEFAULT_ID);
  return [{ ...infoOf(builtinDefault()), builtin: true }, ...saved];
}
function writeList(list: WorldInfo[]) { writeJson(LIST_KEY, list.filter((x) => !x.builtin)); }

export async function loadPack(id: string): Promise<WorldPack | null> {
  if (id === DEFAULT_ID) return builtinDefault();
  const raw = await store.read<WorldPack>(packKey(id));
  if (raw) return raw;
  // 무작위 세계는 시드에서 다시 만들 수 있다 (저장소가 비었어도)
  const m = /^random-(\d+)$/.exec(id);
  if (m) { const p = makeWorld({ seed: Number(m[1]) }); await savePack(p); return p; }
  return null;
}

export async function savePack(p: WorldPack): Promise<boolean> {
  if (p.id === DEFAULT_ID) return true;
  const ok = await store.write(packKey(p.id), p);
  if (ok) {
    const list = listWorlds().filter((x) => x.id !== p.id);
    list.push(infoOf(p, { added: new Date().toISOString().slice(0, 10) }));
    writeList(list);
  }
  return ok;
}

export async function deletePack(id: string) {
  if (id === DEFAULT_ID) return;
  await store.remove(packKey(id));
  writeList(listWorlds().filter((x) => x.id !== id));
}

// 파일에서 불러온 팩: 검증하고, 기본 세계의 id를 쓰면 새 id를 준다. 같은 id가 있으면 덮어쓴다 (rev를 올린다)
export async function importPack(text: string): Promise<PackCheck> {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, errors: ['JSON으로 읽지 못했다. 파일이 깨졌거나 팩 파일이 아니다'], warnings: [] }; }
  const r = checkPack(raw);
  if (!r.ok) return r;
  const p = r.pack!;
  if (p.id === DEFAULT_ID || /^random-\d+$/.test(p.id)) p.id = `custom-${Date.now().toString(36)}`;
  const before = await store.read<WorldPack>(packKey(p.id));
  if (before && before.rev >= p.rev) p.rev = before.rev + 1;
  if (!(await savePack(p))) return { ok: false, errors: ['팩을 저장하지 못했다. 저장 공간을 확인해 주세요'], warnings: r.warnings };
  return r;
}

export function randomWorld(): WorldPack {
  return makeWorld({ seed: Math.floor(Math.random() * 900000) + 1000 });
}

// 세계를 연다 (새 게임·세이브 열기 전에)
export async function openWorldById(id: string): Promise<WorldPack | null> {
  if (worldOpen() && world().id === id) return world();
  const p = await loadPack(id);
  if (p) openWorld(p);
  return p;
}

