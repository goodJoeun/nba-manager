// 사용법: node scripts/release/build-templates.ts
// 생성 선수의 본 표 (RELEASE_PLAN.md 4.2절)를 src/game/gen/templates.json으로 쓴다. 앱은 이 표만 싣고 실제 드래프트 풀은 싣지 않는다.
//   - 본: 전성기가 거의 드러난 실제 드래프트(2005~2020)의 지명자·미지명 선수. id·이름·실제 지명 구단·실제 역사 필드는 없다
//   - 한 사람의 값을 그대로 옮기지 않게, 같은 포지션·비슷한 지명 순위의 이웃과 섞고 흔든다 (개성·블록·성장 비중·볼 점유·슛 성향).
//     수준·전성기·나이·곡선은 이웃과 섞지 않고 조금만 흔든다: 섞으면 분포가 좁아져 스타와 실패가 실제보다 적어진다
//   - 곡선 표: 커리어가 드러난 실제 선수(2000~2014)의 [드래프트 나이, 전성기, 전성기 나이, 하락 나이]. 순서를 섞어 둔다
// 표의 한 줄에서 특정 선수를 되짚을 수 없어야 한다. 실제 데이터를 다시 만들었으면(build-data.ts) 이 표도 다시 만든다.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DRAFT_CLASSES } from '../../data-real/draft-classes.ts';
import { makeRng } from '../../src/game/rng.ts';
import { RATING_KEYS } from '../../src/game/team/generate.ts';
import type { Template, TemplateTable } from '../../src/game/gen/templates.ts';
import type { Ratings } from '../../src/game/types.ts';

const REF: [number, number] = [2005, 2020];
const CURVES: [number, number] = [2000, 2014];
const NEAR = 4; // 이웃: 지명 순위가 이만큼 안 (미지명은 미지명끼리)
const MIX: [number, number] = [0.3, 0.5]; // 이웃을 섞는 몫
const NOISE = { level: 0.8, peak: 0.6, tweak: 1.2, small: 0.04 };

const rng = makeRng(20261216);
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const round2 = (x: number) => Math.round(x * 100) / 100;
const pickOne = <T>(xs: T[]) => xs[Math.floor(rng.next() * xs.length)];
const mix = (a: number | undefined, b: number | undefined, w: number, none = 0) => (a ?? none) * (1 - w) + (b ?? none) * w;

interface Ref { spec: (typeof DRAFT_CLASSES)[number]['prospects'][number]; year: number; pick?: number }
const refs: Ref[] = [];
for (let y = REF[0]; y <= REF[1]; y++) for (const spec of DRAFT_CLASSES[y]?.prospects ?? []) refs.push({ spec, year: y, pick: spec.real?.pick });

const rows: Template[] = refs.map((r) => {
  const a = r.spec;
  const near = refs.filter((x) => x !== r && x.spec.pos === a.pos && (r.pick == null ? x.pick == null : x.pick != null && Math.abs(x.pick - r.pick) <= NEAR));
  const b = near.length ? pickOne(near).spec : undefined;
  const w = b ? MIX[0] + rng.next() * (MIX[1] - MIX[0]) : 0;
  const tweaks: Partial<Ratings> = {};
  for (const k of RATING_KEYS) {
    const v = Math.round(mix(a.tweaks[k], b?.tweaks[k], w) + rng.gauss(0, NOISE.tweak));
    if (v) tweaks[k] = v;
  }
  const shift = rng.gauss(0, NOISE.peak);
  const t: Template = {
    year: r.year, pos: a.pos, age: a.age,
    level: Math.round(clamp(a.level + rng.gauss(0, NOISE.level), 0, 99)), // 실제 풀에는 수준 20 아래(0까지)의 신인이 148명 있다: 바닥을 올리면 신인이 세져 리그가 부푼다
    peak: Math.round(clamp(a.peak + shift, 30, 99)),
    peakAge: a.peakAge, declineAge: a.declineAge,
    consistency: Math.round(clamp(mix(a.consistency, b?.consistency, w, 50) + rng.gauss(0, 2), 20, 90)),
    tweaks,
  };
  if (r.pick != null) t.pick = r.pick;
  if (a.ceiling) { t.ceiling = Math.round(clamp(a.ceiling + shift, t.peak, 99)); if (a.shortfall) t.shortfall = a.shortfall; }
  if (a.real && a.arrives && a.arrives > r.year) t.late = a.arrives - r.year; // 지명되고도 늦게 온 햇수
  if (a.blk != null) t.blk = Math.round(clamp(mix(a.blk, b?.blk ?? a.blk, w) + rng.gauss(0, 1), 5, 99));
  if (a.grow) t.grow = a.grow.map((x, i) => round2(Math.max(0, mix(x, b?.grow?.[i] ?? x, w) + rng.gauss(0, NOISE.small))));
  if (a.ball) t.ball = [round2(clamp(mix(a.ball[0], b?.ball?.[0] ?? a.ball[0], w) + rng.gauss(0, NOISE.small), 0, 1)), round2(clamp(mix(a.ball[1], b?.ball?.[1] ?? a.ball[1], w) + rng.gauss(0, NOISE.small), 0, 1))];
  for (const k of ['shots', 'steals', 'threes', 'fouls'] as const) {
    if (a[k] == null && b?.[k] == null) continue;
    const v = round2(clamp(mix(a[k], b?.[k], w, 1) * Math.exp(rng.gauss(0, NOISE.small)), 0.2, 5));
    if (v !== 1) t[k] = v;
  }
  if (a.byAge) {
    // 나이별 성향: 이웃의 것이 있으면 값을 섞는다 (나이 점은 본의 것)
    const by: NonNullable<Template['byAge']> = {};
    for (const [k, pts] of Object.entries(a.byAge) as [keyof NonNullable<Template['byAge']>, number[]][]) {
      by[k] = pts.map((v, i) => (i % 2 === 0 ? v : round2(clamp(v * Math.exp(rng.gauss(0, NOISE.small * 2)), 0.2, 5))));
    }
    t.byAge = by;
  }
  if (a.outlook) {
    t.outlook = a.outlook.map((x) => Math.round(clamp(x + shift, 30, 99)));
    if (a.hope != null) t.hope = Math.round(clamp(a.hope + shift, 30, 99));
  }
  return t;
});

// 미지명 선수의 해마다 수 (생성 풀이 해마다 몇 명을 미지명으로 들일지)
const undrafted: number[] = [];
for (let y = REF[0]; y <= REF[1]; y++) undrafted.push(refs.filter((r) => r.year === y && r.pick == null).length);

const curves: [number, number, number, number][] = [];
for (let y = CURVES[0]; y <= CURVES[1]; y++) for (const s of DRAFT_CLASSES[y]?.prospects ?? []) if (!s.outlook && !s.estimated) curves.push([s.age, s.peak, s.peakAge, s.declineAge]);
// 곡선은 해 순서 그대로 둔다: 이름 없는 네 숫자라 되짚을 수 없고, 섞으면 settle이 가장 가까운 곡선 가운데 고르는 몫이 바뀌어 실제 팩의 세계가 달라진다

// 본의 순서도 섞는다 (해 안에서 지명 순서대로 늘어서지 않게)
for (let i = rows.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [rows[i], rows[j]] = [rows[j], rows[i]]; }

const table: TemplateTable = { ref: REF, rows, undrafted, curves };
const out = join(import.meta.dirname, '../../src/game/gen/templates.json');
writeFileSync(out, JSON.stringify(table));
console.log(`본 ${rows.length}줄 (미지명 ${rows.filter((r) => r.pick == null).length}), 곡선 ${curves.length}줄 -> src/game/gen/templates.json`);
