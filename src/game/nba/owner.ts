// 구단주: 올해 목표, 신임, 해임과 다른 구단의 제안 (계획서 11절, 16절 8번).
// 목표는 개막 전 기대치의 콘퍼런스 순위로 정한다. 기대치는 전력(종합 상위 8명의 평균) 0.7과 구단 수준 0.3을 더한 것으로, 둘 다 리그 안의
// 표준 점수다 (고교 판 goalFor와 같은 비중). 표는 AI끼리만 도는 리그 두 개의 31시즌(1,860 구단-시즌)에서 기대 순위별 실제 성적으로 맞췄다.
// AI 구단만큼 운영하면 30승·플레이오프 목표는 7할 남짓, 2라운드는 6할, 콘퍼런스 결승·파이널은 절반쯤 이룬다 (docs/PROGRESS.md).
// 신임은 시즌이 끝날 때 목표와 견줘 오르내리고, '해임 있음'으로 시작한 게임에서 바닥나면 해임된다. 해임되면 기대치가 낮은 구단 셋이 제안을 낸다.
// 리그의 난수를 쓰지 않는다: 해임되지 않는 한 목표와 신임이 있어도 세계는 같다
import type { NbaCareer, OwnerGoal, OwnerReview, SeasonSummary } from './types.ts';
import { ovrOf } from './player.ts';
import { alignmentOf, franchisesIn } from './data/franchises.ts';

// 성적 등급 (0~6)을 결과로 말할 때와 목표로 줄 때의 말
export const RESULT = ['30승 미만', '30승 이상', '플레이오프 1라운드 탈락', '플레이오프 2라운드 탈락', '콘퍼런스 결승 탈락', '파이널 준우승', '우승'];
export const GOAL_LABEL = ['재건: 성적은 묻지 않는다', '30승 이상', '플레이오프 진출', '플레이오프 2라운드 진출', '콘퍼런스 결승 진출', '파이널 진출', '우승'];

export const OWNER = {
  weight: { strength: 0.7, prestige: 0.3 },
  rebuild: -1.25, // 기대치(표준 점수)가 이보다 낮으면 성적을 묻지 않는다 (재건하는 해). AI 리그에서 구단-시즌의 11%
  rebuildYears: 2, // 재건은 두 해까지 봐준다: 앞의 두 시즌이 모두 재건이었으면 적어도 30승을 묻는다
  // 콘퍼런스 기대 1위의 목표: 기대치에 따라 우승·파이널·콘퍼런스 결승, 그 밖은 2라운드.
  // 1.4·1.8은 AI 리그에서 맞췄고(콘퍼런스 결승 0.6, 파이널 0.46), 2.4의 우승은 표본이 적어(9시즌) 손으로 정했다: 그만큼 몰린 팀에게는 구단주가 우승을 바란다
  top: [[2.4, 6], [1.8, 5], [1.4, 4]] as [number, number][],
  second: 3, // 기대 2~3위: 2라운드
  playoffRank: 8, // 기대 8위까지: 플레이오프. 그 아래는 30승
  tank: 20, // 30승 목표에 20승도 못 하면 크게 못 미친 것으로 본다 (일부러 지는 것을 막는다)
  // 평가에 따른 신임 변화. AI만큼 하면 시즌당 평균 +2, 100구단-시즌에 한 번쯤 해임된다. 넷에 하나꼴로 한 등급 못 하는 감독은 40구단-시즌에 한 번,
  // 해마다 크게 못 미치면 세 시즌째에 해임된다 (50 → 28 → 6 → 0)
  change: { 2: 15, 1: 10, 0: 5, [-1]: -12, [-2]: -22 } as Record<number, number>,
  start: 50, warn: 25, // 처음과 새 구단의 신임, 경고하는 선
  jobs: 3, pool: 0.4, // 해임되면 기대치 하위 40%의 구단 가운데 셋이 제안한다
  half: 41, // 이만큼 치르면 구단주가 중간 점검 연락을 한다
  judgeAfter: 10, // 이만큼 치른 뒤부터 목표까지의 형편을 가늠한다
  // 구단주의 압박 (people.ts의 사건): 성적을 묻는 목표에 못 미치는 형편이면 이만큼 치른 사이에 한 번 연락한다.
  // 목표를 약속하면 신임이 now만큼 오르고, 시즌이 끝나 목표에 못 미치면 평가에서 miss만큼 더 깎인다. 설득은 상위 여덟 명 가운데 young세 이하가 많을수록 먹힌다
  call: { from: 20, to: 70, young: 24 },
  pledge: { now: 3, miss: -8 },
};

export const VERDICT: Record<number, string> = {
  2: '목표를 크게 넘어섰습니다. 구단주가 크게 만족합니다.',
  1: '목표를 넘어섰습니다. 구단주가 만족합니다.',
  0: '목표를 이뤘습니다.',
  [-1]: '목표에 조금 못 미쳤습니다. 구단주의 기대가 식고 있습니다.',
  [-2]: '목표에 크게 못 미쳤습니다. 구단주가 실망했습니다.',
};

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
const unitHash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 2 ** 32; };
const clubs = (c: NbaCareer) => franchisesIn(c.season).filter((f) => c.teams[f.id]).map((f) => ({ id: f.id, conf: alignmentOf(f, c.season).conference }));

// 구단마다의 기대치: 전력과 구단 수준의 리그 안 표준 점수를 0.7 : 0.3으로 더한다
export function expectations(c: NbaCareer): Map<string, number> {
  const ids = clubs(c).map((x) => x.id);
  const z = (xs: number[]) => { const m = mean(xs), sd = Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) || 1; return xs.map((x) => (x - m) / sd); };
  const zs = z(ids.map((id) => mean(c.teams[id].players.map(ovrOf).sort((a, b) => b - a).slice(0, 8))));
  const zp = z(ids.map((id) => c.teams[id].prestige));
  return new Map(ids.map((id, i) => [id, OWNER.weight.strength * zs[i] + OWNER.weight.prestige * zp[i]]));
}

// 이 구단을 맡은 감독에게 구단주가 줄 올해 목표. 구단 고르기 화면은 맡기 전의 구단에도 쓴다
export function goalFor(c: NbaCareer, id: string): OwnerGoal {
  const e = expectations(c);
  const list = clubs(c);
  const conf = list.find((x) => x.id === id)?.conf;
  const peers = list.filter((x) => x.conf === conf);
  const me = e.get(id) ?? 0;
  const rank = peers.filter((x) => (e.get(x.id) ?? 0) > me).length + 1;
  let tier = me < OWNER.rebuild ? 0 : rank === 1 ? OWNER.top.find(([at]) => me >= at)?.[1] ?? 3 : rank <= OWNER.second ? 3 : rank <= OWNER.playoffRank ? 2 : 1;
  // 같은 구단에서 재건이 이어졌으면 더는 봐주지 않는다
  const past = (c.reviews ?? []).filter((r) => r.season < c.season).slice(-OWNER.rebuildYears);
  if (tier === 0 && past.length === OWNER.rebuildYears && past.every((r) => r.team === id && r.goal === 0)) tier = 1;
  return { season: c.season, team: id, tier, rank, of: peers.length, e: me };
}

// 시즌 결산의 한 줄에서 성적 등급: 플레이오프 라운드(1~4, 우승 5)에 1을 더하고, 못 나갔으면 30승을 넘었는지
export const resultOf = (line: { wins: number; round?: number }) => (line.round ? line.round + 1 : line.wins >= 30 ? 1 : 0);

export function gradeOf(goal: number, result: number, wins: number) {
  if (goal === 1 && result === 0 && wins < OWNER.tank) return -2;
  const d = result - goal;
  return d >= 2 ? 2 : d === 1 ? 1 : d === 0 ? 0 : d === -1 ? -1 : -2;
}

// 시즌이 끝나면 구단주가 평가한다: 신임을 바꾸고 평가를 남긴다. 해임 있음으로 시작한 게임에서 신임이 바닥나면 fired
export function reviewSeason(c: NbaCareer, s: SeasonSummary): OwnerReview | null {
  const id = c.userTeamId, goal = c.goal;
  if (!id || !goal || goal.season !== s.season || goal.team !== id) return null;
  const line = s.standings.find((x) => x.teamId === id);
  if (!line) return null;
  const result = resultOf(line);
  const grade = gradeOf(goal.tier, result, line.wins);
  const before = c.trust ?? OWNER.start;
  const pledged = c.ownerCall?.season === s.season && !!c.ownerCall.pledge; // 시즌 중에 목표를 약속했다
  const trust = clamp(before + OWNER.change[grade] + (pledged && grade < 0 ? OWNER.pledge.miss : 0), 0, 100);
  const review: OwnerReview = { season: s.season, team: id, goal: goal.tier, result, wins: line.wins, losses: line.losses, grade, change: trust - before, trust };
  if (pledged) review.pledge = grade < 0 ? 'broken' : 'kept';
  if (c.firing && trust <= 0) review.fired = true;
  c.trust = trust;
  (c.reviews ??= []).push(review);
  return review;
}

// 해임된 감독에게 제안하는 구단: 기대치 하위 40% 가운데 셋 (시드와 시즌으로 정해 다시 불러도 같다). 기대치가 높은 순서로
export function jobOffers(c: NbaCareer, from: string): string[] {
  const e = expectations(c);
  const ids = [...e.keys()].filter((id) => id !== from).sort((a, b) => e.get(a)! - e.get(b)!);
  const pool = ids.slice(0, Math.max(OWNER.jobs, Math.round(ids.length * OWNER.pool)));
  return pool.sort((a, b) => unitHash(`${c.seed}:job:${c.season}:${a}`) - unitHash(`${c.seed}:job:${c.season}:${b}`))
    .slice(0, OWNER.jobs).sort((a, b) => e.get(b)! - e.get(a)!);
}

// 신임의 말과 색
export const trustLabel = (t: number) => (t >= 80 ? '굳건함' : t >= 60 ? '좋음' : t >= 40 ? '보통' : t >= OWNER.warn ? '흔들림' : '위태로움');
export const trustTone = (t: number) => (t >= 60 ? 'good' : t >= 40 ? '' : 'bad');

// 우리 구단이 치른 경기 수
export const gamesPlayed = (c: NbaCareer) => { const r = c.userTeamId ? c.standings[c.userTeamId] : undefined; return r ? r.w + r.l : 0; };

// 정규 시즌 중 목표까지의 형편: 콘퍼런스 순위(승률 순)와 82경기로 늘린 승수로 본다. 플레이오프 목표는 시드로 가늠한다 (2라운드는 4위, 콘퍼런스 결승은 2위, 그 위는 1위).
// 열 경기를 치르기 전에는 가늠하지 않는다 (0승 3패로 '못 미친다'고 하면 성급하다)
export function goalStatus(c: NbaCareer): { tone: 'good' | '' | 'bad'; text: string; rank: number; pace: number } | null {
  const goal = c.goal, id = c.userTeamId;
  if (!goal || !id || goal.season !== c.season || goal.team !== id || c.phase !== 'regular') return null;
  const r = c.standings[id];
  const gp = r ? r.w + r.l : 0;
  if (gp < OWNER.judgeAfter) return null;
  const pct = (x: { w: number; l: number }) => x.w / Math.max(1, x.w + x.l);
  const conf = clubs(c).find((x) => x.id === id)?.conf;
  const peers = clubs(c).filter((x) => x.conf === conf).map((x) => c.standings[x.id]).filter(Boolean);
  const rank = peers.filter((x) => pct(x) > pct(r)).length + 1;
  const pace = Math.round(pct(r) * 82);
  if (goal.tier === 0) return { tone: '', text: '성적보다 젊은 선수들의 성장을 봅니다', rank, pace };
  if (goal.tier === 1) return pace >= 41 ? { tone: 'good', text: '기대 이상입니다', rank, pace } : pace >= 30 ? { tone: '', text: '목표대로 가고 있습니다', rank, pace } : { tone: 'bad', text: '이대로면 목표에 못 미칩니다', rank, pace };
  const need = [0, 0, 8, 4, 2, 1, 1][goal.tier], ahead = [0, 0, 4, 2, 1, 0, 0][goal.tier];
  return rank <= ahead ? { tone: 'good', text: '기대 이상입니다', rank, pace }
    : rank <= need ? { tone: '', text: '목표대로 가고 있습니다', rank, pace }
    : { tone: 'bad', text: '이대로면 목표에 못 미칩니다', rank, pace };
}
