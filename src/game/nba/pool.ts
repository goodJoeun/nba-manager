// 드래프트 풀: 2026년까지는 실제 역사(data/draft-classes.ts), 2027년부터는 이 세계가 만든 선수 (계획서 16절 3번, 2026-12-11 사용자 결정).
// 생성 풀은 세계의 시드와 그해로만 정한다. 저장하지 않고 필요할 때 다시 만든다 (같은 세계면 언제 만들어도 같다).
//
// 수준의 분포는 실제 드래프트 풀(REF: 전성기가 거의 드러난 2005~2020년)의 지명 순위별 분포를 따른다:
//   1) 지명 순위(1~60)마다 REF의 한 해를 골라, 그해 그 순위로 뽑힌 실제 선수를 본(주 본)으로 삼는다.
//      미지명으로 리그에 온 선수는 REF 한 해의 수만큼, REF의 미지명 선수 가운데서 고른다
//   2) 수준·전성기·나이·성장 곡선·늦게 오는 해(해외에 남는 선수)·기대에 못 미친 정도(ceiling)는 주 본을 조금 흔들어 쓴다.
//      그래서 순위별 수준과 나이, 대박과 실패의 몫이 실제 드래프트와 같다
//   3) 능력치의 개성·블록·성장 비중·볼 점유·슛 성향은 주 본과, 순위가 비슷한 같은 포지션의 다른 선수(부 본)를 섞는다 (MIX.other).
//      실제 선수를 이름만 바꿔 되살리지 않는다
//   4) 이름은 실제 선수들의 이름과 성을 따로 골라 잇는다 (영문과 한글을 함께 가져온다). 실제 선수와 같은 이름, 이 세계에서 이미 쓴 이름은 다시 고른다
// 실제 풀에서도 아직 다 크지 않은 선수(서른까지의 현역, 2015년 지명자부터)의 끝은 이 세계가 정한다 (settle): 데이터의 전성기는 지금까지의 기록으로
// 내다본 기대값이라 그대로 쓰면 스타가 실제의 절반만 나온다. 비슷한 처지였던 선수들이 그 뒤 실제로 얼마나 컸는지의 분포(outlook)에서 세계마다 하나를 고른다.
// 전성기 나이와 하락 나이도 그만큼 컸던 실제 선수의 것을 쓴다 (내다본 값은 모두 27세·31세라, 후보 선수까지 오래 버텨 리그가 부풀었다).
// 예상 지명 순위(mock)는 주 본의 실제 지명 순위다. 실제 선수의 실제 지명 순위처럼 드래프트 평판이 참고한다 (draft.ts byPickOf)
import { makeRng, type Rng } from '../rng.ts';
import { RATING_KEYS } from '../team/generate.ts';
import { DRAFT_CLASSES } from './data/draft-classes.ts';
import { ROSTERS_1984 } from './data/rosters-1984.ts';
import type { Ratings } from '../types.ts';
import type { DraftClass, ProspectSpec } from './types.ts';

// 실제 선수가 나오는 마지막 드래프트
export const REAL_LAST_DRAFT = Math.max(...Object.keys(DRAFT_CLASSES).map(Number));

export const POOL = {
  ref: [2005, 2020] as [number, number], // 본으로 쓰는 실제 드래프트의 해
  picks: 60, // 지명 순위마다 한 명 (2라운드)
  near: 6, // 부 본: 주 본과 지명 순위가 이만큼 안
  other: [0.2, 0.4] as [number, number], // 부 본을 섞는 몫 (이 사이에서 고른다)
  noise: { level: 1.5, peak: 1, tweak: 1.5 }, // 주 본에서 흔드는 정도 (표준편차). 전성기를 크게 흔들면 위쪽 꼬리가 실제보다 두꺼워진다 (이 세계에서 선수가 들어올 때 draft.ts rollPeak가 한 번 더 흔든다)
  firstFrom: 1995, // 이름은 이 해부터의 드래프트 풀에서 (요즘 이름), 성은 모든 실제 선수에서
};

// 아직 다 크지 않은 실제 선수의 전성기를 고르는 법
export const OUTLOOK = {
  at: [0.02, 0.1, 0.25, 0.5, 0.75, 0.9, 0.98], // outlook에 적힌 값들의 분위 (scripts/nba/build-data.ts OUTLOOK.at과 같다)
  short: 7, // 로터리 지명자가 기대(hope)에 이보다 더 못 미치면 다른 해의 '기대에 못 미친 선수'처럼 기대치를 적는다 (build-data.ts CEILING_GAP과 같다)
  injury: 0.5, // 그 까닭이 부상인 몫 (1996~2016년 지명자의 실제 몫. 까닭이 이미 드러난 선수는 그대로 둔다)
  curves: [2000, 2014] as [number, number], // 전성기 나이·하락 나이를 빌려 오는 실제 드래프트의 해 (커리어가 거의 드러난 해)
  now: 2026, // 데이터가 아는 마지막 시즌: 그때까지 뛰고 있는 선수다
};

interface Template { spec: ProspectSpec; year: number }

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const round2 = (x: number) => Math.round(x * 100) / 100;

let refCache: { byPick: Template[][]; undrafted: Template[]; undraftedCounts: number[]; all: Template[] } | null = null;
function reference() {
  if (refCache) return refCache;
  const byPick: Template[][] = Array.from({ length: POOL.picks + 1 }, () => []);
  const undrafted: Template[] = [];
  const undraftedCounts: number[] = [];
  const all: Template[] = [];
  for (let year = POOL.ref[0]; year <= POOL.ref[1]; year++) {
    const cls = DRAFT_CLASSES[year];
    if (!cls) continue;
    let n = 0;
    for (const spec of cls.prospects) {
      const t = { spec, year };
      all.push(t);
      const pick = spec.real?.pick;
      if (pick == null) { undrafted.push(t); n++; } else if (pick <= POOL.picks) byPick[pick].push(t);
    }
    undraftedCounts.push(n);
  }
  return (refCache = { byPick, undrafted, undraftedCounts, all });
}

// 이름: [영문, 한글] 짝. 영문과 한글이 모두 두 낱말인 실제 선수에게서만 가져온다 (한글 표기가 영문과 낱말마다 맞는다)
let nameCache: { first: [string, string][]; last: [string, string][]; real: Set<string> } | null = null;
function names() {
  if (nameCache) return nameCache;
  const first: [string, string][] = [], last: [string, string][] = [], real = new Set<string>();
  const add = (spec: { name: { kr: string; en: string } }, withFirst: boolean) => {
    real.add(spec.name.en);
    const e = spec.name.en.split(' '), k = (spec.name.kr || '').split(' ');
    if (e.length !== 2 || k.length !== 2 || !k.every(Boolean) || !/^[A-Za-z'.-]+$/.test(e.join(''))) return;
    if (withFirst) first.push([e[0], k[0]]);
    last.push([e[1], k[1]]);
  };
  for (const s of ROSTERS_1984) add(s, false);
  for (const [y, cls] of Object.entries(DRAFT_CLASSES)) for (const s of cls.prospects) add(s, Number(y) >= POOL.firstFrom);
  return (nameCache = { first, last, real });
}

const pickOne = <T>(rng: Rng, xs: T[]) => xs[Math.floor(rng.next() * xs.length)];
const mix = (a: number | undefined, b: number | undefined, w: number, none = 0) => (a ?? none) * (1 - w) + (b ?? none) * w;

// 나이 곡선의 본: 커리어가 드러난 실제 선수의 [드래프트 나이, 전성기, 전성기 나이, 하락 나이]
let curveCache: [number, number, number, number][] | null = null;
const knownCurves = () => (curveCache ??= Array.from({ length: OUTLOOK.curves[1] - OUTLOOK.curves[0] + 1 }, (_, i) => DRAFT_CLASSES[OUTLOOK.curves[0] + i].prospects).flat()
  .filter((s) => !s.outlook && !s.estimated).map((s) => [s.age, s.peak, s.peakAge, s.declineAge]));

// 아직 역사가 끝나지 않은 실제 선수의 이 세계에서의 전성기. 끝난 선수는 그대로 둔다
function settle(rng: Rng, spec: ProspectSpec, year: number): ProspectSpec {
  if (!spec.outlook) return spec;
  const at = OUTLOOK.at, u = clamp(rng.next(), at[0], at[at.length - 1]);
  let i = 0;
  while (i < at.length - 2 && u > at[i + 1]) i++;
  const peak = Math.round(spec.outlook[i] + ((spec.outlook[i + 1] - spec.outlook[i]) * (u - at[i])) / (at[i + 1] - at[i]));
  const injury = rng.chance(OUTLOOK.injury);
  const out: ProspectSpec = { ...spec, peak, expected: spec.peak };
  delete out.ceiling; delete out.shortfall;
  if (spec.hope != null && peak < spec.hope - OUTLOOK.short) { out.ceiling = spec.hope; out.shortfall = spec.shortfall ?? (injury ? 'injury' : 'other'); }
  // 나이 곡선: 드래프트 나이와 전성기가 가장 비슷한 선수들 가운데 하나에게서. 다만 지금도 뛰고 있으니 하락은 지금 나이부터이고, 더 클 선수의 전성기는 아직 오지 않았다
  const near = knownCurves().map((k) => ({ k, d: Math.abs(k[0] - spec.age) + Math.abs(k[1] - peak) / 2 })).sort((a, b) => a.d - b.d).slice(0, 25);
  const [, , peakAge, declineAge] = pickOne(rng, near).k;
  const age = spec.age + OUTLOOK.now - year;
  out.peakAge = peak > spec.outlook[0] ? Math.max(peakAge, Math.min(age, 28)) : peakAge;
  out.declineAge = Math.max(declineAge, out.peakAge + 1, age);
  return out;
}

// 주 본과 부 본으로 한 명을 만든다
function makeProspect(rng: Rng, id: string, year: number, main: Template, other: Template | undefined, name: { kr: string; en: string }): ProspectSpec {
  const a = settle(rng, main.spec, main.year), b = other?.spec;
  const w = b ? POOL.other[0] + rng.next() * (POOL.other[1] - POOL.other[0]) : 0;
  const tweaks: Partial<Ratings> = {};
  for (const k of RATING_KEYS) {
    const v = Math.round(mix(a.tweaks[k], b?.tweaks[k], w) + rng.gauss(0, POOL.noise.tweak));
    if (v) tweaks[k] = v;
  }
  const level = Math.round(clamp(a.level + rng.gauss(0, POOL.noise.level), 20, 90));
  const shift = rng.gauss(0, POOL.noise.peak);
  const peak = Math.round(clamp(a.peak + shift, 30, 99));
  const spec: ProspectSpec = {
    id, name, pos: a.pos, age: a.age, level, peak, peakAge: a.peakAge, declineAge: a.declineAge, consistency: a.consistency, tweaks, gen: true,
  };
  if (a.real) spec.mock = a.real.pick;
  if (a.ceiling) { spec.ceiling = Math.round(clamp(a.ceiling + shift, peak, 99)); spec.shortfall = a.shortfall; }
  if (a.arrives && a.arrives > main.year) spec.arrives = year + (a.arrives - main.year);
  if (a.blk != null) spec.blk = Math.round(clamp(mix(a.blk, b?.blk ?? a.blk, w), 5, 99));
  if (a.grow) spec.grow = b?.grow ? a.grow.map((x, i) => round2(mix(x, b.grow![i], w))) : [...a.grow];
  if (a.ball) spec.ball = b?.ball ? [round2(mix(a.ball[0], b.ball[0], w)), round2(mix(a.ball[1], b.ball[1], w))] : [...a.ball];
  for (const k of ['shots', 'steals', 'threes', 'fouls'] as const) {
    if (a[k] == null && b?.[k] == null) continue;
    const v = round2(mix(a[k], b?.[k], w, 1));
    if (v !== 1) spec[k] = v;
  }
  if (a.byAge) spec.byAge = a.byAge;
  return spec;
}

// 부 본: 같은 포지션, 지명 순위가 비슷한 (미지명이면 미지명이거나 늦은 순위의) REF 선수
function otherOf(rng: Rng, main: Template): Template | undefined {
  const ref = reference();
  const pick = main.spec.real?.pick;
  const near = (t: Template) => {
    if (t === main || t.spec.pos !== main.spec.pos) return false;
    const p = t.spec.real?.pick;
    return pick == null ? p == null || p > POOL.picks - 2 * POOL.near : p != null && Math.abs(p - pick) <= POOL.near;
  };
  const xs = ref.all.filter(near);
  return xs.length ? pickOne(rng, xs) : undefined;
}

// 이 세계에서 아직 쓰지 않은 이름
export function nameFor(rng: Rng, used: Set<string>): { kr: string; en: string } {
  const { first, last, real } = names();
  for (let tries = 0; ; tries++) {
    const f = pickOne(rng, first), l = pickOne(rng, last);
    const en = `${f[0]} ${l[0]}`;
    if (f[0] === l[0] || real.has(en) || used.has(en)) { if (tries < 200) continue; }
    used.add(en);
    return { en, kr: `${f[1]} ${l[1]}` };
  }
}

const seedOf = (seed: number, year: number) => (Math.imul(seed ^ 0x5bd1e995, 2654435761) + Math.imul(year, 40503)) >>> 0;

// 생성 풀 하나 (year > REAL_LAST_DRAFT). used: 이 세계에서 이미 쓴 이름 (앞선 해의 생성 풀)
function generate(seed: number, year: number, used: Set<string>): DraftClass {
  const rng = makeRng(seedOf(seed, year));
  const ref = reference();
  const mains: Template[] = [];
  for (let pick = 1; pick <= POOL.picks; pick++) if (ref.byPick[pick].length) mains.push(pickOne(rng, ref.byPick[pick]));
  const undrafted = [...ref.undrafted];
  const count = pickOne(rng, ref.undraftedCounts);
  for (let i = 0; i < count && undrafted.length; i++) mains.push(undrafted.splice(Math.floor(rng.next() * undrafted.length), 1)[0]);
  const prospects = mains.map((main, i) => makeProspect(rng, `g${year}${String(i + 1).padStart(2, '0')}`, year, main, otherOf(rng, main), nameFor(rng, used)));
  return { year, prospects };
}

const generated = new Map<string, { cls: DraftClass; used: Set<string> }>();
const settled = new Map<string, DraftClass>();

// 그해의 드래프트 풀: 실제 역사(2026년까지, 아직 전성기가 오지 않은 선수의 전성기만 세계마다 다르다) 또는 이 세계의 생성 풀.
// 1984년(이미 끝난 채 시작한다)과 그 전은 없다
export function draftClass(seed: number, year: number): DraftClass | undefined {
  const key = `${seed}-${year}`;
  if (year <= REAL_LAST_DRAFT) {
    const real = DRAFT_CLASSES[year];
    if (!real?.prospects.some((s) => s.outlook)) return real;
    const hit = settled.get(key);
    if (hit) return hit;
    const rng = makeRng(seedOf(seed, year));
    const cls = { ...real, prospects: real.prospects.map((s) => settle(rng, s, year)) };
    settled.set(key, cls);
    return cls;
  }
  const hit = generated.get(key);
  if (hit) return hit.cls;
  const used = new Set(year - 1 > REAL_LAST_DRAFT ? generatedNames(seed, year - 1) : []);
  const cls = generate(seed, year, used);
  generated.set(key, { cls, used });
  return cls;
}
// 이 세계의 생성 풀에서 year까지 쓴 이름 (영문)
function generatedNames(seed: number, year: number): Set<string> {
  draftClass(seed, year);
  return generated.get(`${seed}-${year}`)!.used;
}
