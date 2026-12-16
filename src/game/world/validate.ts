// 팩 검증 (RELEASE_PLAN.md 3.3절). 불러올 때 돈다. 잘못된 곳을 모두 모아 위치와 함께 한국어로 돌려준다.
// 사용자가 꼭 적어야 하는 선수 필드는 이름·포지션·나이·수준·전성기·전성기 나이·하락 나이뿐이다. 나머지는 여기서 기본값을 채운다.
import { seasonRules } from '../nba/rules.ts';
import { PACK_FORMAT, PACK_VERSION, upgradePack, type PackRoster, type WorldFranchise, type WorldPack } from './pack.ts';

export interface PackCheck { ok: boolean; errors: string[]; warnings: string[]; pack?: WorldPack }

const CONFS = ['east', 'west'];
const DIVS = ['atlantic', 'central', 'midwest', 'pacific', 'southeast', 'northwest', 'southwest'];
const COLOR = /^#[0-9a-fA-F]{6}$/;
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isName = (x: unknown) => isObj(x) && typeof x.kr === 'string' && typeof x.en === 'string' && (x.kr.trim() !== '' || x.en.trim() !== '');

// 구단 수의 범위: 일정(schedule.ts)과 플레이오프(playoffs.ts)가 견디는 만큼 (3.3절)
export const TEAMS_RANGE = [23, 30] as const;

export function checkPack(raw: unknown): PackCheck {
  const errors: string[] = [], warnings: string[] = [];
  const err = (where: string, msg: string) => errors.push(`${where}: ${msg}`);
  if (!isObj(raw)) return { ok: false, errors: ['팩이 JSON 객체가 아니다'], warnings };
  if (raw.format !== PACK_FORMAT) err('format', `'${PACK_FORMAT}'이어야 한다 (지금 ${JSON.stringify(raw.format)})`);
  if (!isNum(raw.version)) err('version', '숫자여야 한다');
  else if (raw.version > PACK_VERSION) err('version', `이 앱이 모르는 판(${raw.version})이다. 앱을 업데이트해 주세요`);
  if (errors.length) return { ok: false, errors, warnings };

  const pack = upgradePack(structuredClone(raw) as unknown as WorldPack);
  if (typeof pack.id !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(pack.id)) err('id', '영문·숫자·.-_ 로 된 64자 안의 문자열이어야 한다');
  if (!isNum(pack.rev)) pack.rev = 1;
  if (!isName(pack.title)) err('title', '{ kr, en } 이름이어야 한다');
  if (!isObj(pack.league) || !isName(pack.league.name) || typeof pack.league.short !== 'string') err('league', '{ name: { kr, en }, short } 이어야 한다');
  if (!isNum(pack.startSeason) || pack.startSeason < 1950 || pack.startSeason > 2200) err('startSeason', '1950~2200 사이의 해여야 한다');
  if (pack.lastSeason != null && (!isNum(pack.lastSeason) || pack.lastSeason < pack.startSeason)) err('lastSeason', '시작 시즌보다 앞일 수 없다');
  if (pack.realUntil != null && !isNum(pack.realUntil)) err('realUntil', '숫자여야 한다');
  if (!Array.isArray(pack.franchises)) err('franchises', '배열이어야 한다');
  if (!Array.isArray(pack.rosters)) err('rosters', '배열이어야 한다');
  if (errors.length) return { ok: false, errors, warnings };

  // ---- 구단 ----
  const ids = new Set<string>();
  pack.franchises.forEach((f: WorldFranchise, i) => {
    const at = `franchises[${i}]${isObj(f) && typeof f.id === 'string' ? ` ${f.id}` : ''}`;
    if (!isObj(f)) return err(at, '객체여야 한다');
    if (typeof f.id !== 'string' || !/^[A-Za-z0-9_-]{1,8}$/.test(f.id)) err(at, 'id는 영문·숫자 8자 안이어야 한다');
    else if (ids.has(f.id)) err(at, `id ${f.id}가 겹친다`);
    else ids.add(f.id);
    if (!isName(f.city)) err(at, 'city는 { kr, en } 이름이어야 한다');
    if (!isName(f.name)) err(at, 'name은 { kr, en } 이름이어야 한다');
    if (!CONFS.includes(f.conference)) err(at, `conference는 ${CONFS.join('·')} 가운데 하나다`);
    if (!DIVS.includes(f.division)) err(at, `division은 ${DIVS.join('·')} 가운데 하나다`);
    if (f.from == null) f.from = pack.startSeason;
    else if (!isNum(f.from)) err(at, 'from은 해(숫자)여야 한다');
    if (f.tradition != null && (!isNum(f.tradition) || f.tradition < 0 || f.tradition > 100)) err(at, `구단 수준(tradition ${f.tradition})은 0~100이다`);
    if (f.look) {
      if (typeof f.look.abbr !== 'string' || f.look.abbr.length < 1 || f.look.abbr.length > 4) err(at, '약칭(look.abbr)은 1~4자다');
      if (!Array.isArray(f.look.colors) || f.look.colors.length !== 2 || !f.look.colors.every((c) => COLOR.test(c))) err(at, '색(look.colors)은 #rrggbb 두 개다');
    }
  });
  const starting = pack.franchises.filter((f) => isObj(f) && f.from <= pack.startSeason);
  if (starting.length < TEAMS_RANGE[0] || starting.length > TEAMS_RANGE[1]) err('franchises', `시작 시즌의 구단은 ${TEAMS_RANGE[0]}~${TEAMS_RANGE[1]}개여야 한다 (지금 ${starting.length}개)`);
  const east = starting.filter((f) => f.conference === 'east').length;
  if (starting.length && Math.abs(east - (starting.length - east)) > 1) err('franchises', `두 콘퍼런스의 구단 수가 맞지 않는다 (동부 ${east}, 서부 ${starting.length - east})`);

  // ---- 선수 ----
  const pids = new Set<string>();
  const per: Record<string, number> = {};
  pack.rosters.forEach((p: PackRoster, i) => {
    const label = isObj(p) && isName(p.name) ? ` ${(p.name.kr || p.name.en)}` : '';
    const at = `rosters[${i}]${label}`;
    if (!isObj(p)) return err(at, '객체여야 한다');
    if (!isName(p.name)) err(at, '이름은 { kr, en }이어야 한다');
    if (typeof p.id !== 'string' || !p.id) p.id = `p${i + 1}`;
    if (pids.has(p.id)) err(at, `선수 id ${p.id}가 겹친다`);
    pids.add(p.id);
    if (typeof p.teamId !== 'string' || !ids.has(p.teamId)) err(at, `없는 구단(${p.teamId})이다`);
    else per[p.teamId] = (per[p.teamId] ?? 0) + 1;
    if (!isNum(p.pos) || p.pos < 1 || p.pos > 5 || !Number.isInteger(p.pos)) err(at, `포지션(${p.pos})은 1~5다 (1 PG … 5 C)`);
    if (!isNum(p.age) || p.age < 17 || p.age > 45) err(at, `나이(${p.age})는 17~45다`);
    if (!isNum(p.level) || p.level < 0 || p.level > 150) err(at, `수준(${p.level})은 0~150이다 (능력치 = 수준 + 포지션 원형 + 개성, 능력치마다 5~99로 자른다)`);
    if (!isNum(p.peak) || p.peak < 1 || p.peak > 99) err(at, `전성기(${p.peak})는 1~99다`);
    if (!isNum(p.peakAge) || p.peakAge < 18 || p.peakAge > 40) err(at, `전성기 나이(${p.peakAge})는 18~40이다`);
    if (!isNum(p.declineAge) || p.declineAge < 20 || p.declineAge > 45) err(at, `하락 나이(${p.declineAge})는 20~45다`);
    if (p.consistency == null) p.consistency = 50;
    if (p.tweaks == null) p.tweaks = {};
    else if (!isObj(p.tweaks) || Object.values(p.tweaks).some((v) => !isNum(v) || Math.abs(v) > 120)) err(at, '개성(tweaks)은 ±120 안의 숫자들이다');
    if (p.exp == null) p.exp = Math.max(0, Math.min(20, (p.age ?? 20) - 20));
    for (const k of ['shots', 'steals', 'threes', 'fouls'] as const) if (p[k] != null && (!isNum(p[k]) || p[k]! < 0 || p[k]! > 100)) err(at, `숨은 성향 ${k}(${p[k]})는 0~100이다 (1이 보통)`);
    if (p.contract && (!isNum(p.contract.salary) || p.contract.salary < 0 || p.contract.salary > 1 || !isNum(p.contract.years) || p.contract.years < 1 || p.contract.years > 6))
      err(at, '계약은 { salary: 캡 대비 0~1, years: 1~6 }이다');
  });
  (pack.freeAgents ?? []).forEach((p, i) => {
    const at = `freeAgents[${i}]`;
    if (!isObj(p) || !isName(p.name)) return err(at, '이름 { kr, en }이 있는 선수여야 한다');
    if (typeof p.id !== 'string' || !p.id) p.id = `fa${i + 1}`;
    if (pids.has(p.id)) err(at, `선수 id ${p.id}가 겹친다`);
    pids.add(p.id);
    p.teamId = '';
    if (!isNum(p.pos) || p.pos < 1 || p.pos > 5) err(at, '포지션은 1~5다');
    if (!isNum(p.age) || p.age < 17 || p.age > 45) err(at, '나이는 17~45다');
    if (!isNum(p.level) || p.level < 0 || p.level > 150) err(at, '수준은 0~150이다');
    if (!isNum(p.peak) || p.peak < 1 || p.peak > 99) err(at, '전성기는 1~99다');
    if (!isNum(p.peakAge) || !isNum(p.declineAge)) err(at, '전성기 나이·하락 나이가 있어야 한다');
    if (p.consistency == null) p.consistency = 50;
    if (p.tweaks == null) p.tweaks = {};
    if (p.exp == null) p.exp = Math.max(0, Math.min(20, p.age - 20));
  });
  if (!errors.length) {
    const min = seasonRules(pack.startSeason).rosterMin;
    for (const f of starting) if ((per[f.id] ?? 0) < min) err(`franchises ${f.id}`, `개막 로스터가 ${per[f.id] ?? 0}명이다 (그 시즌의 최소 ${min}명)`);
  }

  // ---- 드래프트 풀 ----
  for (const [y, cls] of Object.entries(pack.draftClasses ?? {})) {
    if (!isObj(cls) || !Array.isArray(cls.prospects)) { err(`draftClasses.${y}`, '{ year, prospects: [] }여야 한다'); continue; }
    if (cls.prospects.length < starting.length * 2) warnings.push(`draftClasses.${y}: 풀이 ${cls.prospects.length}명뿐이다 (구단 수 × 2 = ${starting.length * 2}명 아래)`);
  }

  // ---- 경고 ----
  if (pack.rosters.length) {
    const top = [...pack.rosters].map((p) => p.level).sort((a, b) => b - a).slice(0, starting.length * 8);
    const avg = top.reduce((s, x) => s + x, 0) / Math.max(1, top.length);
    if (Math.abs(avg - 72) > 5) warnings.push(`리그 평균 수준(${avg.toFixed(1)})이 기본 세계(72 안팎)와 5 넘게 다르다. 연봉·은퇴의 문턱은 이 눈금에 묶여 있어 결과가 낯설 수 있다`);
  }
  return { ok: errors.length === 0, errors, warnings, pack: errors.length ? undefined : pack };
}
