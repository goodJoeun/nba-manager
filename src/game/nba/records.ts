// 기록실과 결산이 쓰는 셈 (계획서 14절 기록실, 15절 5단계 결산). 상태를 바꾸지 않는다.
//   - 이 세계의 모든 선수: 뛰는 선수(아직 오지 않은 지명 선수 포함), 자유계약 선수, 은퇴한 선수를 한 꼴로 모은다
//   - 통산 순위: 이 세계(시작 시즌부터)의 정규 시즌 기록과 수상. 그 전의 실제 기록은 넣지 않는다
//   - 드래프트: 해마다 지명된 선수와 실제 지명 순위, 그 뒤의 경력
//   - 감독 생활: 시즌마다 맡은 구단과 성적, 구단주의 평가
//   - 실제 역사와 견주기: 같은 시즌들의 우승 구단, 구단별 우승, 실제의 큰 선수들이 이 세계에서 받은 상 (팩의 history. 없으면 꺼진다)
import { HONOR } from './awards.ts';
import { franchise, franchiseName, hasFranchise, leagueShort, realHistory } from '../world/world.ts';
import { ovrOf } from './player.ts';
import type { NbaCareer, NbaPlayer, OwnerReview, SeasonSummary } from './types.ts';

// 그 시즌의 구단 이름 (연고지를 옮기거나 이름을 바꾼 구단은 그때의 이름)
export const teamAt = (id: string, season: number) => (hasFranchise(id) ? franchiseName(franchise(id), season) : id);

export interface Person {
  id: string; name: string; en: string; realId?: string;
  status: 'active' | 'free' | 'retired' | 'stash'; teamId?: string; // 지금 구단 (뛰는 선수와 아직 오지 않은 지명 선수)
  from?: number; to?: number; seasons: number; // 이 세계에서 뛴 시즌 (정규 시즌에 한 경기라도)
  gp: number; pts: number; reb: number; ast: number;
  peakOvr: number; // 이 세계에서 가장 높았던 종합 (뛰는 선수는 지금 종합도 본다)
  honors: string[]; // '1986 MVP' 꼴 (앞의 해는 시즌이 끝난 해)
  draft?: NbaPlayer['draft']; real?: NbaPlayer['real'];
}

function personOf(p: NbaPlayer, status: Person['status'], teamId?: string): Person {
  const lines = p.career.filter((x) => x.gp > 0);
  const now = p.stats.gp > 0 ? p.stats : null; // 이번 시즌 (시즌이 끝나면 경력으로 넘어가 0이 된다)
  const all = now ? [...lines, now] : lines;
  const sum = (f: (x: typeof all[number]) => number) => all.reduce((s, x) => s + f(x), 0);
  const seasons = [...new Set(lines.map((x) => x.season))];
  return {
    id: p.id, name: p.name, en: p.en, realId: p.realId, status, teamId,
    from: seasons[0], to: now ? undefined : seasons.at(-1), seasons: seasons.length + (now ? 1 : 0),
    gp: sum((x) => x.gp), pts: sum((x) => x.pts), reb: sum((x) => x.orb + x.drb), ast: sum((x) => x.ast),
    peakOvr: Math.max(ovrOf(p), ...p.career.map((x) => x.ovr)),
    honors: p.honors ?? [], draft: p.draft, real: p.real,
  };
}

export function everyone(c: NbaCareer): Person[] {
  const out: Person[] = [];
  for (const t of Object.values(c.teams)) {
    for (const p of t.players) out.push(personOf(p, 'active', t.id));
    for (const p of t.stash) out.push(personOf(p, 'stash', t.id));
  }
  for (const p of c.freeAgents) out.push(personOf(p, 'free'));
  for (const r of c.retired) {
    out.push({
      id: r.id, name: r.name, en: r.en, realId: r.realId, status: 'retired',
      from: r.from, to: r.to, seasons: r.to - r.from + 1, gp: r.gp, pts: r.pts, reb: r.reb, ast: r.ast,
      peakOvr: r.peakOvr, honors: r.honors, draft: r.draft, real: r.real,
    });
  }
  return out;
}

// ---------- 수상 ----------

export type HonorKind = 'mvp' | 'finalsMvp' | 'roy' | 'dpoy' | 'title' | 'allNba' | 'allNba1';
const LABELS: Record<HonorKind, string[]> = {
  mvp: [HONOR.mvp], finalsMvp: [HONOR.finalsMvp], roy: [HONOR.roy], dpoy: [HONOR.dpoy], title: [HONOR.title],
  allNba: HONOR.allNba, allNba1: [HONOR.allNba[0]],
};
// 상의 횟수. upto: 이 시즌(시작한 해)까지만 센다
export function honorCount(honors: string[], kind: HonorKind, upto?: number) {
  const labels = LABELS[kind];
  return honors.filter((h) => labels.includes(h.slice(5)) && (upto == null || Number(h.slice(0, 4)) - 1 <= upto)).length;
}

// ---------- 통산 순위 ----------

export const LEADER_KEYS = {
  pts: '득점', reb: '리바운드', ast: '어시스트', gp: '경기', ppg: '평균 득점',
  title: '우승', mvp: 'MVP', finalsMvp: '파이널 MVP', get allNba() { return `올 ${leagueShort()}`; },
} as const;
export type LeaderKey = keyof typeof LEADER_KEYS;
export const PPG_MIN_GAMES = 400; // 평균 득점 순위에 드는 최소 경기 (5시즌쯤)

export function leaderValue(p: Person, key: LeaderKey) {
  switch (key) {
    case 'pts': case 'reb': case 'ast': case 'gp': return p[key];
    case 'ppg': return p.gp >= PPG_MIN_GAMES ? p.pts / p.gp : 0;
    default: return honorCount(p.honors, key);
  }
}
export function leaders(people: Person[], key: LeaderKey, n = 25) {
  return people.map((p) => ({ p, v: leaderValue(p, key) })).filter((x) => x.v > 0)
    .sort((a, b) => b.v - a.v || b.p.pts - a.p.pts).slice(0, n);
}

// ---------- 드래프트 ----------

export interface DraftLine { pick: number; round: number; teamId: string; from?: string; name: string; id: string; realPick?: number; who?: Person }
// 그해 드래프트에서 지명된 선수 (지명 순서대로). 선수 기록에서 찾고, 못 찾으면(한 경기도 뛰지 못하고 리그를 떠난 선수) 시즌 결산의 드래프트 줄을 쓴다
export function draftOf(c: NbaCareer, year: number, people = everyone(c)): DraftLine[] {
  const lines: DraftLine[] = people.filter((p) => p.draft?.year === year).map((p) => ({
    pick: p.draft!.pick, round: p.draft!.round, teamId: p.draft!.teamId, name: p.name, id: p.id, realPick: p.real?.pick, who: p,
  }));
  const h = c.history.find((x) => x.season === year - 1);
  for (const d of [...(h?.draft ?? []).map((x) => ({ ...x, round: 1 })), ...(h?.later ?? [])]) {
    const line = lines.find((x) => x.id === d.id);
    if (line) line.from = d.from;
    else lines.push({ pick: d.pick, round: d.round, teamId: d.teamId, from: d.from, name: d.name, id: d.id, realPick: d.realPick });
  }
  return lines.sort((a, b) => a.pick - b.pick);
}
// 드래프트가 열린 해 (이 세계에서 연 것만: 1985년부터)
export const draftYears = (c: NbaCareer) => c.history.filter((h) => h.draft?.length).map((h) => h.season + 1);

// ---------- 감독 생활 ----------

// 그 시즌에 감독이 맡은 구단: 구단주의 평가에서 읽고, 평가가 없으면 지금 구단
export function managedTeam(c: NbaCareer, season: number) {
  return c.reviews?.find((r) => r.season === season)?.team ?? c.userTeamId ?? undefined;
}
export interface ManagedSeason { season: number; team: string; wins: number; losses: number; seed?: number; round?: number; review?: OwnerReview }
export function managedSeasons(c: NbaCareer): ManagedSeason[] {
  if (!c.userTeamId && !c.reviews?.length) return [];
  return c.history.flatMap((h) => {
    const team = managedTeam(c, h.season);
    const line = team ? h.standings.find((x) => x.teamId === team) : undefined;
    if (!team || !line) return [];
    return [{ season: h.season, team, wins: line.wins, losses: line.losses, seed: line.seed, round: line.round, review: c.reviews?.find((r) => r.season === h.season) }];
  });
}
export const ROUND_LABEL = ['탈락', '1라운드', '콘퍼런스 준결승', '콘퍼런스 결승', '파이널', '우승'];
export const roundLabel = (round?: number) => ROUND_LABEL[round ?? 0];

// 감독이 뽑은 선수: 지명한 해에 맡던 구단이 지명한 선수 (드래프트 Y는 Y-1 시즌이 끝난 뒤, Y 시즌을 맡을 구단으로 치른다).
// 한 경기도 뛰지 못하고 리그를 떠난 선수는 who가 없다
export function myDraftees(c: NbaCareer, people = everyone(c)) {
  return draftYears(c).flatMap((year) => draftOf(c, year, people).filter((d) => d.teamId === managedTeam(c, year)).map((d) => ({ ...d, year })));
}

// ---------- 실제 역사와 견주기 ----------

// 이 세계와 실제가 모두 끝낸 시즌
export const comparedSeasons = (c: NbaCareer) => { const real = realHistory(); return c.history.filter((h) => real[h.season]); };

export function championsVsReal(c: NbaCareer) {
  const rows = comparedSeasons(c).map((h) => ({ season: h.season, world: h.champion, real: realHistory()[h.season].champion }));
  const count = (list: string[]) => list.reduce<Record<string, number>>((m, id) => ({ ...m, [id]: (m[id] ?? 0) + 1 }), {});
  const world = count(rows.map((r) => r.world)), real = count(rows.map((r) => r.real));
  const teams = [...new Set([...Object.keys(world), ...Object.keys(real)])]
    .map((id) => ({ id, world: world[id] ?? 0, real: real[id] ?? 0 }))
    .sort((a, b) => b.world - a.world || b.real - a.real);
  return { rows, same: rows.filter((r) => r.world === r.real).length, teams };
}

// 실제 역사의 수상 (그 시즌까지). 상의 무게: MVP 5, 올 NBA 1팀 3·2팀 2·3팀 1
export interface Honors { title: number; mvp: number; allNba: number; score: number }
export function realHonors(realId: string, upto: number): Honors {
  const h: Honors = { title: 0, mvp: 0, allNba: 0, score: 0 };
  for (const [key, s] of Object.entries(realHistory())) {
    if (Number(key) > upto) continue;
    if (s.titles.includes(realId)) h.title++;
    if (s.mvp === realId) { h.mvp++; h.score += 5; }
    s.allNba.forEach((team, i) => { if (team.includes(realId)) { h.allNba++; h.score += 3 - i; } });
  }
  return h;
}
export function worldHonors(p: Person, upto: number): Honors {
  const mvp = honorCount(p.honors, 'mvp', upto);
  const nba = [0, 1, 2].map((i) => p.honors.filter((x) => x.slice(5) === HONOR.allNba[i] && Number(x.slice(0, 4)) - 1 <= upto).length);
  return { title: honorCount(p.honors, 'title', upto), mvp, allNba: nba[0] + nba[1] + nba[2], score: mvp * 5 + nba[0] * 3 + nba[1] * 2 + nba[2] };
}

// 실제의 큰 선수들(같은 시즌들에서 상의 무게가 큰 순)과, 실제보다 크게·작게 된 선수
export function legendsVsReal(c: NbaCareer, people = everyone(c), n = 20) {
  const seasons = comparedSeasons(c);
  if (!seasons.length) return { upto: undefined, legends: [], risers: [], fallers: [] };
  const upto = seasons.at(-1)!.season;
  const real = people.filter((p) => p.realId).map((p) => ({ p, real: realHonors(p.realId!, upto), world: worldHonors(p, upto) }));
  const legends = real.filter((x) => x.real.score > 0).sort((a, b) => b.real.score - a.real.score || b.real.title - a.real.title).slice(0, n);
  const diff = (x: typeof real[number]) => x.world.score - x.real.score;
  const risers = real.filter((x) => diff(x) > 0).sort((a, b) => diff(b) - diff(a)).slice(0, 8);
  const fallers = real.filter((x) => diff(x) < 0).sort((a, b) => diff(a) - diff(b)).slice(0, 8);
  return { upto, legends, risers, fallers };
}

// 그 시즌 결산에서 선수 이름 (은퇴한 선수도 그때 적어 둔 이름으로)
export const summaryName = (h: SeasonSummary, id?: string) => (id ? h.names[id] ?? id : '-');
